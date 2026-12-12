"""Compile from the project root with python -B puzzles_src/theatre/build.py 1|2|3."""
from ornament import *
import json,sys
from shapely import get_parts
from etch import moon_ink
import manifold3d as mf

STAGE=int(sys.argv[1]) if __name__=='__main__' else 3
OUT=QA/f'round{STAGE}'
parts=[]
drivers={'fixed':dict(type='fixed')}
XY=[(-98,194-sqrt(65**2-58**2)-sqrt(55**2-40**2)),(98,194-sqrt(65**2-58**2)-sqrt(55**2-40**2)),
    (-58,194-sqrt(65**2-58**2)),(58,194-sqrt(65**2-58**2)),(0,194)]
teeth=[24,24,20,20,32]
FRONT=np.eye(3)
TOP=np.array([[1,0,0],[0,0,1],[0,-1,0]])
SIDE=np.array([[0,0,1],[0,1,0],[-1,0,0]])
def numbers(a,dec=2):
    def fix(x):
        if isinstance(x,list):return [fix(i) for i in x]
        return int(x) if int(x)==x else x
    return fix(np.round(np.asarray(a,float),dec).tolist())
def add(name,p,pos=(0,0,0),basis=FRONT,mat='birch',ink=(),slot=None,driver='fixed',tol=.14,req=None):
    if p.geom_type!='Polygon': raise ValueError((name,p.geom_type,[i.area for i in p.geoms]))
    p=orient(p.simplify(tol),1)
    loops=[numbers(r.coords) for r in [p.exterior,*p.interiors]]
    poly=Polygon(loops[0],loops[1:])
    if not poly.is_valid:raise ValueError(name)
    M=np.eye(4)
    M[:3,:3]=basis
    M[:3,3]=pos
    if STAGE>=3 and ink:
        stock=poly.buffer(-.24)
        ink=[list(seg.coords) for l in ink for seg in get_parts(LineString(l).intersection(stock)) if seg.length>.26]
    if slot:driver='P'+str(slot)
    item=dict(name=name,role='player' if slot else 'static',playerSlot=slot,driver=driver,
              M=numbers(M,7),loops=loops,engrave=[numbers(l,1) for l in ink],thickness=2,material=mat,insert=None)
    if req:item['requiresSlot']=req
    if slot:
        item['insert']=dict(axis=[0,0,-1],travel=45,sheetRot=0,targetFocus=numbers(pos),dependsOn={1:[],2:[],3:[1],4:[2],5:[3,4],6:[5],7:[6]}[slot],causesDriver=driver)
    parts.append(item)

def half_lap(profile,cutters):
    # Machine the complete stock prism, then recover sheet loops from the centre slice.
    blank=mf.CrossSection([np.asarray(r.coords)[:-1] for r in [profile.exterior,*profile.interiors]],mf.FillRule.EvenOdd).extrude(2).translate((0,0,-1))
    for x0,y0,x1,y1 in cutters:
        cutter=mf.Manifold.cube((x1-x0,y1-y0,4)).translate((x0,y0,-2))
        blank=blank-cutter
    assert blank.status()==mf.Error.NoError
    loops=sorted(blank.slice(0.).to_polygons(),key=lambda l:-Polygon(l).area)
    return Polygon(loops[0],loops[1:])

def chassis():
    depth=.815 if STAGE>=3 else 1
    for y,rx,rz,mat in [(1,143,75,'birch'),(3,139,72,'walnut'),(5,137,69,'emissive_lantern'),
                         (7,139,72,'walnut'),(9,141,73,'birch'),(11,136,70,'birch')]:
        p=disk(0,0,rx,96,rz*depth)
        ink=[]
        if y in [3,5,7]:p-=disk(0,0,rx-7,96,rz*depth-7)
        if y==11:
            p-=disk(0,0,69,80,62*depth)
            ink=[arc(0,0,132,n=88,ry=66*depth)]
            for s in [-1,1]:
                for z in [-12,0,12]:
                    p-=box(s*100-5,-z-1,s*100+5,-z+1)
        add(f'plinth-{y}',p,(0,y,0),TOP,mat,ink,tol=.045)
    ink=[arc(0,0,r,n=72) for r in [26,47,49,59]]
    for j in range(16):
        t=j*pi/8
        r=54 if j%4==0 else (42 if j%2==0 else 23)
        inner=7 if j%2==0 else 9
        pt=lambda r,t:(r*cos(t),r*sin(t))
        ink.append([pt(inner,t-pi/8),pt(r,t),pt(inner,t+pi/8),pt(0,0),pt(r,t)])
        if j%4:ink.append(outside(star(*pt(54,t),3.6)))
    ink=[[(u,v*depth) for u,v in l] for l in ink]
    add('indigo-compass',disk(0,0,69,80,62*depth),(0,11,0),TOP,'walnut',ink,tol=.045)
    frame,ink=facade(XY,STAGE>1)
    for s in [-1,1]:frame=frame.union(box(100*s-5,10,100*s+5,13))
    # Opposing half laps cut from the bottom of the central arch and the top of its ties.
    for z in [-12,0,12]:
        p=frame
        if z==0:
            p=half_lap(p,[(s*x-1,11,s*x+1,61) for s in [-1,1] for x in [74.7,126.3]])
        add(f'firmament-{z}',p,(0,0,z),ink=ink if z else [],tol=.18)
    for s in [-1,1]:
        for x in [74.7,126.3]:
            h=145 if x>100 and STAGE>=3 else 110
            p=half_lap(box(-11,12,11,h),[(-1,61,1,h+1)])
            for u in [-6,6]:
                for y in range(72,h-3,14):p-=star(u,y,3)
            for y in (24,38,52):p-=star(0,y,5)
            ink=[[(u,15),(u,h-3)] for u in (-9,9)]
            add(f'lattice-{s*x}',p,(s*x,0,0),SIDE,ink=ink)
        if STAGE>=3:
            for f in [-1,1]:
                add(f'sidelight-{s}-{f}',box(-5,12,5,144),(s*124.3,0,f*6),SIDE,'emissive_lantern')
        for z in [-4,4]:
            add(f'diffuser-{s}-{z}',box(-19,12,19,112),(s*100,0,z),mat='emissive_lantern')
        if STAGE>=2:
            for f in [-1,1]:
                for j in [0,1]:
                    p,ink=cloud(1.21 if not j else .96)
                    if j==0:p-=star(-9,10,5)
                    add(f'cloudbank-{s}-{f}-{j}',p,(s*(94-10*j),12,f*(14+j*2)),ink=ink)
                p,ink=cloud(.88)
                add(f'cirrus-{s}-{f}',p,(s*96,157,f*14),ink=ink)
                # Pierced shoulder stars sit behind the train and flank the central cam.
                for j,a in enumerate((42,56,70)):
                    t=radians(a)
                    x,y=s*126*cos(t),130+94*sin(t)
                    add(f'evenstar-{s}-{f}-{j}',star(0,0,11,.52)-star(0,0,5,.32),(x,y,14*f),tol=.04)
    if STAGE>=3:
        for j in range(12):
            t=radians(7.5+15*j)
            for f in [-1,1]:
                add(f'arc-light-{j}-{f}',disk(0,0,6.35 if j in (0,11) else (7 if j in (1,10) else 8.22),12),
                    (100*cos(t),130+64*sin(t),f*10),mat='emissive_lantern')
    for j in range(1,12):
        t=j*pi/12
        px,py=100*cos(t),130+64*sin(t)
        a=atan2(96*sin(t),129*cos(t))
        basis=np.array([[cos(a),0,-sin(a)],[sin(a),0,cos(a)],[0,-1,0]])
        for s in [-1,1]:
            p=box(-20,-5,20,5)-star(0,0,3.2)
            add(f'vault-tie-{j}-{s}',p,(px,py,s*6),basis,mat='walnut' if j%2 else 'birch')

def motion():
    # Rotation about an arbitrary fixed point, followed by optional moving bearing translation.
    def rot(a,o,delta=(0,0)):
        M=np.eye(4)
        M[:2,:2]=[[cos(a),-sin(a)],[sin(a),cos(a)]]
        M[:2,3]=np.array(o)+delta-M[:2,:2]@o
        return M
    peg=158 if STAGE>=3 else 134
    rocker=[];hare=[]
    for t in np.arange(72)*pi/36:
        a=atan2(8*sin(t),48+8*cos(t))
        M=rot(a,[0,146])
        delta=(M@np.array([0,peg,0,1]))[:2]-[0,peg]
        rocker.append(numbers(M,7))
        hare.append(numbers(rot(.203*sin(t),[0,peg],delta),7))
    for j,k in [(6,rocker),(7,hare)]:
        drivers[f'P{j}']=dict(type='keyframes',frames=k,requiresSlot=j)
    phase=[None]*4+[0]
    for i,j in [(4,2),(4,3),(2,0),(3,1)]:
        dx,dy=np.subtract(XY[j],XY[i]);a=atan2(dy,dx)
        phase[j]=(a+pi-((pi-teeth[i]*(a-phase[i]))/teeth[j]))%(2*pi/teeth[j])
    for i,((x,y),n) in enumerate(zip(XY,teeth)):
        k=i+1
        drivers[f'P{k}']=dict(type='rotate',origin=numbers([x,y,16],7),axis=[0,0,1],ratio=(32/n)*(-1 if i in (2,3) else 1),requiresSlot=k)
        p,ink=gear(n,phase[i],i==4)
        add(f'P{k}-orrery-{n}',p,(x,y,16),ink=ink,slot=k,tol=.018)
    for k,(x,y) in enumerate(XY+[(0,146)],1):
        for z in range(14,21 if k==6 else 17,2):
            add(f'journal-{k}-{z}',disk(0,0,2.54 if z>14 else 4.8,20),(x,y,z),mat='walnut',tol=.025)
        # A shouldered washer goes on with its wheel in the last 2mm of the insertion stroke.
        z=22 if k==6 else 18
        add(f'button-{k}',disk(0,0,3.8 if k==5 else 4.4,20),(x,y,z),mat='walnut',ink=[outside(star(0,0,3))],req=k)
    for z in [18,20]:
        add(f'crank-pin-{z}',disk(0,0,2.45,28),(0,202,z),driver='P5',req=5,tol=.016)
    # Forked lyre. The follower pin traverses a radial slot during a complete cam turn.
    bow=bez((-34,5),(-28,-7),(-10,-3),(0,0))+bez((0,0),(10,-3),(28,-7),(34,5))[1:]
    p=union_all([tube(bow,2.22),tube([(0,peg-146),(0,0)],3.7),tube([(0,0),(0,57)],4.7),disk(0,0,6)])
    p-=tube([(0,39.7),(0,56.3)],2.54)
    p-=disk(0,0,2.62)
    add('P6-lyre',p,(0,146,20),slot=6,ink=[bow[:12],bow[-12:]],tol=.045)
    for z in [22,24]:
        add(f'pendant-pin-{z}',disk(0,0,2.49),(0,peg,z),driver='P6',req=6,tol=.02)
    add('peg-finial',disk(0,0,3.8),(0,peg,26),driver='P6',req=7,ink=[outside(star(0,0,2.6))])
    p,ink=trace_hare()
    if STAGE>=3:ink=moon_ink(p)
    add('P7-hare',p,(0,peg-60,24),ink=ink if STAGE>=2 else [],slot=7,tol=.095)

def spec():
    parts.clear();chassis();motion()
    lights=[dict(pos=[x,y,z],color='#ffab39',intensity=1.9,distance=67)
            for x,y,z in [(-100,48,9),(100,48,9),(-100,87,9),(100,87,9),(0,166,7),(0,15,28)]]
    return dict(schema='kinetic-birch-blueprint/v1',id='theatre',title='Celestial Moon-Hare Pendulum Theatre',
              units='mm',stockMm=2.0,camera=dict(focus=[0,115,0],view=311,height=264,yaw=-.41,elev=.15,
              detail=dict(focus=[0,141,14],width=177,height=180,yaw=-.21,elev=.09)),
              theme=dict(bgTop='#0e152c',bgBottom='#070b1a',lanternLights=lights),
              kinematics=dict(period=1.0,drivers=drivers),parts=parts)
if __name__=='__main__':
    bp=spec()
    print('bytes before atlas',len(json.dumps(bp,separators=(',',':'))))
    for p in parts:
        poly=Polygon(p['loops'][0],p['loops'][1:])
        q=poly.buffer(-.75)
        if q.geom_type!='Polygon' or q.is_empty: print(p['name'],'narrow neck',q.geom_type)
    if STAGE>1:
        from publish import compile_art
        compile_art(bp,OUT,STAGE)
    (OUT/'model.json').write_text(json.dumps(bp,separators=(',',':')))
