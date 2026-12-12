"""Blender 5.1 batch proof. Run with --background --factory-startup --python cycles.py -- 3."""
import bpy,sys,json,math
from pathlib import Path
from mathutils import Matrix,Vector
from bpy_extras.object_utils import world_to_camera_view
args=sys.argv[sys.argv.index('--')+1:]
out=Path(__file__).resolve().parents[2]/'qa/biplane'/('round'+args[0])
config=json.loads((out/'blueprint.json').read_text())
geometry=json.loads((out/'meshes.json').read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.render.engine='CYCLES'
prefs=bpy.context.preferences.addons['cycles'].preferences
device='CPU'
for backend in ('OPTIX','CUDA'):
    try:
        prefs.compute_device_type=backend
        prefs.refresh_devices()
        if any(d.type==backend for d in prefs.devices):
            for d in prefs.devices:d.use=(d.type==backend)
            scene.cycles.device='GPU'
            device=backend
            break
    except Exception:continue
scene.cycles.samples=64
scene.cycles.use_denoising=True
scene.cycles.max_bounces=6
scene.cycles.diffuse_bounces=3
scene.render.resolution_x=1024
scene.render.resolution_y=1024
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'
scene.render.image_settings.color_mode='RGBA'
scene.render.film_transparent=True
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
world=bpy.data.worlds.new('Window')
scene.world=world
world.use_nodes=True
bg=world.node_tree.nodes['Background']
bg.inputs[0].default_value=(1,.85,.72,1)
bg.inputs[1].default_value=.52
def finish(name,dark,light,stretch):
    mat=bpy.data.materials.new(name)
    mat.use_nodes=True
    n=mat.node_tree.nodes
    l=mat.node_tree.links.new
    bs=n['Principled BSDF']
    bs.inputs['Roughness'].default_value=.53
    bs.inputs['Specular IOR Level'].default_value=.28
    coord=n.new('ShaderNodeTexCoord')
    mul=n.new('ShaderNodeVectorMath');mul.operation='MULTIPLY'
    mul.inputs[1].default_value=stretch
    l(coord.outputs['Object'],mul.inputs[0])
    noise=n.new('ShaderNodeTexNoise')
    l(mul.outputs[0],noise.inputs[0])
    noise.inputs['Scale'].default_value=1.
    noise.inputs['Detail'].default_value=4
    noise.inputs['Distortion'].default_value=.29
    ramp=n.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position=.21
    ramp.color_ramp.elements[1].position=.76
    ramp.color_ramp.elements[0].color=(*dark,1)
    ramp.color_ramp.elements[1].color=(*light,1)
    l(noise.outputs['Fac'],ramp.inputs[0])
    l(ramp.outputs[0],bs.inputs['Base Color'])
    bump=n.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value=.19
    bump.inputs['Distance'].default_value=.026
    l(noise.outputs['Fac'],bump.inputs['Height'])
    l(bump.outputs['Normal'],bs.inputs['Normal'])
    return mat
maple=finish('Honey birch',(.44,.207,.077),(.95,.664,.36),(.048,.93,.32))
toast=finish('Laser kerf',(.069,.018,.006),(.38,.13,.035),(.12,.15,2.9))
ink=finish('Scorch',(.047,.009,.003),(.17,.039,.006),(.12,.1,.1))
axis=Matrix(((1,0,0,0),(0,0,-1,0),(0,1,0,0),(0,0,0,1)))
vertices=[]
def mount(obj,mat):
    scene.collection.objects.link(obj)
    obj.matrix_world=mat
for p,(verts,faces) in zip(config['parts'],geometry):
    mesh=bpy.data.meshes.new(p['name'])
    mesh.from_pydata(verts,[],faces);mesh.update()
    obj=bpy.data.objects.new(p['name'],mesh)
    T=axis@Matrix(p['M'])
    mount(obj,T)
    mesh.materials.append(maple)
    mesh.materials.append(toast)
    for f in mesh.polygons:f.material_index=0 if abs(f.normal.z)>.98 else 1
    bevel=obj.modifiers.new('Edge break','BEVEL')
    bevel.width=.138
    bevel.segments=3
    bevel.limit_method='ANGLE'
    bevel.angle_limit=.47
    bevel.harden_normals=True
    bevel.use_clamp_overlap=False
    obj.modifiers.new('Planar faces','WEIGHTED_NORMAL')
    vertices.extend(T@Vector(v) for v in verts)
    if p['engrave']:
        line=bpy.data.curves.new('Pyrography','CURVE')
        line.dimensions='3D';line.bevel_depth=.16;line.bevel_resolution=1
        for path in p['engrave']:
            for side in (-1,1):
                sp=line.splines.new('POLY');sp.points.add(len(path)-1)
                for point,(x,y) in zip(sp.points,path):point.co=(x,y,side*.956,1)
        line.materials.append(ink)
        mount(bpy.data.objects.new('Etch',line),T)
def light(name,loc,power,size,rgb):
    data=bpy.data.lights.new(name,'AREA');data.energy=power;data.shape='DISK';data.size=size;data.color=rgb
    obj=bpy.data.objects.new(name,data);scene.collection.objects.link(obj)
    obj.location=loc;obj.rotation_euler=(Vector((0,0,105))-obj.location).to_track_quat('-Z','Y').to_euler()
light('Softbox',(-245,-315,460),3050000,290,(1,.83,.67))
light('Softbox fill',(320,-210,190),1420000,270,(1,.88,.76))
light('Copper rim',(85,305,420),3800000,220,(1,.66,.40))
cam=bpy.data.cameras.new('Orthographic proof')
camera=bpy.data.objects.new('Orthographic proof',cam);scene.collection.objects.link(camera)
scene.camera=camera
cam.type='ORTHO';cam.clip_end=20000
views=dict(front_headon=(0,.047),hero_34=(.68,.195),hero_34_opp=(-.86,.325),left=(math.pi/2,.045),
           right=(-math.pi/2,.07),rear=(math.pi,.15),top=(0,math.pi/2),joint_macro=(-.61,.48))
bpy.ops.mesh.primitive_plane_add(size=32000,location=(0,0,-.05))
ground=bpy.context.object
muslin=bpy.data.materials.new('Burnt sienna');muslin.use_nodes=True
muslin.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value=(.23,.055,.023,1)
muslin.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value=.9
ground.data.materials.append(muslin)
logpath=out/'cameras.json'
log=json.loads(logpath.read_text()) if logpath.exists() else {}
for name,(yaw,pitch) in views.items():
    if args[1:] and name not in args[1:]:continue
    direction=Vector((math.sin(yaw)*math.cos(pitch),-math.cos(yaw)*math.cos(pitch),math.sin(pitch)))
    rotation=(-direction).to_track_quat('-Z','Y')
    camera.rotation_euler=rotation.to_euler()
    right=rotation@Vector((1,0,0));up=rotation@Vector((0,1,0))
    def span(vec):
        d=[vec.dot(v) for v in vertices]
        return max(d)-min(d),(max(d)+min(d))/2
    w,x=span(right);h,y=span(up)
    center=x*right+y*up
    cam.ortho_scale=1.12*max(w,h)
    if name=='joint_macro':
        cam.ortho_scale=125
        center=Vector((-66,-58,111))
    camera.location=center+direction*3400
    bpy.context.view_layer.update()
    uv=world_to_camera_view(scene,camera,Vector((0,0,134)))
    log[name]=dict(axis=list(direction),scale=cam.ortho_scale,anchor=[uv.x*1024,(1-uv.y)*1024],
        blender=bpy.app.version_string,device=device,samples=scene.cycles.samples,denoised=scene.cycles.use_denoising)
    if name in ('front_headon','left'):
        ground.hide_render=True
        scene.render.filepath=str(out/(name+'_matte.png'))
        bpy.ops.render.render(write_still=True)
    ground.hide_render=False
    scene.render.filepath=str(out/(name+'.png'))
    bpy.ops.render.render(write_still=True)
    logpath.write_text(json.dumps(log,indent=2))
    print('SAVED',name,device,flush=True)
