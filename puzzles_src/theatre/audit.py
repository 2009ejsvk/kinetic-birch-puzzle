"""Independent geometric tests of the serialized, quantized theatre."""
import json,sys,math
import networkx as nx
import numpy as np
import manifold3d as mf
from itertools import combinations
from ornament import QA,ROOT,PUBLIC,Polygon,LineString
from math import *
def read(part):
    return Polygon(part['loops'][0],part['loops'][1:])
def solid(p,stroke=0):
    return mf.CrossSection([np.array(l[:-1],float) for l in p['loops']]).extrude(2+stroke).translate((0,0,-1)).transform(np.array(p['M'],float)[:3])
def displacement(d,k):
    if d['type']=='fixed':return np.eye(4)
    if d['type']=='keyframes':return np.array(d['frames'][k])
    a=2*pi*k/72*d['ratio']
    o=np.array(d['origin'])
    m=np.eye(4);m[:2,:2]=[[cos(a),-sin(a)],[sin(a),cos(a)]]
    m[:3,3]=o-m[:3,:3]@o
    return m

def check(bp):
    ps=bp['parts']
    ds=bp['kinematics']['drivers']
    names=[p['name'] for p in ps]
    base=[solid(p) for p in ps]
    assert all(m.status()==mf.Error.NoError and m.volume()>0 for m in base)
    G=nx.Graph();G.add_nodes_from(names)
    pairs=list(combinations(range(len(ps)),2))
    moving=[ij for ij in pairs if any(ps[i]['driver']!='fixed' for i in ij)]
    high=0;bad={};n=0
    floating=set();components=0;gapmax=0.
    fixed=G.copy()
    for k in range(72):
        M={d:displacement(m,k) for d,m in ds.items()}
        ms=[m.transform(M[p['driver']][:3]) if p['driver']!='fixed' else m for m,p in zip(base,ps)]
        b=np.array([m.bounding_box() for m in ms])
        I,J=np.array(moving if k else pairs).T
        dims=np.minimum(b[I,3:],b[J,3:])-np.maximum(b[I,:3],b[J,:3])
        G=fixed.copy()
        for i,j in zip(I[(dims>=-.120001).all(1)],J[(dims>=-.120001).all(1)]):
            gap=ms[i].min_gap(ms[j],.13)
            if gap<=.12:
                G.add_edge(names[i],names[j],gap=gap)
                if ps[i]['driver']==ps[j]['driver']=='fixed':fixed.add_edge(names[i],names[j],gap=gap)
        floating.update(set(names)-nx.node_connected_component(G,names[0]))
        components=max(components,nx.number_connected_components(G)-1)
        gapmax=max(gapmax,max(t['gap'] for i,j,t in nx.minimum_spanning_edges(G,weight='gap')))

        sel=(dims>1e-8).all(1)
        for i,j in zip(I[sel],J[sel]):
            common=ms[i]^ms[j]
            v=abs(common.volume());n+=1
            assert common.status()==mf.Error.NoError
            high=max(v,high)
            if v>.00008:
                key=names[i]+'/'+names[j]
                if key not in bad or v>bad[key][0]:bad[key]=(v,k)
        if not k:print('initial',bad,flush=True)
    f1=dict(phases=72,boolean_intersections=n,max_vol_mm3=high,unresolved_pairs=len(bad),intersections=bad,passed=not bad)
    f2=dict(phases=72,unseated_components=components,unseated_count=len(floating),unseated=sorted(floating),
            tolerance_mm=.12,worst_spanning_gap_mm=gapmax,passed=not floating)
    print(f1,f2,flush=True)
    return f1,f2
if __name__=='__main__':
    loc=QA/('round'+sys.argv[1])
    bp=json.loads((loc/'model.json').read_text())
    f1,f2=check(bp)
    (loc/'structure.json').write_text(json.dumps(dict(F1=f1,F2=f2),indent=2))
