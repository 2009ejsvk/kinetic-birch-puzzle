"""Run this before cad_engine/blender_render.py in the same Blender process."""
import bpy
from bpy.app.handlers import persistent
from mathutils import Vector

@persistent
def museum(scene,*_):
    if scene.get('orrery_lit'):return
    scene['orrery_lit']=True
    # Keep the pale world for indirect lighting but send camera rays to indigo.
    tree=scene.world.node_tree
    links=tree.links
    path=tree.nodes.new('ShaderNodeLightPath')
    mix=tree.nodes.new('ShaderNodeMixShader')
    blue=tree.nodes.new('ShaderNodeBackground')
    blue.inputs[0].default_value=(.008,.01,.032,1.)
    links.new(path.outputs['Is Camera Ray'],mix.inputs[0])
    links.new(tree.nodes['Background'].outputs[0],mix.inputs[1])
    links.new(blue.outputs[0],mix.inputs[2])
    links.new(mix.outputs[0],tree.nodes['World Output'].inputs[0])
    for engraving in bpy.data.curves:
        if engraving.name.startswith('Engraving'):
            engraving.bevel_depth=.29
    ink=bpy.data.materials.get('Laser engraving')
    if ink:ink.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value=(.033,.009,.003,1.)
    for mat in bpy.data.materials:
        if mat.name.startswith('emissive_lantern'):
            bs=mat.node_tree.nodes['Principled BSDF']
            bs.inputs['Emission Color'].default_value=(1.,.28,.025,1.)
    for lamp in bpy.data.lights:
        if lamp.type=='AREA':lamp.energy*=.38
    for i,loc in enumerate([(80,180,415),(-390,200,50),(360,200,-50),(-40,180,-410)]):
        bulb=bpy.data.lights.new('Silk','AREA')
        bulb.shape='DISK'
        bulb.size=260
        bulb.energy=950000
        bulb.color=(1,.82,.64) if i in (0,2) else (.87,.88,1)
        obj=bpy.data.objects.new('Silk',bulb)
        scene.collection.objects.link(obj)
        obj.location=loc
        obj.rotation_euler=(Vector((0,135,0))-obj.location).to_track_quat('-Z','Y').to_euler()
    scene.view_settings.exposure=-.37
    floor=bpy.data.materials.get('Sand')
    if floor:floor.node_tree.nodes.get('Principled BSDF').inputs['Specular IOR Level'].default_value=.035

bpy.app.handlers.render_init.append(museum)


