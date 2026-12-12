"""Blender 5.1 Catmull-Clark control cages, in Y-up model coordinates."""
import bpy, math, json
from pathlib import Path
bpy.ops.wm.read_factory_settings(use_empty=True)
out=Path('qa/songbird_waffle')
models={}
def loft(name,stations):
    n=32
    verts=[];faces=[]
    for i,(z,y,w,h) in enumerate(stations):
        for j in range(n):
            a=math.tau*j/n
            verts.append((w*math.cos(a), y+h*math.sin(a),z))
            if i:
                k=i*n+j;l=i*n+(j+1)%n
                faces.append((k-n,l-n,l,k))
    faces += [tuple(reversed(range(n))),tuple(range(len(verts)-n,len(verts)))]
    data=bpy.data.meshes.new(name)
    data.from_pydata(verts,[],faces)
    ob=bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(ob)
    mod=ob.modifiers.new("Polished loft","SUBSURF")
    mod.levels=3
    dg=bpy.context.evaluated_depsgraph_get()
    mesh=ob.evaluated_get(dg).data
    mesh.calc_loop_triangles()
    models[name]=[[list(v.co) for v in mesh.vertices],[list(f.vertices) for f in mesh.loop_triangles]]
    print(name,len(mesh.vertices))
loft('torso',[(-75,131,1,1),(-72,131,12,10),(-61,131,23,20),(-42,130,33,30),
              (-20,129,39,37),(0,129,41,41),(17,130,40,42),(34,132,36,39),
              (46,133,29,33),(56,135,20,24),(61,137,11,14),(63,138,1,1)])
loft('head',[(29+24*math.sin(a),179,23.8*math.cos(a),23.3*math.cos(a))
             for a in [math.radians(i) for i in range(-89,90,10)]+[math.radians(89)]])
(out/'sculpt.json').write_text(json.dumps(models,separators=(',',':')))

