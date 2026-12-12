"""Recheck the on-disk cartridge after manual inspection of all renders."""
import json
from pathlib import Path
import numpy as np
from shapely import Polygon
from shapely.affinity import affine_transform
from cad_engine.falsifier import verify,VIEWS
from cad_engine.motion import Motion
from .proof import QA
from .build import P

def check_meshes(bp):
    names={p['name']:p for p in bp['parts']}
    motion=Motion(bp)
    # External pairs. Sweep one full tooth pitch at finer resolution than F1.
    pairs=[('spring-barrel','center-wheel',32,24,2),
           ('center-wheel','third-wheel',24,24,2),
           ('third-wheel','escape-wheel',24,16,2),
           ('cannon-pinion','counter-wheel',12,36,1.225),
           ('counter-pinion','hour-wheel',14,56,.84)]
    results=[]
    inv=np.linalg.inv(P)
    for a,b,za,zb,module in pairs:
        plates=[names[a],names[b]]
        shapes=[Polygon(p['loops'][0],p['loops'][1:]) for p in plates]
        d=float(np.linalg.norm(np.array(plates[0]['M'])[:3,3]-np.array(plates[1]['M'])[:3,3]))
        assert abs(d-module*(za+zb)/2)<1e-6
        ra,rb=[motion.defs[p['driver']]['ratio'] for p in plates]
        assert abs(ra*za+rb*zb)<1e-6
        gaps=[]
        for t in np.linspace(0,1/(za*abs(ra)),361):
            poses=motion.at(t)
            transformed=[]
            for p,poly in zip(plates,shapes):
                m=inv@poses[p['driver']]@p['M']
                transformed.append(affine_transform(poly,[m[0,0],m[0,1],m[1,0],m[1,1],m[0,3],m[1,3]]))
            gaps.append(transformed[0].distance(transformed[1]))
        results.append(dict(pair=[a,b],teeth=[za,zb],module=module,center_distance_mm=d,
                            samples=len(gaps),min_gap_mm=min(gaps),max_gap_mm=max(gaps)))
        print(results[-1],flush=True)
        assert 0 < min(gaps) <= max(gaps) < .12
    return results

if __name__=='__main__':
    qa=QA/'round3'
    laser=Path('output/laser_sheets/tourbillon.svg')
    path=Path('public/puzzles/tourbillon/blueprint.json')
    bp=json.loads(path.read_bytes())
    for name in VIEWS:
        assert (qa/(name+'.png')).read_bytes()==(qa/'cycles'/(name+'.png')).read_bytes()
    matches=check_meshes(bp)
    report=verify(bp,qa,laser,path.stat().st_size)
    gates=report['gates']
    report['meshes']=matches
    assert all((QA/f'round{n}'/'falsifier_report.json').exists() for n in (1,2,3))
    metrics=dict(part_count=len(bp['parts']),blueprint_kb=report['blueprint_bytes']/1024,
                 csg_max_vol_mm3=gates['F1']['max_vol_mm3'],unseated_count=gates['F2']['unseated_count'],
                 causality_pass=gates['F3']['causality_pass'],min_wall_mm=gates['F4']['min_wall_mm'],
                 svg_overlap_count=gates['F4']['svg_overlap_count'],rounds_completed=3)
    report.update(metrics)
    report['blueprint_kb_divisor']=1024
    report['player_count']=len(gates['F3']['removals'])
    report['physical_note']='Pin-and-slot kinematic model. Energy storage, escapement locking, friction, glue strength and laser cutting have not been physically tested.'
    (QA/'falsifier_report.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8')
    print(metrics,{k:g['pass'] for k,g in gates.items()},report['passed'])
    assert report['passed']

