"""Blender 5.1 headless renderer. Run after building an evolution round."""
import bpy,json,sys,math
from pathlib import Path
from mathutils import Vector,Matrix,geometry
argv=sys.argv[sys.argv.index('--')+1:]
folder=Path(__file__).resolve().parents[2]/'qa/theatre'/('round'+argv[0])
bp=json.loads((folder/'model.json').read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
sc.render.engine='CYCLES'
sc.render.resolution_x=sc.render.resolution_y=1024
sc.render.resolution_percentage=100
sc.render.use_persistent_data=True
sc.cycles.samples=64
sc.cycles.use_denoising=True
sc.cycles.max_bounces=6
sc.cycles.device='CPU'
pref=bpy.context.preferences.addons['cycles'].preferences
for backend in ('OPTIX','CUDA','CPU'):
    if backend=='CPU':break
    try:
        pref.compute_device_type=backend
        pref.refresh_devices()
        if any(d.type==backend for d in pref.devices):
            for d in pref.devices:d.use=d.type==backend
            sc.cycles.device='GPU'
            break
    except (RuntimeError,TypeError):pass
print('Theatre',bpy.app.version_string,backend,sc.cycles.samples,sc.cycles.use_denoising,flush=True)
sc.view_settings.view_transform='AgX'
sc.view_settings.look='AgX - Medium High Contrast'
sc.render.image_settings.file_format='PNG'
sc.world=bpy.data.worlds.new('Twilight')
sc.world.use_nodes=True
bg=sc.world.node_tree.nodes['Background']
bg.inputs[0].default_value=(.015,.021,.065,1)
bg.inputs[1].default_value=.68
atlas=bpy.data.images.load(str(folder/'contact.png'))
atlas.colorspace_settings.name='Non-Color'
def material(name,rgb,light=None):
    mat=bpy.data.materials.new(name)
    mat.use_nodes=True
    bs=mat.node_tree.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value=(*rgb,1)
    bs.inputs['Roughness'].default_value=.55
    if light:
        bs.inputs['Emission Color'].default_value=(*light[:3],1)
        bs.inputs['Emission Strength'].default_value=light[3]
    return mat
def grain(name,col,side=False):
    mat=material(name,col)
    nt=mat.node_tree;bs=nt.nodes['Principled BSDF']
    def node(kind,*inputs):
        n=nt.nodes.new('ShaderNode'+kind)
        for k,val in enumerate(inputs):
            if val is None:continue
            if hasattr(val,'node'):nt.links.new(val,n.inputs[k])
            else:n.inputs[k].default_value=val
        return n
    def op(kind,x,y):
        a=node('Math',x,y);a.operation=kind;return a.outputs[0]
    def mul(x,y):return op('MULTIPLY',x,y)
    def plus(x,y):return op('ADD',x,y)
    uv=node('TexImage');uv.image=atlas
    ao,burn,glow=node('SeparateColor',uv.outputs[0]).outputs[:3]
    pos=node('TexCoord').outputs['Object']
    v=node('VectorMath',pos,(.055,.96,1.3));v.operation='MULTIPLY'
    grain=node('TexNoise',v.outputs[0])
    for k,val in [('Scale',2.4),('Detail',5.),('Distortion',.36)]:grain.inputs[k].default_value=val
    fac=grain.outputs[0]
    f=plus(.51,mul(.86,fac))
    f=mul(f,plus(.25,mul(.75,ao)))
    if not side:f=mul(f,plus(.32,mul(.68,burn)))
    else:
        z=node('SeparateXYZ',pos).outputs[2]
        f=mul(f,plus(.82,mul(.28,op('COSINE',mul(z,9.42),0))))
    tint=node('VectorMath',col);tint.operation='SCALE'
    nt.links.new(f,tint.inputs['Scale'])
    nt.links.new(tint.outputs[0],bs.inputs['Base Color'])
    bump=node('Bump',.24,.07,fac)
    nt.links.new(bump.outputs[0],bs.inputs['Normal'])
    bs.inputs['Emission Color'].default_value=(1,.29,.028,1)
    nt.links.new(mul(glow,.49),bs.inputs['Emission Strength'])
    return mat
mats={'birch':grain('Honey birch',(.78,.47,.205)),'walnut':grain('Roasted birch',(.21,.062,.017)),
      'emissive_lantern':material('Amber',(.8,.23,.024),(1,.28,.01,8.2)),
      'indigo-compass':grain('Midnight indigo',(.024,.023,.087))}
edge=grain('Scorched laminations',(.205,.069,.018),True)
ink=material('Pyrography',(.047,.011,.003))
gold=material('Metallic ink',(.95,.55,.15),(.88,.4,.05,.24))
def plate(p):
    points=[];rings=[];sides=[]
    for loop in p['loops']:
        j=len(points);n=len(loop)-1
        ring=[Vector((x,y,1)) for x,y in loop[:-1]]
        points.extend(ring);rings.append(ring)
        sides.extend((i+j,j+(i+1)%n) for i in range(n))
    N=len(points);faces=[]
    for i,j,k in geometry.tessellate_polygon(rings):
        if (points[j]-points[i]).cross(points[k]-points[i]).z<0:j,k=k,j
        faces.extend([(i,j,k),(k+N,j+N,i+N)])
    count=len(faces)
    faces.extend((i,i+N,j+N,j) for i,j in sides)
    points.extend([Vector((v.x,v.y,-1)) for v in points])
    mesh=bpy.data.meshes.new(p['name'])
    mesh.from_pydata(points,[],faces)
    m=mats.get(p['name'],mats[p['material']])
    mesh.materials.append(m)
    mesh.materials.append(edge if p['material']!='emissive_lantern' else m)
    uv=mesh.uv_layers.new()
    x,y,w,h,lo,pitch=p['uvChart']
    W,H=bp['atlas']['size']
    for f in mesh.polygons:
        f.material_index=int(f.index>=count)
        for idx in f.loop_indices:
            u,v,z=points[mesh.loops[idx].vertex_index]
            uv.data[idx].uv=((x+(w+2 if z>0 else 0)+(u-lo[0])/pitch+.5)/W,1-(y+(v-lo[1])/pitch+.5)/H)
    obj=bpy.data.objects.new(p['name'],mesh)
    sc.collection.objects.link(obj)
    obj.matrix_world=Matrix(p['M'])
    mod=obj.modifiers.new('Sanded rim','BEVEL')
    mod.width=.145;mod.segments=3;mod.limit_method='ANGLE';mod.angle_limit=.35;mod.harden_normals=True
    obj.modifiers.new('Normals','WEIGHTED_NORMAL').keep_sharp=True
    if not p['engrave']:return
    c=bpy.data.curves.new(p['name']+'-ink','CURVE')
    c.dimensions='3D';c.bevel_depth=.25 if p['name'] in ('P7-hare','indigo-compass') else .158
    c.bevel_resolution=2;c.use_fill_caps=True
    c.materials.append(gold if p['material']=='walnut' else ink)
    for path in p['engrave']:
        for side in [-1,1]:
            sp=c.splines.new('POLY');sp.points.add(len(path)-1)
            for pt,(u,v) in zip(sp.points,path):pt.co=(u,v,side*.96,1)
    deco=bpy.data.objects.new(c.name,c)
    sc.collection.objects.link(deco);deco.matrix_world=obj.matrix_world
for p in bp['parts']:plate(p)
bpy.ops.mesh.primitive_plane_add(size=5000,location=(0,-.13,0),rotation=(math.pi/2,0,0))
velvet=material('Indigo velvet',(.009,.012,.046),(.008,.012,.045,.76))
velvet.node_tree.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value=.06
velvet.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value=.94
bpy.context.object.data.materials.append(velvet)
target=Vector((0,117,0))
for loc,en,rgb,rad in [((-190,325,310),1650000,(1,.795,.58),220),((230,145,180),680000,(.69,.79,1),185),((110,302,-195),1850000,(1,.76,.49),170),((-250,130,-160),770000,(.54,.69,1),160)]:
    bpy.ops.object.light_add(type='AREA',location=loc)
    obj=bpy.context.object;obj.rotation_euler=(target-obj.location).to_track_quat('-Z','Y').to_euler()
    obj.data.energy=en*.73;obj.data.color=rgb;obj.data.shape='DISK';obj.data.size=rad
for light in bp['theme']['lanternLights']:
    bpy.ops.object.light_add(type='POINT',location=light['pos'])
    lamp=bpy.context.object.data;lamp.color=(1,.28,.032);lamp.energy=1450;lamp.shadow_soft_size=3.8
bpy.ops.object.camera_add()
cam=sc.camera=bpy.context.object
cam.data.type='ORTHO';cam.data.clip_end=4000
views=dict(front_headon=(0,0,316),hero_34=(.59,.246,301),hero_34_opp=(-.59,.246,301),
           left=(-math.pi/2,0,273),right=(math.pi/2,0,273),rear=(math.pi,.12,313),
           top=(0,math.pi/2,318),joint_macro=(.34,.145,113))
# Restrict lens diffusion to bright lantern cores.
g=bpy.data.node_groups.new('Lantern halation','CompositorNodeTree')
sc.compositing_node_group=g
g.interface.new_socket(name='Image',in_out='OUTPUT',socket_type='NodeSocketColor')
src=g.nodes.new('CompositorNodeRLayers')
glow=g.nodes.new('CompositorNodeGlare')
glow.inputs['Type'].default_value='Fog Glow'
glow.inputs['Threshold'].default_value=1.3
glow.inputs['Strength'].default_value=.94
glow.inputs['Size'].default_value=.40
dst=g.nodes.new('NodeGroupOutput')
g.links.new(src.outputs['Image'],glow.inputs['Image'])
g.links.new(glow.outputs['Image'],dst.inputs['Image'])
for name in argv[1:] or views:
    a,b,scale=views[name];cam.data.ortho_scale=scale
    at=Vector((0,160,17)) if name=='joint_macro' else target
    z=Vector((math.sin(a)*math.cos(b),math.sin(b),math.cos(a)*math.cos(b)))
    x=Vector((math.cos(a),0,-math.sin(a)))
    cam.matrix_world=Matrix((x,z.cross(x),z)).transposed().to_4x4()
    cam.location=at+z*680
    sc.render.filepath=str(folder/(name+'.png'))
    bpy.ops.render.render(write_still=True)
