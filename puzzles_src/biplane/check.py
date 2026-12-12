from model import *
import networkx as nx
import sys,time
def broad(meshes,tol):
    bb=np.array([a.bounding_box() for a in meshes])
    return np.argwhere(np.triu(np.all((bb[:,None,:3] <= bb[None,:,3:]+tol) & (bb[:,None,3:] >= bb[None,:,:3]-tol),axis=2),1))
def inspect(cfg,sample=False):
    parts=cfg['parts']
    meshes=[solid(a) for a in parts]
    graph=nx.Graph()
    graph.add_nodes_from(range(len(parts)))
    for a,p in zip(meshes,parts):assert a.status()==m.Error.NoError and a.volume()>0,p['name']
    pairs=broad(meshes,.121)
    hits=[]
    for i,j in pairs:
        a,b=meshes[i],meshes[j]
        v=(a^b).volume()
        if v>8e-5:hits.append((parts[i]['name'],parts[j]['name'],round(v,6)))
        if a.min_gap(b,.13)<=.12:graph.add_edge(i,j)
    print(len(parts),len(pairs),'hits',len(hits),hits[:70])
    print('unseated',[[parts[j]['name'] for j in sorted(group)[:5]] for group in nx.connected_components(graph) if 0 not in group])
    print('size',len(json.dumps(cfg,separators=(',',':'))))
if __name__=='__main__':
    cfg,laps=build(int(sys.argv[1]))
    inspect(cfg)
