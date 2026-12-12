from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parent))
from stock import *
from bird import *
from mechanism import *
from fit import *
from cad_engine.baker import bake
def blueprint():
    drivers=dict(fixed={'type':'fixed'},crank=dict(type='rotate',axis=[1,0,0],ratio=1,origin=[0,27,-17],requiresSlot=1),cam=dict(type='rotate',axis=[1,0,0],ratio=-1,origin=[0,27,15],requiresDriver='crank'))
    for d,parent in [('rod','cam'),('shaft','rod'),('port','shaft'),('starboard','shaft')]:
        drivers[d]=dict(type='rotate',axis=[1,0,0],ratio=0,origin=[0,136,2],parent=parent) if parent=='shaft' else dict(type='keyframes',frames=[compact(poses(t*tau/72)[d],8) for t in range(72)],requiresDriver=parent)
    bp=dict(schema='kinetic-birch-blueprint/v1',id='songbird_v3',title='Songbird',stockMm=2,units='mm',
        camera=dict(focus=[0,101,-9],view=224,height=232,yaw=.88,elev=.16,detail=dict(focus=[39,136,1],width=66,height=66,yaw=1.11,elev=.27)),
        theme=dict(bgTop='#a4ac93',bgBottom='#6a7361',lanternLights=[]),sheet=dict(width=95,height=42,svg='laser_sheets/songbird_v3.svg'),
        kinematics=dict(period=1,drivers=drivers),parts=[])
    for p in parts:
        k=p['slot'];d=p['driver']
        insert=None
        if k:
            s=-1 if k==2 else 1
            insert=dict(axis=[-s,0,0],travel=60,sheetPos=[[18,21],[44,21],[74,21]][k-1],sheetRot=0,targetFocus=[21,27,-17] if k==1 else [s*44,136,2],dependsOn=[],causesDriver=d)
        loops=rings(p['poly'])
        if not Polygon(loops[0],loops[1:]).is_valid:loops=rings(p['poly'],5)
        bp['parts'].append(dict(name=p['name'],role='player' if k else 'static',playerSlot=k or None,driver=d,M=compact(p['M'],6),loops=loops,engrave=[compact(e,1) for e in p['engrave']],thickness=2,material=p['material'],insert=insert))
    return bp
def build(rnd=3):
    parts.clear()
    dest=qa/f'round{rnd}'
    dest.mkdir(exist_ok=True,parents=True)
    if rnd in (1,2):
        # These are the original, pre-redesign prototypes retained for forensic comparison.
        return json.loads((dest/'blueprint.json').read_text())
    arch(rnd);drive();ribcage();plumage(rnd);head(rnd);flight(rnd)
    if rnd>=2:
        from garden import orchard
        orchard(rnd)
    for p in parts:p['poly']=largest(set_precision(set_precision(p['poly'],.01 if p['lock'] else .1),0))
    info=fit()
    if rnd>=3:
        from webs import finish
        info['reinforcement']=finish()
    info['floating']=contacts()
    dump(dest/'machining.json',info)
    return blueprint()

if __name__=='__main__':
    rnd=int(sys.argv[1]);dest=qa/f'round{rnd}'
    bp=build(rnd)
    print(len(parts),len(json.dumps(bp,separators=(',',':'))),flush=True)
    bake(bp,dest/'contact.png',.48 if rnd==1 else .32)
    dump(dest/'blueprint.json',bp)
    print('bytes', (dest/'blueprint.json').stat().st_size)
