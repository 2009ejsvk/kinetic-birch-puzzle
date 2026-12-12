"""Cross-check the reviewed files against both CAD and independent validators."""
import hashlib,shutil,json
import numpy as np
from PIL import Image
from cad_engine.falsifier import VIEWS
from cad_engine.motion import Motion
from cad_engine.notch import solid
from scripts.audit_all_puzzles import audit as independent, ROOT, summary
from .build import QA,TARGET,LASER
from .audit import audit

def mesh_probe(bp):
    # One whole pitch of the 16:16 crown pair. Check a locked-output
    # counterfactual in addition to the commanded trajectory.
    motion=Motion(bp)
    bodies={p['name']:solid(p).transform(np.array(p['M'])[:3]) for p in bp['parts']
            if p['name'].startswith(('azimuth-involute','trundle-'))}
    pinion=bodies.pop('azimuth-involute')
    free=[]; locked=[]; gaps=[]
    for i in range(91):
        pose=motion.at(i/(16*90))
        gear=pinion.transform(pose['wind'][:3])
        # Only the two approaching pins and their immediate neighbours can reach +Z.
        pins=[bodies['trundle-%02d'%k] for k in [15,0,1,2,3]]
        moved=[p.transform(pose['crown'][:3]) for p in pins]
        free.append(max((gear^p).volume() for p in moved))
        gaps.append(min(gear.min_gap(p,1.) for p in moved))
        locked.append(max((gear^p).volume() for p in pins))
    return dict(samples=len(free),step_deg=.25,peak_volume_mm3=max(free),
        minimum_gap_mm=min(gaps),locked_crown_peak_mm3=max(locked),
        torque_interlock=max(free)<.00008 and max(locked)>.00008)

def certify():
    folder=QA/'round3'
    bp=json.loads((TARGET/'blueprint.json').read_bytes())
    (folder/'cycles').mkdir(exist_ok=True)
    for v in VIEWS:shutil.copyfile(folder/(v+'.png'),folder/'cycles'/(v+'.png'))
    cross=independent(ROOT,'lighthouse')
    summary(cross)
    (QA/'independent.json').write_text(json.dumps(cross,indent=2))
    report=audit(3)
    report['independent_pass']=cross['passed']
    report['contact_bytes']=(TARGET/'contact.png').stat().st_size
    report['channel_ranges']=Image.open(TARGET/'contact.png').convert('RGB').getextrema()
    report['rounds_completed']=sum((QA/f'round{n}'/'falsifier_report.json').exists() for n in (1,2,3))
    report['sha256']={str(path):hashlib.sha256(path.read_bytes()).hexdigest() for path in [TARGET/'blueprint.json',TARGET/'contact.png',LASER]}
    report['gear_probe']=mesh_probe(bp)
    report['passed'] &= cross['passed'] and report['gear_probe']['torque_interlock']
    g=report['gates']
    report.update(blueprint_kb=report['blueprint_bytes']/1024,csg_max_vol_mm3=g['F1']['max_vol_mm3'],
        unseated_count=g['F2']['unseated_count'],causality_pass=g['F3']['causality_pass'],
        min_wall_mm=g['F4']['min_wall_mm'],svg_overlap_count=g['F4']['svg_overlap_count'],
        passed_slots=cross['F3']['passed_slots'],player_count=cross['F3']['players'],
        worst_spanning_gap_mm=cross['F2']['worst_spanning_gap_mm'])
    print({k:v for k,v in report.items() if k!='gates'})
    (QA/'falsifier_report.json').write_text(json.dumps(report,indent=2,allow_nan=False))
    assert report['passed']
if __name__=='__main__':certify()
