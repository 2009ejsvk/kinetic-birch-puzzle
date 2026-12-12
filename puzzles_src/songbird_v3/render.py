"""Use the shared Cycles materials with a broad daylight rig and true orthographic elevations."""
import bpy,sys,math
from mathutils import Vector, Matrix
from pathlib import Path
def daylight(sc):
    if sc.get('daylight_setup'):return
    sc['daylight_setup']=True
    for ob in sc.objects:
        if ob.type=='LIGHT':ob.data.energy*=.58
    for i,(direction,energy,col) in enumerate([((-.9,1.4,1),3.4,(1,.87,.69)),((1,.7,.6),1.7,(1,.92,.84)),((.5,.8,-1),2.8,(1,.87,.66))]):
        light=bpy.data.lights.new('Sun'+str(i),'SUN')
        sun=bpy.data.objects.new(light.name, light)
        sc.collection.objects.link(sun)
        sun.rotation_euler=(-Vector(direction)).to_track_quat('-Z','Y').to_euler()
        light.energy=energy
        light.angle=.26
        light.color=col
    sc.world.node_tree.nodes['Background'].inputs['Strength'].default_value=1.0
    sc.world.node_tree.nodes['Background'].inputs['Color'].default_value=(.32,.36,.26,1.)
    sc.view_settings.exposure=-.24
    for m in bpy.data.materials:
        if not m.use_nodes:continue
        for tex in list(m.node_tree.nodes):
            if tex.type=='TEX_IMAGE':
                uv=m.node_tree.nodes.new('ShaderNodeUVMap')
                uv.uv_map='stockAtlas'
                m.node_tree.links.new(uv.outputs[0],tex.inputs[0])

if __name__=='__main__':
    shared=Path(__file__).resolve().parents[2]/'cad_engine/blender_render.py'
    # Inject the studio setup after the shared scene reset and before drawing any view.
    source=shared.read_text(encoding='utf8')
    # Use native Cycles ambient occlusion for the offline proof. The baked atlas is for mobile.
    source=source.replace("(.235, .094, .038)", "(.053, .017, .007)")
    source=source.replace("ao, burn, glow = rgb_split.outputs[:3]", """occlusion=node('AmbientOcclusion')
    occlusion.inputs['Distance'].default_value=5
    occlusion.samples=6
    ao, burn, glow=occlusion.outputs['AO'],1.,0.""")
    source=source.replace('for name in args[2:] or views:',"""daylight(sc)
views.update(left=(-math.pi/2,0),right=(math.pi/2,0),rear=(math.pi,.13),hero_34=(.89,.21),hero_34_opp=(-.89,.21))
for name in args[2:] or views:""")
    exec(compile(source,str(shared),'exec'))
