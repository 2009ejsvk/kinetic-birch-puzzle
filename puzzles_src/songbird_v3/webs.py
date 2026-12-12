"""Remove unsupported slivers around through-slots without closing a clearance."""
from stock import *
from shapely import set_precision
from cad_engine.falsifier import web
def finish():
    stats={}
    for plate in parts:
        p=plate['poly']
        if web(p)>=1.55:continue
        for r in [.81,.91,1.08,1.35,1.6]:
            core=largest(p.buffer(-r,quad_segs=6))
            if core.is_empty:continue
            # Dilate back just inside the stock boundary. Re-intersect after simplification.
            q=largest(core.buffer(r-.012,quad_segs=2).simplify(.095)&p)
            q=largest(set_precision(q,.01))
            if q.area and web(q)>=1.55:
                stats[plate['name']]=round(1-q.area/p.area,3)
                plate['poly']=q
                break
        else:print('thin!',plate['name'],web(p),p.area)
    print('web rework',stats)
    return stats
