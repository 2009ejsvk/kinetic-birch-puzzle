"""Geometric tests operate on quantized cartridge profiles, never the design curves."""
from check import *
from itertools import combinations
def Dmat(driver,p):
    if driver['type']=='fixed':return np.eye(4)
    r=Rotation.from_rotvec(np.array(driver['axis'])*tau*driver['ratio']*p).as_matrix()
    o=np.array(driver['origin'])
    T=np.eye(4);T[:3,:3]=r;T[:3,3]=o-r@o
    return T
def physical(c,folder):
    parts=c['parts']
    meshes=[solid(a) for a in parts]
    graph=nx.Graph()
    graph.add_nodes_from(range(len(parts)))
    for a,p in zip(meshes,parts):assert a.status()==m.Error.NoError and a.volume()>0,p['name']
    gaps=[]
    for i,j in broad(meshes,.121):
        g=meshes[i].min_gap(meshes[j],.14)
        if g<=.12:
            graph.add_edge(i,j)
            gaps.append([parts[i]['name'],parts[j]['name'],round(g,7)])
    (folder/'contacts.json').write_text(json.dumps(gaps))
    unseated=[p['name'] for i,p in enumerate(parts) if i not in nx.node_connected_component(graph,0)]
    seat=dict(unseated_count=len(unseated),unseated=unseated,edges=len(gaps),max_contact_gap_mm=max(g[2] for g in gaps),
              components=nx.number_connected_components(graph))
    print('seat',seat,flush=True)
    drivers=c['kinematics']['drivers']
    assert all(np.array_equal(Dmat(d,0),np.eye(4)) for d in drivers.values())
    hits=[];counts=[];peaks=[];computed={}
    # Invariant pairs need one Boolean. Dynamic pairs use the moving AABBs at every phase.
    def frame(k):
        transforms={name:Dmat(d,k/72) for name,d in drivers.items()}
        return [a if p['driver']=='fixed' else a.transform(transforms[p['driver']][:3]) for p,a in zip(parts,meshes)]
    for k in range(72):
        pose=frame(k)
        peak=0;count=0
        for i,j in broad(pose,1e-8):
            a,b=parts[i],parts[j]
            same=a['driver']==b['driver'] or {a['driver'],b['driver']}=={'pinion','prop'}
            if same and (i,j) in computed:
                v=computed[i,j]
            else:
                # An intersection confined to a shared face has measure zero.
                f,g=pose[i],pose[j]
                u,w=np.array(f.bounding_box()),np.array(g.bounding_box())
                if min(np.minimum(u[3:],w[3:])-np.maximum(u[:3],w[:3]))<=1e-9:v=0.
                else:
                    inter=f^g
                    assert inter.status()==m.Error.NoError
                    v=max(0.,inter.volume())
                    count+=1
                if same:computed[i,j]=v
            peak=max(peak,v)
            if v>8e-5:hits.append((k,a['name'],b['name'],v))
        counts.append(count);peaks.append(peak)
    collision=dict(phases=72,max_vol_mm3=max(peaks),unresolved_pairs=len(set((a,b) for _,a,b,_ in hits)),
        booleans=sum(counts),phase_peaks=peaks,interferences=hits[:20])
    print('collision',collision['max_vol_mm3'],hits[:10],flush=True)
    sweep={}
    for p in parts:
        key=p['playerSlot']
        if not key:continue
        assert np.array_equal(-np.array(p['insert']['axis']),np.array(p['M'])[:3,2])
        group=[q for q in parts if q['playerSlot']==key or q.get('requiresSlot')==key]
        stocks=[]
        for piece in group:
            distance=p['insert']['travel']
            vec=-np.array(p['insert']['axis'])@np.array(piece['M'])[:3,:3]*distance
            if vec[2]==distance:
                stocks.append(solid(piece,height=2+distance))
            else:
                assert vec[2]==0
                shape=poly(piece)
                # Exact in-plane Minkowski sum with the slide segment.
                bands=[shape,translate(shape,*vec[:2])]
                for loop in piece['loops']:
                    for a,b in zip(loop,loop[1:]):
                        band=Polygon([a,b,b+vec[:2],a+vec[:2]])
                        if band.area>1e-9:bands.append(band)
                stocks.append(solid(dict(piece,loops=loops(union_all(bands).simplify(1e-7),5))))
        maximum=0;bad=[]
        for q,b in zip(parts,meshes):
            if q['playerSlot'] and q['playerSlot'] not in p['insert']['dependsOn']:continue
            if q in group:continue
            for member,stock in zip(group,stocks):
                if not len(broad([stock,b],0)):continue
                inter=stock^b
                assert inter.status()==m.Error.NoError
                v=inter.volume()
                maximum=max(maximum,v)
                if v>8e-5:bad.append([member['name'],q['name']])
        sweep[key]=dict(group_size=len(group),max_vol_mm3=maximum,interferences=bad)
    print('sweep',sweep,flush=True)
    return collision,seat,sweep
if __name__=='__main__':
    n=int(sys.argv[1])
    folder=QA/f'round{n}'
    cfg,laps=build(n)
    (folder/'geometry.json').write_text(json.dumps(cfg,separators=(',',':')))
    (folder/'half_laps.json').write_text(json.dumps(laps))
    a,b,d=physical(cfg,folder)
    (folder/'mechanical.json').write_text(json.dumps(dict(F1=a,F2=b,sweep=d),indent=2))
