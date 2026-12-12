"""Falsify the published cartridge independently from the generator's unrounded geometry."""
from pathlib import Path
from itertools import combinations
from xml.etree import ElementTree as ET
from hashlib import sha256
import json,re
import numpy as np
from PIL import Image
import networkx as nx
from shapely import Polygon,box
from audit import check,solid,read,displacement
from ornament import ROOT,QA,PUBLIC
DIR=QA/'round3'
VIEWS='front_headon hero_34 hero_34_opp left right rear top joint_macro'.split()
LASER=ROOT/'output/laser_sheets/theatre.svg'
def causality(bp):
    players={p['playerSlot']:p for p in bp['parts'] if p['role']=='player'}
    ds=bp['kinematics']['drivers']
    assert sorted(players)==list(range(1,8))
    assert all(np.allclose(displacement(d,0),np.eye(4)) for d in ds.values())
    train=nx.DiGraph()
    for j,p in players.items():
        assert p['driver']==p['insert']['causesDriver']==f'P{j}'
        assert ds[p['driver']]['requiresSlot']==j
        for i in p['insert']['dependsOn']:train.add_edge(i,j)
    assert set(train.edges)=={(1,3),(2,4),(3,5),(4,5),(5,6),(6,7)}
    def center(i):return np.asarray(players[i]['M'])[:3,3]
    def count(i):
        # Count rising tip crossings independently of wheel names.
        pts=np.asarray(players[i]['loops'][0])
        r=np.linalg.norm(pts,axis=1)
        return int(((r[:-1]<r.max()-.5)&(r[1:]>=r.max()-.5)).sum())
    meshes=[]
    for i,j in [(1,3),(2,4),(3,5),(4,5)]:
        a,b=count(i),count(j)
        actual=float(np.linalg.norm(center(i)-center(j)))
        assert abs(actual-1.25*(a+b))<1e-6 and center(i)[2]==center(j)[2]
        assert abs(a*ds[f'P{i}']['ratio']+b*ds[f'P{j}']['ratio'])<1e-8
        meshes.append(dict(slots=[i,j],teeth=[a,b],module_mm=2.5,distance_mm=actual))
    pin=next(p for p in bp['parts'] if p['name']=='crank-pin-20')
    peg=next(p for p in bp['parts'] if p['name']=='pendant-pin-24')
    traces=[];cam_error=[];hook_error=[]
    for k in range(72):
        M={d:displacement(s,k) for d,s in ds.items()}
        in_rocker=np.linalg.inv(M['P6']@players[6]['M'])@M['P5']@pin['M']
        cam_error.append(abs(in_rocker[0,3]))
        assert 39.99<in_rocker[1,3]<56.01
        in_hook=np.linalg.inv(M['P7']@players[7]['M'])@M['P6']@peg['M']
        hook_error.append(np.linalg.norm(in_hook[:3,3]-[0,60,0]))
        traces.append((M['P7']@players[7]['M'])[0,3])
    assert max(cam_error+hook_error)<.001
    # Each source supplies one path into the crown. Test physical continuity separately
    # from the game's two-input interlock and its recursively seated prerequisites.
    tests=[]
    for omit in players:
        trial=train.copy();trial.remove_node(omit)
        powered=sum(i in trial and 7 in trial and nx.has_path(trial,i,7) for i in [1,2])
        def ready(j):
            return j!=omit and all(ready(i) for i in players[j]['insert']['dependsOn'])
        after=float(np.ptp(traces)) if ready(7) else 0.
        tests.append(dict(slot=omit,remaining_drive_paths=powered,interlocked_swing_mm=after,
                          passed=powered<2 and after<np.ptp(traces)))
    ok=all(t['passed'] for t in tests)
    return dict(passed=ok,causality_pass=ok,mesh=meshes,drive_paths=2,full_swing_mm=float(np.ptp(traces)),
                peak_cam_center_error_mm=float(max(cam_error)),peak_hook_center_error_mm=float(max(hook_error)),
                removals=tests,method='Two-input assembly interlock. Removing a column branch breaks that torque path. A single branch can still turn the physical crown.')

def wall(poly):
    # Width is limited by hole separations and first topological loss under inward offset.
    rings=[poly.exterior,*poly.interiors]
    hi=min([2.]+[a.distance(b) for a,b in combinations(rings,2)])
    lo=0
    for _ in range(18):
        mid=(hi+lo)/2
        q=poly.buffer(-mid/2,quad_segs=32)
        if not q.is_empty and q.geom_type=='Polygon' and len(q.interiors)==len(poly.interiors):lo=mid
        else:hi=mid
    return lo

def fabrication(bp):
    ps=bp['parts']
    assert bp['stockMm']==2
    for p in ps:
        poly=read(p)
        assert p['thickness']==2 and poly.is_valid and poly.exterior.is_ccw
        assert all(not r.is_ccw for r in poly.interiors)
        R=np.array(p['M'])[:3,:3]
        assert np.allclose(R.T@R,np.eye(3),atol=.000001) and abs(np.linalg.det(R)-1)<.000001
    walls={p['name']:wall(read(p)) for p in ps}
    doc=ET.parse(LASER).getroot()
    sheet=box(*map(float,doc.attrib['viewBox'].split()))
    cuts=[]
    for el in doc.findall('{*}path'):
        paths=[[tuple(map(float,s.split(','))) for s in l.split('L')] for l in re.findall('M([^Z]+)Z',el.attrib['d'])]
        q=Polygon(paths[0],paths[1:])
        assert q.is_valid and sheet.covers(q)
        cuts.append(q)
    assert len(cuts)==len(ps)
    overlaps=sum(a.intersection(b).area>1e-9 for a,b in combinations(cuts,2) if a.intersects(b))
    # With +Z extrusion and a -Z insertion stroke the swept volume is exactly a longer prism.
    G=nx.DiGraph()
    for p in ps:
        if p['insert']:
            assert p['insert']['axis']==[0,0,-1]
            G.add_node(p['playerSlot'])
            for q in p['insert']['dependsOn']:G.add_edge(q,p['playerSlot'])
    owners=[p['playerSlot'] or p.get('requiresSlot') for p in ps]
    base=[solid(p) for p in ps]
    results={}
    for k in G:
        pre=nx.ancestors(G,k)
        stroke=next(p['insert']['travel'] for p in ps if p['playerSlot']==k)
        for p,owner in zip(ps,owners):
            if owner!=k:continue
            assert np.allclose(np.array(p['M'])[:3,2],[0,0,1])
            prism=solid(p,stroke);a=prism.bounding_box();peak=0.
            for s,other in zip(base,owners):
                if other and other not in pre:continue
                b=s.bounding_box()
                if all(min(a[i+3],b[i+3])>max(a[i],b[i])+1e-9 for i in range(3)):
                    peak=max(peak,abs((prism^s).volume()))
            results[p['name']]=peak
    w=min(walls.values());v=max(results.values())
    return dict(passed=w>=1.5 and v<=.00008 and overlaps==0,min_wall_mm=round(w,6),weakest=min(walls,key=walls.get),
                svg_overlap_count=overlaps,cut_count=len(cuts),invalid=0,max_insertion_mm3=v,sweep_mm3=results)

def evidence():
    align=json.loads((DIR/'alignment.json').read_text())
    review=json.loads((DIR/'review.json').read_text())
    for label in ['front','side']:
        path=DIR/f'overlay_{label}.png'
        assert align[label]['alpha']==.5 and Image.open(path).size==(768,480)
        (QA/path.name).write_bytes(path.read_bytes())
    f5=dict(passed=review['overlay'],alignment=align)
    log=(DIR/'cycles.log').read_text(encoding='utf8')
    hashes={}
    for view in VIEWS:
        assert view+'.png' in log
        for prefix,w in [('',1024),('webgl/mobile_',430),('webgl/fold_',760)]:
            path=DIR/f'{prefix}{view}.png'
            with Image.open(path) as im:
                assert im.size==(w,w)
                im.verify()
            hashes[str(path.relative_to(DIR))]=sha256(path.read_bytes()).hexdigest()
    assert 'Theatre 5.1.' in log and '64 True' in log
    return f5,dict(passed=set(review['views'])==set(VIEWS),renderer=log.splitlines()[0],sha256=hashes,review=review)

if __name__=='__main__':
    data=(PUBLIC/'blueprint.json').read_bytes()
    bp=json.loads(data)
    assert len(data)<200000 and data==(DIR/'model.json').read_bytes()
    assert (PUBLIC/'contact.png').read_bytes()==(DIR/'contact.png').read_bytes()
    assert list(Image.open(PUBLIC/'contact.png').size)==bp['atlas']['size']
    assert LASER.read_bytes()==(DIR/'theatre.svg').read_bytes()
    f1,f2=check(bp);f3=causality(bp);f4=fabrication(bp);f5,f6=evidence()
    gates={f'F{i+1}':dict(g,**{'pass':bool(g['passed'])}) for i,g in enumerate((f1,f2,f3,f4,f5,f6))}
    rounds=len({(QA/f'round{n}/model.json').read_bytes() for n in range(1,4)})
    summary=dict(id=bp['id'],passed=all(g['passed'] for g in gates.values()) and rounds==3,
                 part_count=len(bp['parts']),blueprint_kb=len(data)/1024,blueprint_bytes=len(data),
                 csg_max_vol_mm3=f1['max_vol_mm3'],unseated_count=f2['unseated_count'],causality_pass=f3['causality_pass'],
                 min_wall_mm=f4['min_wall_mm'],svg_overlap_count=f4['svg_overlap_count'],rounds_completed=rounds,
                 physical_fabrication_tested=False)
    print(summary)
    for path in (DIR,QA):
        (path/'falsifier_report.json').write_text(json.dumps(dict(**summary,gates=gates),indent=2,default=lambda v:v.item()))
    assert summary['passed']

