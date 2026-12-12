"""Run after rendering and manual inspection. Keep visual approval distinct from file inventory."""
import json,sys,shutil,hashlib
from pathlib import Path
import numpy as np,cv2
from .build import qa,public,key,laser,world
from cad_engine.falsifier import VIEWS,verify
from cad_engine.motion import Motion
from scripts.audit_all_puzzles import audit,ROOT,summary

folder=qa/'round3'
def contact_sheets():
    for k in ['mobile','fold','cycles','atlas']:
        if k=='atlas':
            images=[qa/'round1/contact.png',qa/'round2/contact.png',public/'contact.png']
        elif k=='cycles':
            images=[folder/(v+'.png') for v in VIEWS]
        else:
            images=[folder/'webgl'/(k+'_'+v+'.png') for v in VIEWS]
        cells=[]
        for path in images:
            a=cv2.imread(str(path))
            assert a is not None,path
            h,w=a.shape[:2];size=384 if k!='mobile' else 540
            f=size/max(h,w)
            b=cv2.resize(a,None,fx=f,fy=f,interpolation=cv2.INTER_AREA)
            cell=np.zeros((size,size if k!='mobile' else 256,3),np.uint8)
            cell[:len(b),:b.shape[1]]=b
            cells.append(cell)
        out=np.hstack(cells) if k=='atlas' else np.vstack([np.hstack(cells[i:i+4]) for i in [0,4]])
        cv2.imwrite(str(qa/(k+'.jpg')),out,[cv2.IMWRITE_JPEG_QUALITY,95])
def record():
    cycle=folder/'cycles';cycle.mkdir(exist_ok=True)
    for v in VIEWS: shutil.copyfile(folder/(v+'.png'),cycle/(v+'.png'))
    raw=(public/'blueprint.json').read_bytes()
    bp=json.loads(raw)
    assert all(np.allclose(m,np.eye(4)) for m in Motion(bp).at(0).values())
    report=verify(bp,folder,laser,len(raw))
    independent=audit(ROOT,key)
    summary(independent)
    (qa/'independent.json').write_text(json.dumps(independent,indent=2))
    review=json.loads((folder/'review.json').read_text())
    bounds=np.array([world(p).bounding_box() for p in bp['parts']])
    faces=np.array([world(p).bounding_box() for p in bp['parts'] if p['name'].startswith(('cheek','forehead','auricular','crest','cap','crown'))])
    limits=bounds[:,3:].max(0)-bounds[:,:3].min(0)
    gates=report['gates']
    report.update(rounds_completed=3,sha256=hashlib.sha256(raw).hexdigest(),
        blueprint_kb=len(raw)/1000,stock_mm=2,overall_mm_xyz=limits.tolist(),
        head_width_mm=float(faces[:,3].max()-faces[:,0].min()),
        csg_max_vol_mm3=gates['F1']['max_vol_mm3'],unseated_count=gates['F2']['unseated_count'],
        causality_pass=gates['F3']['causality_pass'],min_wall_mm=gates['F4']['min_wall_mm'],
        svg_overlap_count=gates['F4']['svg_overlap_count'],
        opposing_laps=len(json.loads((folder/'mortises.json').read_text())),
        independent_audit='independent.json',cycles='Blender 5.1.2 OPTIX 64 samples 1024 x 1024',
        mechanical_scope='Collision and linkage perturbation only. No force, adhesive, bearing wear, gravity return or kerf test.',
        visual_verdict=review['verdict'])
    for k in ['F5','F6']:
        gates[k]['evidence_complete']=gates[k]['pass']
        gates[k]['pass']=gates[k]['pass'] and review[k]
    report['passed']=all(g['pass'] for g in gates.values()) and independent['passed']
    for f in [qa,folder]:
        (f/'falsifier_report.json').write_text(json.dumps(report,indent=2))
    print({k:v for k,v in report.items() if k!='gates'})
    print({k:v['pass'] for k,v in gates.items()})
if __name__=='__main__':
    record() if 'record' in sys.argv else contact_sheets()
