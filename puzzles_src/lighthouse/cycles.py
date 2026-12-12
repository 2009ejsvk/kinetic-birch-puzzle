"""Run inside Blender in place of blender_render.py, passing the same arguments."""
import bpy,runpy
from mathutils import Vector
from bpy.app.handlers import persistent

@persistent
def dusk(scene,*args):
    if scene.get("lighthouse_lighting"): return
    scene['lighthouse_lighting']=1
    bg=scene.world.node_tree.nodes['Background']
    bg.inputs[0].default_value=(.046,.086,.148,1)
    bg.inputs[1].default_value=.72
    scene.view_settings.exposure=.6
    for ob in list(scene.objects):
        if ob.type=='LIGHT' and ob.data.type=='AREA':
            ob.data.energy*=1.4
        if ob.type=='MESH' and ob.name=='Plane':
            ob.data.materials[0].node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value=.88
    for pos,power,size,color in [
        ((-210,135,260),1050000,210,(1,.86,.65)),
        ((170,120,-240),990000,180,(.74,.87,1)),
        ((-75,141,7),48000,70,(1,.86,.7)),
        ((0,96,185),180000,115,(1,.93,.83))]:
        lamp=bpy.data.lights.new('Gallery fill',type='AREA')
        lamp.energy=power
        lamp.shape='DISK';lamp.size=size;lamp.color=color
        ob=bpy.data.objects.new('Gallery fill',lamp)
        ob.location=pos
        ob.rotation_euler=(Vector((0,134,0))-ob.location).to_track_quat('-Z','Y').to_euler()
        scene.collection.objects.link(ob)
    print('Dusk lighting active',flush=True)
bpy.app.handlers.render_init.append(dusk)
runpy.run_path('cad_engine/blender_render.py',run_name='__main__')
