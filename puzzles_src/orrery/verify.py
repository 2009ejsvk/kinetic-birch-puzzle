"""Run after human/visual review. Neither audit infers a review from file presence."""
import json
import shutil
import re
from pathlib import Path
from xml.etree import ElementTree
from shapely import Polygon,LineString
from cad_engine.falsifier import VIEWS,verify
from scripts.audit_all_puzzles import audit,summary
from .release import qa,laser,atlas

def check_marks():
    root=ElementTree.parse(laser).getroot()
    stock={}
    for path in root.findall('{*}path'):
        loops=[[tuple(map(float,pt.split(','))) for pt in ring.split('L')]
               for ring in re.findall('M([^Z]+)Z',path.attrib['d'])]
        stock[path.attrib['id'].split('-')[1]]=Polygon(loops[0],loops[1:])
    marks=root.findall('{*}polyline')
    for item in marks:
        path=LineString([tuple(map(float,s.split(','))) for s in item.attrib['points'].split()])
        assert stock[item.attrib['id'].split('-')[1]].covers(path),item.attrib['id']
    return len(marks)

def finish():
    for view in VIEWS:
        shutil.copyfile(qa/'cycles'/(view+'.png'),qa/(view+'.png'))
    for view in ['overlay_front','overlay_side']:
        shutil.copyfile(qa/(view+'.png'),qa.parent/(view+'.png'))
    inspected=check_marks()
    print('engraving paths within stock',inspected,flush=True)
    independent=audit(Path.cwd(),'orrery')
    summary(independent)
    (qa/'independent.json').write_text(json.dumps(independent,indent=2))
    source=atlas.with_name('blueprint.json')
    bp=json.loads(source.read_bytes())
    report=verify(bp,qa,laser,source.stat().st_size)
    gates=report['gates']
    rounds=[json.loads((qa.parent/f'round{i}'/'falsifier_report.json').read_text()) for i in range(1,4)]
    report.update(blueprint_kb=report['blueprint_bytes']/1000,contact_bytes=atlas.stat().st_size,
                  csg_max_vol_mm3=gates['F1']['max_vol_mm3'],unseated_count=gates['F2']['unseated_count'],
                  causality_pass=gates['F3']['causality_pass'],player_count=len(gates['F3']['removals']),
                  min_wall_mm=gates['F4']['min_wall_mm'],svg_overlap_count=gates['F4']['svg_overlap_count'],
                  rounds_completed=len(rounds),engraving_paths_checked=inspected,independent_pass=independent['passed'])
    (qa.parent/'falsifier_report.json').write_text(json.dumps(report,indent=2))
    print({k:v for k,v in report.items() if k!='gates'})
    print({k:v['pass'] for k,v in gates.items()})
    assert report['passed'] and independent['passed']

if __name__=='__main__':finish()

