"""Verify the delivered cartridge and require a separate visual sign-off."""
import json
from hashlib import sha256
from pathlib import Path
from PIL import Image
import numpy as np
from cad_engine.falsifier import verify, VIEWS
from scripts.audit_all_puzzles import audit,summary

qa=Path('qa/gondola')
last=qa/'round3'
public=Path('public/puzzles/gondola')
laser=Path('output/laser_sheets/gondola.svg')
data=(public/'blueprint.json').read_bytes()
bp=json.loads(data)
assert data==(last/'blueprint.json').read_bytes()
atlas=Image.open(public/'contact.png')
assert max(len(data),(public/'contact.png').stat().st_size)<200000
assert list(atlas.size)==bp['atlas']['size']
assert atlas.getextrema()[2]==(0,255)
for driver in bp['kinematics']['drivers'].values():
    if driver['type']=='keyframes':
        assert len(driver['frames'])==72 and np.array_equal(driver['frames'][0],np.eye(4))
for name in VIEWS:
    f=last/(name+'.png')
    assert f.read_bytes()==(last/'cycles'/f.name).read_bytes()
    assert Image.open(f).size==(1024,1024)
    for mode in ['mobile','fold']:
        im=Image.open(last/'webgl'/(mode+'_'+name+'.png'))
        assert im.getextrema()[0][1]-im.getextrema()[0][0]>60
snapshots=[]
for i in [1,2,3]:
    path=qa/f'round{i}'/'blueprint.json'
    snapshots.append(dict(round=i,sha256=sha256(path.read_bytes()).hexdigest(),
                          parts=len(json.loads(path.read_bytes())['parts'])))
assert len(set(row['sha256'] for row in snapshots))==3
independent=audit(Path.cwd(),'gondola')
summary(independent)
(qa/'independent.json').write_text(json.dumps(independent,indent=2))
result=verify(bp,last,laser,len(data))
g=result['gates']
metrics=dict(part_count=result['part_count'],blueprint_kb=len(data)/1000,blueprint_kib=len(data)/1024,
             contact_png_bytes=(public/'contact.png').stat().st_size,
             csg_max_vol_mm3=g['F1']['max_vol_mm3'],unseated_count=g['F2']['unseated_count'],
             causality_pass=g['F3']['causality_pass'],causal_slots=sum(x['causal'] for x in g['F3']['removals']),
             min_wall_mm=g['F4']['min_wall_mm'],svg_overlap_count=g['F4']['svg_overlap_count'],
             rounds_completed=len(snapshots))
print(metrics)
print({k:v['pass'] for k,v in g.items()})
result.update(metrics,history=snapshots,independent_pass=independent['passed'])
result['passed'] &= independent['passed']
(qa/'falsifier_report.json').write_text(json.dumps(result,indent=2))
assert result['passed'] and metrics['causal_slots']==8

