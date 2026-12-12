"""Rebuild all three rounds or re-evaluate the current serialized deliverables."""
from verify import *
from fabricate import wall,sheet
from proof import meshdata,overlay
from PIL import Image
import subprocess,shutil,math
FOLDER=QA/'round3'
VIEWS=['front_headon','hero_34','hero_34_opp','left','right','rear','top','joint_macro']
def gear_test(c):
    players={p['playerSlot']:p for p in c['parts'] if p['role']=='player'}
    assert sorted(players)==[1,2,3,4]
    lookup={p['name']:p for p in c['parts']}
    a,b=map(poly,[players[2],players[3]])
    da,db,dp=[c['kinematics']['drivers'][k] for k in ['drive','pinion','prop']]
    dist=math.dist(da['origin'],db['origin'])
    assert isclose(dist,PITCH*(15+10)/2,abs_tol=1e-10)
    assert da['ratio']*15+db['ratio']*10==0 and db==dp
    alpha=radians(20)
    def path_of_contact(z):
        r=z*PITCH/2
        return sqrt((r+.76*PITCH)**2-(r*cos(alpha))**2)
    cr=(path_of_contact(15)+path_of_contact(10)-dist*sin(alpha))/(pi*PITCH*cos(alpha))
    clearances=[];stall=[]
    for theta in np.linspace(0,24,361):
        g=translate(rotate(a,theta,origin=(0,0)),0,-dist)
        h=rotate(b,theta*(-15/10),origin=(0,0))
        assert g.intersection(h).area<1e-9
        clearances.append(g.distance(h))
        # Hold the pinion fixed while advancing the driver 1 degree through flank lash.
        pushed=translate(rotate(a,theta+1,origin=(0,0)),0,-dist)
        stall.append(pushed.intersection(h).area)
    shaft=nx.DiGraph()
    for i,key in [(2,'drive-key-103'),(3,'pinion-key-103'),(4,'pinion-key-107')]:
        keyplate=lookup[key]
        keyprofile=poly(keyplate)
        owner=players[i]
        assert abs(owner['M'][2][3]-keyplate['M'][2][3])<2
        assert owner['M'][1][3]==keyplate['M'][1][3] and owner['M'][0][3]==keyplate['M'][0][3]
        if any(Polygon(h).equals(keyprofile) for h in poly(owner).interiors):
            assert rotate(keyprofile,5,origin=(0,0)).intersection(poly(owner)).area>.01
            shaft.add_edge(*{2:('input',2),3:(3,'spindle'),4:('spindle',4)}[i],ratio=1)
    assert len(poly(players[4]).interiors)==1
    if cr>1 and max(clearances)<.12 and min(stall)>.001:
        shaft.add_edge(2,3,ratio=-15/10)
    def tip(skip):
        graph=shaft.copy()
        if skip is not None:graph.remove_node(skip)
        if 4 not in graph or not nx.has_path(graph,'input',4):return 0
        path=nx.shortest_path(graph,'input',4)
        rate=da['ratio']*prod(graph[u][v]['ratio'] for u,v in zip(path,path[1:]))
        assert rate==dp['ratio']
        radius=max(hypot(x,y) for x,y in players[4]['loops'][0])
        return max(2*radius*abs(sin(rate*pi*k/72)) for k in range(72))
    displacement=tip(None)
    losses={i:tip(i) for i in (2,3,4)}
    runtime=json.loads((FOLDER/'webgl.json').read_text())['runtime_tip_displacement_mm']
    passed=displacement>0 and all(v==0 for v in losses.values()) and runtime['0']>0 and all(runtime[str(i)]==0 for i in range(1,5))
    return dict(causality_pass=passed,gear_teeth=[15,10],module_mm=PITCH,center_distance_mm=dist,
        pressure_angle_deg=20,contact_ratio=cr,tooth_samples=len(stall),flank_clearance_mm=[min(clearances),max(clearances)],
        stalled_min_interference_mm2=min(stall),tip_excursion_mm=displacement,mechanical_leave_one_out_mm=losses,
        runtime_leave_one_out_mm=runtime,structural_slot=1,identity_at_rest=True)
def rebuild():
    from atlas import bake
    for n in ([3] if '--final-only' in sys.argv else [1,2,3]):
        directory=QA/f'round{n}'
        directory.mkdir(parents=True,exist_ok=True)
        subprocess.run([sys.executable,'-B',str(Path(__file__).with_name('verify.py')),str(n)],check=True)
        if n==1:continue
        c=json.loads((directory/'geometry.json').read_text())
        bake(c,directory);meshdata(c,directory)
        if n==2:overlay(c,directory)
        args=[r'C:\Program Files\Blender Foundation\Blender 5.1\blender.exe','--background','--factory-startup',
            '--python-exit-code','1','--python',str(Path(__file__).with_name('cycles.py')),'--',str(n)]
        if n==2:args+=['front_headon','hero_34','left']
        with (directory/'render.log').open('w') as log:subprocess.run(args,stdout=log,stderr=subprocess.STDOUT,check=True)
    overlay(c,FOLDER,True)
    PUB.mkdir(exist_ok=True,parents=True)
    for name in ['contact.png','blueprint.json']:shutil.copyfile(FOLDER/name,PUB/name)
    subprocess.run(['node',str(Path(__file__).with_name('webgl.mjs'))],check=True)
def report():
    path=PUB/'blueprint.json'
    c=json.loads(path.read_text())
    assert path.stat().st_size<200000 and path.read_bytes()==(FOLDER/'blueprint.json').read_bytes()
    assert (PUB/'contact.png').read_bytes()==(FOLDER/'contact.png').read_bytes()
    assert c['schema']=='kinetic-birch-blueprint/v1' and c['stockMm']==2
    atlas=Image.open(PUB/'contact.png')
    assert list(atlas.size)==c['atlas']['size'] and atlas.getextrema()[2]==(0,0)
    tiles=[]
    for p in c['parts']:
        x,y,w,h,lo,pitch=p['uvChart']
        assert x+2*w+2<=atlas.width and y+h<=atlas.height
        tiles.append(box(x,y,x+2*w+2,y+h))
    assert all(a.intersection(b).area==0 for a,b in combinations(tiles,2))
    a,b,s=physical(c,FOLDER)
    f3=gear_test(c)
    fabrication=dict(**wall(c),**sheet(c,SVG),insertion=s,peak_sweep_mm3=max(item['max_vol_mm3'] for item in s.values()))
    cal=json.loads((FOLDER/'registration.json').read_text())
    for name in ['overlay_front.png','overlay_side.png']:
        shutil.copyfile(FOLDER/name,QA/name)
        assert Image.open(QA/name).size==(768,489)
    cam=json.loads((FOLDER/'cameras.json').read_text())
    browser=json.loads((FOLDER/'webgl.json').read_text())
    assert len(cam)==8 and not browser['errors'] and browser['part_count']==len(c['parts'])
    for name in VIEWS:
        settings=cam[name]
        assert settings['samples']==64 and settings['denoised'] and settings['blender'].startswith('5.1')
        for prefix in ('','webgl_'):
            im=Image.open(FOLDER/(prefix+name+'.png'))
            assert im.size==(1024,1024) and np.array(im).std()>10
    rounds=[json.loads((QA/f'round{i}'/'geometry.json').read_text()) for i in [1,2,3]]
    assert len(set(len(r['parts']) for r in rounds))==3
    criteria=[a['max_vol_mm3']<=8e-5 and not a['unresolved_pairs'],not b['unseated_count'] and b['max_contact_gap_mm']<=.12,
        f3['causality_pass'],fabrication['min_wall_mm']>=1.5 and not fabrication['invalid'] and not fabrication['svg_overlap_count'] and
        fabrication['peak_sweep_mm3']<=8e-5,all(k in cal for k in ('front','side')),all(browser['views'][k]>0 for k in VIEWS)]
    metrics=dict(part_count=len(c['parts']),blueprint_kb=path.stat().st_size/1000,blueprint_bytes=path.stat().st_size,
        csg_max_vol_mm3=a['max_vol_mm3'],unseated_count=b['unseated_count'],causality_pass=f3['causality_pass'],
        min_wall_mm=fabrication['min_wall_mm'],svg_overlap_count=fabrication['svg_overlap_count'],rounds_completed=len(rounds))
    results=dict(**metrics,passes=all(criteria),gates={f'F{i+1}':bool(flag) for i,flag in enumerate(criteria)},F1=a,F2=b,F3=f3,F4=fabrication,
        F5=dict(registration=cal,opacity=.5,reference='docs/stage2_concepts/gpt/03_ortho_4view.png'),
        F6=dict(cameras=cam,webgl=browser),round_part_counts=[len(r['parts']) for r in rounds],physical_fabrication_tested=False)
    (QA/'falsifier_report.json').write_text(json.dumps(results,indent=2))
    print(metrics,results['gates'],f3,flush=True)
    assert results['passes']
if __name__=='__main__':
    if '--rebuild' in sys.argv:rebuild()
    report()
