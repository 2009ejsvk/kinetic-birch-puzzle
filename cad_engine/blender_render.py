"""blender -b --factory-startup -P cad_engine/blender_render.py -- blueprint.json outdir [views...]"""
import sys
import json
import math
from pathlib import Path
import bpy
from mathutils import Matrix, Vector, geometry

args = sys.argv[sys.argv.index('--')+1:]
source, dest = map(Path, args[:2])
dest.mkdir(exist_ok=True, parents=True)
bp = json.loads(source.read_text(encoding='utf-8-sig'))
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.samples = 64
sc.cycles.use_denoising = True
sc.cycles.max_bounces = 5
sc.render.resolution_x = sc.render.resolution_y = 1024
sc.render.resolution_percentage = 100
sc.render.image_settings.file_format = 'PNG'
sc.render.use_persistent_data = True
sc.view_settings.view_transform = 'AgX'
sc.view_settings.look = 'AgX - Medium High Contrast'
prefs = bpy.context.preferences.addons['cycles'].preferences
sc.cycles.device = 'CPU'
for backend in ['OPTIX', 'CUDA', 'CPU']:
    if backend == 'CPU':
        break
    try:
        prefs.compute_device_type = backend
        prefs.refresh_devices()
        if any(d.type == backend for d in prefs.devices):
            for d in prefs.devices:
                d.use = d.type == backend
            sc.cycles.device = 'GPU'
            break
    except (RuntimeError, TypeError):
        continue
print('CYCLES', backend, sc.cycles.samples, sc.cycles.use_denoising, sc.render.resolution_x, flush=True)

def linear(hexcode):
    return tuple((c/255)**2.2 for c in bytes.fromhex(hexcode.lstrip('#')))


def material(name, rgb):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bs = mat.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value = (*rgb, 1)
    bs.inputs['Roughness'].default_value = .56
    return mat, bs


atlas = bp['atlas']
image = bpy.data.images.load(str((source.parent/atlas['image']).resolve()))
image.colorspace_settings.name = 'Non-Color'
materials = {}
ink = material('Laser engraving', (.15, .055, .018))[0]


def veneer(kind, edge):
    if (kind, edge) in materials:
        return materials[kind, edge]
    rgb = (.70, .47, .245) if kind == 'birch' else (.235, .094, .038)
    if edge:
        rgb = (.224, .081, .029)
    mat, bs = material(kind+str(edge), rgb)
    materials[kind, edge] = mat
    def node(what):
        return mat.node_tree.nodes.new('ShaderNode'+what)
    link = mat.node_tree.links.new
    def op(operation, a, b):
        n = node('Math')
        n.operation = operation
        for i, v in enumerate((a, b)):
            if isinstance(v, (int, float)):
                n.inputs[i].default_value = v
            else:
                link(v, n.inputs[i])
        return n.outputs[0]
    tex = node('TexImage')
    tex.image = image
    link(node('TexCoord').outputs['UV'], tex.inputs['Vector'])
    tex.extension = 'EXTEND'
    rgb_split = node('SeparateColor')
    link(tex.outputs[0], rgb_split.inputs[0])
    ao, burn, glow = rgb_split.outputs[:3]
    local = node('TexCoord').outputs['Object']
    grain = node('VectorMath')
    grain.operation = 'MULTIPLY'
    link(local, grain.inputs[0])
    grain.inputs[1].default_value = (.047, .84, .7)
    noise = node('TexNoise')
    noise.inputs['Scale'].default_value = 2.7
    noise.inputs['Detail'].default_value = 5.5
    noise.inputs['Distortion'].default_value = .25
    link(grain.outputs[0], noise.inputs[0])
    bump = node('Bump')
    bump.inputs['Strength'].default_value = .23
    bump.inputs['Distance'].default_value = .038
    link(noise.outputs[0], bump.inputs['Height'])
    link(bump.outputs[0], bs.inputs['Normal'])
    k = op('ADD', .67, op('MULTIPLY', noise.outputs[0], .58))
    k = op('MULTIPLY', k, op('ADD', .24, op('MULTIPLY', ao, .76)))
    if edge:
        sep = node('SeparateXYZ')
        link(local, sep.inputs[0])
        stripe = op('COSINE', op('MULTIPLY', sep.outputs[2], math.pi*3), 0.)
        k = op('MULTIPLY', k, op('ADD', .92, op('MULTIPLY', stripe, .24)))
    else:
        k = op('MULTIPLY', k, op('ADD', .47, op('MULTIPLY', burn, .53)))
    tint = node('VectorMath')
    tint.operation = 'SCALE'
    tint.inputs[0].default_value = rgb
    link(k, tint.inputs['Scale'])
    link(tint.outputs[0], bs.inputs['Base Color'])
    bs.inputs['Emission Color'].default_value = (1., .36, .047, 1.)
    if kind == 'emissive_lantern':
        bs.inputs['Emission Strength'].default_value = 4.2
    else:
        link(op('MULTIPLY', glow, .38), bs.inputs['Emission Strength'])
    return mat


def plate(p):
    verts, edges, contours = [], [], []
    h = p.get('thickness', 2)/2
    for loop in p['loops']:
        ring = loop[:-1] if loop[0] == loop[-1] else loop
        base = len(verts)
        verts.extend(Vector((x, y, h)) for x, y in ring)
        contours.append(verts[base:])
        edges.extend((base+j, base+(j+1)%len(ring)) for j in range(len(ring)))
    n = len(verts)
    triangles = []
    for i, j, k in geometry.tessellate_polygon(contours):
        if (verts[j]-verts[i]).cross(verts[k]-verts[i]).z < 0:
            j, k = k, j
        triangles.extend([(i, j, k), (n+k, n+j, n+i)])
    co = verts + [Vector((x, y, -h)) for x, y, z in verts]
    faces = triangles+[(i, i+n, j+n, j) for i, j in edges]
    mesh = bpy.data.meshes.new(p['name'])
    mesh.from_pydata(co, [], faces)
    for edge in [False, True]:
        mesh.materials.append(veneer(p.get('material', 'birch'), edge))
    uv = mesh.uv_layers.new(name='stockAtlas')
    ax, ay, w, _, low, pitch = p['uvChart']
    for face in mesh.polygons:
        face.material_index = int(face.index >= len(triangles))
        for index in face.loop_indices:
            x, y, z = co[mesh.loops[index].vertex_index]
            uv.data[index].uv = ((ax+(w+2 if z > 0 else 0)+(x-low[0])/pitch+.5)/image.size[0],
                                 1-(ay+(y-low[1])/pitch+.5)/image.size[1])
    obj = bpy.data.objects.new(p['name'], mesh)
    sc.collection.objects.link(obj)
    obj.matrix_world = Matrix(p['M'])
    bevel = obj.modifiers.new('0.15 mm eased ply', 'BEVEL')
    bevel.width = .15
    bevel.segments = 3
    bevel.limit_method = 'ANGLE'
    bevel.angle_limit = .45
    bevel.harden_normals = True
    normal = obj.modifiers.new('Face weighting', 'WEIGHTED_NORMAL')
    normal.keep_sharp = True
    if p.get('engrave'):
        lines = bpy.data.curves.new('Engraving', 'CURVE')
        lines.dimensions = '3D'
        lines.bevel_depth = .115
        lines.bevel_resolution = 1
        lines.materials.append(ink)
        for path in p['engrave']:
            if len(path) < 2:
                continue
            spline = lines.splines.new('POLY')
            spline.points.add(len(path)-1)
            for pt, (x, y) in zip(spline.points, path):
                pt.co = (x, y, h-.055, 1)
        engraving = bpy.data.objects.new(p['name']+' engraving', lines)
        sc.collection.objects.link(engraving)
        engraving.matrix_world = obj.matrix_world
    return obj


objects = [plate(p) for p in bp['parts']]
bpy.context.view_layer.update()
corners = [obj.matrix_world @ Vector(c) for obj in objects for c in obj.bound_box]
lo, hi = [Vector([fn(c[i] for c in corners) for i in range(3)]) for fn in (min, max)]
focus = (lo+hi)/2
size = max(hi-lo)
world = sc.world = bpy.data.worlds.new('Studio')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (.74, .61, .49, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = .54
bpy.ops.mesh.primitive_plane_add(size=size*100, location=(0, lo.y-.01, 0), rotation=(math.pi/2, 0, 0))
floor = material('Sand', linear(bp.get('theme', {}).get('bgTop', '#d6baa1')))[0]
bpy.context.object.data.materials.append(floor)
for direction, power, color in [((-1.2, 1.65, 1.4), 42, (1, .88, .73)),
                                 ((1.5, .55, .65), 13, (.78, .87, 1)),
                                 ((.3, 1.1, -1.4), 31, (1, .8, .55))]:
    bpy.ops.object.light_add(type='AREA', location=focus+Vector(direction)*size)
    lamp = bpy.context.object
    lamp.rotation_euler = (focus-lamp.location).to_track_quat('-Z', 'Y').to_euler()
    lamp.data.energy = power*size**2
    lamp.data.shape = 'DISK'
    lamp.data.size = size*1.1
    lamp.data.color = color
for light in bp.get('theme', {}).get('lanternLights', []):
    bpy.ops.object.light_add(type='POINT', location=light['pos'])
    lamp = bpy.context.object.data
    lamp.color = linear(light.get('color', '#ff9933'))
    lamp.energy = light.get('intensity', 1)*190
    lamp.shadow_soft_size = 2.4
bpy.ops.object.camera_add()
cam = sc.camera = bpy.context.object
cam.data.type = 'ORTHO'
cam.data.clip_end = size*120
views = dict(front_headon=(0, 0), hero_34=(.61, .29), hero_34_opp=(-.61, .29),
             left=(-math.pi/2, .11), right=(math.pi/2, .11), rear=(math.pi, .11),
             top=(0, math.pi/2), joint_macro=(.38, .22))
for name in args[2:] or views:
    yaw, elev = views[name]
    at, span = focus, size
    if name == 'joint_macro':
        detail = bp['camera'].get('detail', {})
        at = Vector(detail.get('focus', focus))
        span = max(detail.get('width', size*.4), detail.get('height', size*.4))
        yaw, elev = detail.get('yaw', yaw), detail.get('elev', elev)
    z = Vector((math.sin(yaw)*math.cos(elev), math.sin(elev), math.cos(yaw)*math.cos(elev)))
    x = Vector((math.cos(yaw), 0, -math.sin(yaw)))
    y = z.cross(x)
    cam.matrix_world = Matrix((x, y, z)).transposed().to_4x4()
    cam.location = at+z*(size*4)
    if name != 'joint_macro':
        span = 2*max(abs((c-at).dot(v)) for c in corners for v in (x, y))
    cam.data.ortho_scale = span*1.13
    sc.render.filepath = str((dest/(name+'.png')).resolve())
    bpy.ops.render.render(write_still=True)
