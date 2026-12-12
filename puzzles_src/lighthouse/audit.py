from .build import *
from cad_engine.falsifier import verify
def audit(n):
    folder=QA/f'round{n}'
    data=((TARGET if n==3 else folder)/'blueprint.json').read_bytes()
    r=verify(json.loads(data),folder,LASER if n==3 else folder/'lighthouse.svg',len(data))
    g=r['gates']
    print(g['F1']['unresolved_pairs'],g['F1']['max_vol_mm3'],g['F1']['collisions'][:16])
    print(g['F2'])
    print(g['F3']['uncoupled'],g['F3']['causality_pass'],g['F3']['outputs'])
    print(g['F4'])
    print({k:v['pass'] for k,v in g.items()})
    return r
if __name__=='__main__':audit(int(sys.argv[1]))
