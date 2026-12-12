"""Project actual interference onto cutting planes. When ribs cross, share the cut."""
from stock import *
from shapely import set_precision
def notch(p,s,m):
    contours=stamp(s,np.linalg.inv(m)).project().to_polygons()
    if not contours:return None
    cut=unary_union([Polygon(c).buffer(0) for c in contours if len(c)>2])
    q=largest(p-cut.buffer(.042,quad_segs=1,join_style='mitre',mitre_limit=1.35))
    if q.is_empty or q.area<4:return None
    q=largest(set_precision(q.simplify(.012),.01))
    if not q.area:return None
    return q
def core_split(q,p):
    core=q.buffer(-.82,quad_segs=3)
    return core.geom_type!='Polygon' and largest(core).area<.75*p.buffer(-.82,quad_segs=3).area
def fit():
    shapes=[solid(p['poly']) for p in parts]
    changes=[];miss=[];cache=set()
    for phase in range(72):
        D=poses(phase*tau/72)
        mats=[D[p['driver']]@p['M'] for p in parts]
        mesh=[stamp(s,m) for s,m in zip(shapes,mats)]
        for i,j in broad([s.bounding_box() for s in mesh]):
            if (i,j) in cache:continue
            a,b=parts[i],parts[j]
            if a['driver']==b['driver'] or {a['driver'],b['driver']}<={'port','starboard','shaft'}:cache.add((i,j))
            shared=mesh[i]^mesh[j]
            if shared.volume()<=.00004:continue
            opts=[]
            def option(cuts):
                score=0;result=[]
                for k,s in cuts:
                    if parts[k]['lock']:return
                    p=parts[k]['poly'];q=notch(p,s,mats[k])
                    if q is None:return
                    loss=1-q.area/p.area
                    retreat=max(np.abs(np.subtract(q.bounds,p.bounds)) / np.tile(np.subtract(p.bounds[2:],p.bounds[:2]),2))
                    priority=1.
                    name=parts[k]['name']
                    if name.startswith(('bib','back','cap','ruff','petal','fan','sweep','forehead')):priority=4
                    if name.startswith(('brow','orbit','iris','glint','bill')):priority=20
                    if name.startswith(('hoop','keel')) and core_split(q,p):priority=3
                    if name.startswith(('bib','back')):priority*=1+int(name.split('.')[0][-1])*2
                    core=q.buffer(-.82,quad_segs=3)
                    penalty=0 if core.geom_type=='Polygon' and not core.is_empty and len(core.interiors)==len(q.interiors) else .55
                    score+=priority*(loss+retreat*2+penalty)
                    if loss>.88:return
                    result.append((k,q))
                opts.append((score,result))
            option([(i,shared)]);option([(j,shared)])
            n=np.cross(mats[i][:3,2],mats[j][:3,2])
            if not (a['lock'] or b['lock']) and np.linalg.norm(n)>.68:
                n=unit(n);v=np.array(shared.to_mesh().vert_properties)[:,:3]@n
                if len(v) and np.ptp(v)>2.3:
                    pos,neg=shared.split_by_plane(n,(v.min()+v.max())*.5)
                    option([(i,pos),(j,neg)]);option([(i,neg),(j,pos)])
            if not opts:
                miss.append([phase,a['name'],b['name'],round(shared.volume(),5)])
                continue
            score,result=min(opts,key=lambda t:t[0]);changes.append([phase,a['name'],b['name'],len(result)])
            for k,q in result:
                parts[k]['poly']=q
                shapes[k]=solid(q);mesh[k]=stamp(shapes[k],mats[k])
    print('cuts',len(changes),'laps',sum(c[-1]==2 for c in changes),'failed',len(miss),miss[:8])
    return dict(changes=changes,miss=miss)
def contacts():
    graph=nx.Graph();graph.add_nodes_from(range(len(parts)))
    mesh=[stamp(solid(p['poly']),p['M']) for p in parts]
    for i,j in broad([s.bounding_box() for s in mesh],.12):
        gap=mesh[i].min_gap(mesh[j],.13)
        if gap<=.12:graph.add_edge(i,j)
    floating=[[parts[i]['name'] for i in block] for block in nx.connected_components(graph) if 0 not in block]
    print('floating',floating)
    return floating
