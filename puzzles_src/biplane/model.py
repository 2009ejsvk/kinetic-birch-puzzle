"""Radial Seven • dimensional drawing in millimetres. Local +Z is the face normal."""
import json
import numpy as np
import manifold3d as m
from math import *
from pathlib import Path
from shapely import Polygon, Point, LineString, box, union_all
from shapely.affinity import rotate, translate, scale
from shapely.geometry.polygon import orient
from scipy.interpolate import PchipInterpolator
from scipy.spatial.transform import Rotation
ROOT=Path(__file__).resolve().parents[2]
QA=ROOT/'qa/biplane'
PUB=ROOT/'public/puzzles/biplane'
SVG=ROOT/'output/laser_sheets/biplane.svg'
I=np.eye(3)
UP=np.array([[1,0,0],[0,0,1],[0,-1,0]])
SIDE=np.array([[0,0,1],[0,1,0],[-1,0,0]])
def rz(t):return Rotation.from_rotvec([0,0,t]).as_matrix()
def ring(r,n=48,x=0,y=0):
    return Point(x,y).buffer(r,quad_segs=n//4)
def rect(w,h,x=0,y=0):return box(x-w/2,y-h/2,x+w/2,y+h/2)
def beam(a,b,w):return LineString([a,b]).buffer(w/2,quad_segs=3)
def oval(w,h,x=0,y=0,n=48):return translate(scale(ring(1,n),w/2,h/2),x,y)
def arc(r,n=32,start=0,end=tau,x=0,y=0):
    return [(x+r*cos(t),y+r*sin(t)) for t in np.linspace(start,end,n+1)]
def num(a,d=2):
    b=round(float(a),d)
    return int(b) if b==int(b) else b
def coords(x,d=2):return [[num(a,d),num(b,d)] for a,b in x]
def loops(p,d=2):
    assert p.geom_type=='Polygon' and p.is_valid, p.geom_type
    p=orient(p)
    return [coords(q.coords,d) for q in [p.exterior,*p.interiors]]
def solid(part,height=2,start=-1):
    cs=m.CrossSection([np.array(l[:-1],float) for l in part['loops']])
    return m.Manifold.extrude(cs,height).translate((0,0,start)).transform(np.array(part['M'])[:3])
def poly(p):return Polygon(p['loops'][0],p['loops'][1:])
def plate(name,p,pos,R=I,dr='fixed',slot=None,etch=(),tol=.035,dec=2):
    M=np.eye(4)
    M[:3,:3]=R
    M[:3,3]=pos
    M=[[num(i,10) for i in row] for row in M]
    ins=None
    if slot:
        ins=dict(axis=[0,-1,0] if slot==1 else [0,0,-1],travel=64 if slot==1 else 46,
            sheetPos=[[166,37],[34,99],[86,99],[217,99]][slot-1],sheetRot=round(-radians(27),8) if slot==4 and FINAL else 0,
            targetFocus=list(pos),dependsOn=list(range(1,slot)))
        if slot>1:ins['causesDriver']=dr
    a=dict(name=name,role='player' if slot else 'static',playerSlot=slot,driver=dr,
           M=M,loops=loops(p.simplify(tol),dec),engrave=[coords(x) for x in etch] if DETAIL else [],
           thickness=2,material='birch',uvChart=None,insert=ins)
    if FINAL and a['engrave'] and R[0,2]>.9 and pos[0]<0:
        # Runtime burns the local front face. Turn over port-side stock.
        a['M']=[[(-v if j in (0,2) else v) for j,v in enumerate(row)] for row in a['M']]
        a['loops']=[[[-x,y] for x,y in reversed(loop)] for loop in a['loops']]
        a['engrave']=[[[-x,y] for x,y in line] for line in a['engrave']]
    if FINAL and name in ('pinion-key-105','pinion-key-107','pinion-key-109'):
        a['requiresSlot']=3
    if FINAL and name.startswith('upper-') and not slot:
        a['requiresSlot']=1
    assert poly(a).is_valid,name
    parts.append(a)
    return a
H=134
D=27.5
PITCH=2.2
Z=46
def wing(high):
    label='upper' if high else 'lower'
    base=185 if high else 88
    L=160 if high else 153
    outer=rect(2*L-56,8).buffer(28,quad_segs=10)
    holes=[]
    for s in (-1,1):
        for x in (86,106):
            for z in (-17,17):holes.append(rect(4.1,2.1,s*x,z))
    if high:
        # Rim slides down around the rib crowns. The cross ties trap eight finger tabs.
        inn=outer.buffer(-6)
        for x in [-106,-86,-40,-8,8,40,86,106]:
            inn=inn-rect(9 if abs(x)>70 else 4,68,x)
        top=outer-inn-union_all(holes)
        plate('upper-locking-deck',top,(0,192,Z),UP,slot=1)
    else:
        for s in (-1,1):
            for z in (-12,12):holes.append(rect(2.08,5.08,s*44,z-8))
        bed=(outer.buffer(2,quad_segs=2) if FINAL else outer)-union_all(holes)
        # Lower ply has open bays, a solid centre saddle and local tab pads.
        for x in range(-136,137,16):
            if abs(x)<51 or 72<abs(x)<115:continue
            bed=bed-rect(11,44,x).buffer(1.2,quad_segs=2)
        plate('lower-saddle',bed,(0,87,Z),UP)
        if FINAL:
            rim=outer.buffer(1.8,quad_segs=2)-outer.buffer(-3.4)
            for z in (-15,15):rim=rim-rect(292.08,2.08,0,z)
            for x in range(-144,145,16):
                if abs(x)<32:continue
                end=min(30.5,3+sqrt(28**2-max(0,abs(x)-(L-28)+1)**2))
                rim=rim-rect(2.08,2*end+.1,x)
            plate('lower-welting',rim,(0,89,Z),UP)
    if high and FINAL:
        bottom=outer.buffer(-.6)-outer.buffer(-4.4)
        plate('upper-binding',bottom,(0,184,Z),UP)
    beams=[]
    for z in (-15,15):
        p=plate(f'{label}-spar{z:+}',rect(292,6),(0,base+3,Z+z))
        beams.append((p,solid(p)))
    for x in range(-144,145,16):
        if not high and abs(x)<32:continue
        # Camber is cut into the edge, never by bending a skin.
        end=min(30.5,3+sqrt(28**2-max(0,abs(x)-(L-28)+1)**2))
        u=np.linspace(-end,end,17)
        shape=Polygon([(-end,0),(end,0)]+[(v,2.1+8.5*sqrt(max(0,1-(v/end)**2))*(1-.24*v/end)) for v in u[::-1]])
        if high:shape=shape-(box(-40,6,-25.8,14)|box(25.8,6,40,14))
        if high and abs(x)==144:shape=shape-box(19,6,40,14)-box(-40,6,-19,14)
        rib=plate(f'{label}-rib{x:+}',shape,(x,base,Z),SIDE)
        stock=solid(rib)
        for spar,raw in beams:
            # Machine opposite open notches from the actual world-space overlap.
            clash=stock^raw
            assert clash.volume()>20
            top,bottom=clash.split_by_plane((0,1,0),base+3)
            for item,cut,down in [(rib,bottom,True),(spar,top,False)]:
                local=cut.transform(np.linalg.inv(item['M'])[:3])
                a,b,_,c,d,_=local.bounding_box()
                router=box(a-.035,b-1 if down else b,c+.035,d if down else d+1)
                item['loops']=loops((poly(item)-router).simplify(.001),3)
            laps.append([rib['name'],spar['name'],round(clash.volume(),4)])
def braces():
    for s in (-1,1):
        if FINAL:
            # A second transverse brace sits inboard of both outboard X frames.
            transverse=beam((-12,95),(12,184),3.2)|beam((12,95),(-12,184),3.2)
            rib=next(p for p in parts if p['name']==f'lower-rib{s*96:+}')
            transverse=(transverse&box(-16,94,16,185))-translate(poly(rib),0,88).buffer(.035)
            plate(f'transverse-{s}',transverse,(s*96,0,Z),SIDE)
        for z in (-17,17):
            x=s*96
            core=union_all([beam((-10,90),(10,189),5),beam((10,90),(-10,189),5),ring(5,24,0,139.5)])
            for i in (-10,10):
                core=core|ring(3.5,16,i,90)|ring(3.5,16,i,189)
            core=core & box(-20,88,20,191)
            for i in (-10,10):
                core=core|rect(4,2,i,87)|rect(4,2,i,192)
            plate(f'cross-{s}-{z}',core,(x,0,Z+z),etch=[arc(2.5,12,0,tau,0,139.5)])
            if DETAIL:
                plate(f'cross-boss-{s}-{z}',ring(4,24),(x,139.5,Z+z+2*copysign(1,z)),etch=[arc(1.6,12)])
def involute(z,theta):
    pitch=PITCH*z/2
    alpha=radians(20)
    rb=pitch*cos(alpha)
    root=pitch-PITCH*1.02
    tip=pitch+PITCH*.76
    def half(r):
        a=acos(min(1,rb/r))
        return pi/(2*z)+(tan(alpha)-alpha)-(tan(a)-a)-.035/pitch
    points=[]
    for k in range(z):
        mid=theta+tau*k/z
        def point(r,t):points.append((r*cos(mid+t),r*sin(mid+t)))
        point(root,-pi/z)
        rr=[root,*np.linspace(rb,tip,8)]
        for r in rr:point(r,-half(r))
        point(tip,0)
        for r in rr[::-1]:point(r,half(r))
    return Polygon(points)
def spoke(radius,hub,n,width,phase=0):
    webs=[beam((0,0),(radius*cos(a),radius*sin(a)),width) for a in phase+np.arange(n)*tau/n]
    return ring(radius,48)-union_all([*webs,ring(hub,32)])
def prop():
    xx=[0,6,11,15,23,36,48,59,67,71,73,74]
    up=[11,9.4,5.4,4.4,5.2,8.2,10,10.7,9.9,8.1,6.4,3.7]
    dn=[11,9.4,5.6,4.8,5.2,7.4,7.9,6.7,3.5,1.4,-.4,-3.7]
    u=np.r_[np.linspace(0,71,40),72,73,73.5,73.9,74] if FINAL else np.linspace(0,74,40)
    blade=Polygon(list(zip(u,PchipInterpolator(xx,up)(u)))+list(zip(u[::-1],-PchipInterpolator(xx,dn)(u[::-1]))))
    etch=[]
    for s in (-1,1):
        for x in (55,57,60):
            etch.append([(s*(x-3),-5*s),(s*(x+3),9.2*s)])
        etch.append([(s*x,s*y) for x,y in [(14,1),(21,.4),(33,1.7),(45,5),(53,6.5)]])
    design=blade|rotate(blade,180,origin=(0,0))
    if FINAL:
        design=rotate(design,27,origin=(0,0))
        etch=[list(rotate(LineString(path),27,origin=(0,0)).coords) for path in etch]
        etch.append(arc(8.25,36))
    plate('sirocco-propeller',design-rect(6,6),(0,H,107.08 if FINAL else 105.18),dr='prop',slot=4,etch=etch)
def motor():
    holes=union_all([ring(4.58,24,0,y) for y in (0,-D)])
    plate('firewall',ring(52,80)-holes,(0,H,83))
    if FINAL:
        plate('cowl-spacer',ring(52,48)-ring(46.3,48),(0,H,103))
        shoulder=plate('prop-thrust-collar',ring(7.8,24)-rect(6,6),(0,H,105),dr='pinion')
        shoulder['requiresSlot']=3
    for k,z in enumerate(range(85,105,2)):
        r=52 if k in (0,1,7,8,9) else 51.4
        p=ring(r,48)-ring(46.3,48)
        if k==9:
            for t in np.arange(14)*360/14:
                p=p-rotate(rect(10,1.9,0,49),t,origin=(0,0))
        plate('cowling-'+str(k),p,(0,H,105 if FINAL and k==9 else z))
    for dr,y,z,theta,slot in [('drive',H-D,15,pi/2,2),('pinion',H,10,-pi/2+pi/10,3)]:
        for i in range(83,103,2):
            plate(f'{dr}-journal-{i}',ring(4.5,24),(0,y,i),dr=dr)
        for i in range(103,105 if slot==2 else (111 if FINAL else 109),2):
            plate(f'{dr}-key-{i}',rect(6,6),(0,y,i),dr=dr)
        plate(f'{dr}-retainer',ring(10 if slot==2 else 7,32),(0,y,81),dr=dr,etch=[arc(5,20)])
        p=involute(z,theta)-rect(6,6)
        if slot==2:p=p-spoke(11.8,6.3,6,2.5,pi/2)
        plate(dr,p,(0,y,103),dr=dr,slot=slot,tol=.001,dec=4)
    for z in (85,91,93,95,101):
        crank=ring(14,32)-ring(4.58,24)
        if z in (85,101):crank=(crank|beam((0,-11),(0,-D),14))-holes
        plate(f'crankcase-{z}',crank,(0,H,z))
    if DETAIL:
        for i in range(7):
            t=i*tau/7
            # Fins are transverse laminae. A continuous neck spans the valleys.
            for j in range(15):
                h=14+j*2
                r=8.4 if j in (3,5,7,9,11) else 6.1 if j<13 else 7.6
                if i in (3,4) and j in (3,5,7):r=7.2
                cen=np.array([0,H,93])+rz(t)@[0,h+1,0]
                marks=[[(a,-3),(a,3)] for a in (-3,0,3)] if j==14 else []
                # The first plate meets the crankcase at the tangent.
                plate(f'pot{i}-{j}',rect(2*r-4,min(10,2*r-4)).buffer(2,quad_segs=1),cen,rz(t)@UP,etch=marks)
    prop()
def landing():
    cloud=union_all([oval(194,134,0,8),oval(114,88,0,-53),oval(100,98,-59,-30),oval(100,98,59,-30),
        oval(82,77,-74,28),oval(82,77,74,28),oval(86,76,-36,66),oval(86,76,36,66),oval(60,51,0,86)])
    for i in range(3):
        base=cloud.buffer(-i*3,quad_segs=4)
        if i==2:
            for s in (-1,1):base=base-rect(2.1,10.1,s*50,-36)
        plate(f'cloud-{i}',base.simplify(.25),(0,1+2*i,18),UP)
    if DETAIL:
        for s in (-1,1):
            # Relief along the front and back edges, with incised logarithmic curls.
            p=union_all([rect(137,5,0,2.5),*[ring(r,32,x,y) for x,y,r in
                [(-68,2,9),(-52,6,16),(-31,3,10),(-18,3,7),(0,3,12),(16,3,8),(30,3,10),(50,6,16),(68,2,9)]]])&box(-90,0,90,28)
            curls=[[(a*(51+(1+1.38*t)*cos(t)),9+(1+1.38*t)*sin(t)) for t in np.linspace(-.5,7.5,36)] for a in (-1,1)]
            curls.append(arc(8,16,.12,pi-.12,0,3))
            plate(f'vapour-{s}',p,(0,6,85 if s==1 else -34),etch=curls)
            low=union_all([rect(116,3,0,1.5),*[ring(r,24,x,0) for x,r in [(-58,6),(-43,9),(-23,12),(-7,6),(10,8),(24,7),(42,10),(55,5)]]])&box(-76,0,76,15)
            plate(f'mist-{s}',low,(0,6,87 if s==1 else -36))
            if FINAL:
                side=union_all([ring(r,24,x,0) for x,r in [(-42,9),(-27,12),(-12,8),(2,13),(18,7),(30,12),(43,7)]])&box(-54,0,54,14)
                plate(f'mist-bank-{s}',side,(s*80,6,25),SIDE,
                    etch=[arc(9,16,.18,pi-.18,2,0),arc(8,16,.18,pi-.18,-27,0)])
    plate('axle',rect(110,5),(0,36,54),UP)
    for s in (-1,1):
        if FINAL:
            v=union_all([beam((41,37),(12,84),5),beam((41,37),(29,84),4.6),ring(5,20,41,36)])
            v=(v&box(3,28,43,86))-rect(96,2,0,36)
            v=v&box(0,37,43,86)
            plate(f'axle-brace{s}',scale(v,xfact=s,origin=(0,0)),(0,0,54))
        for j in range(-1,2):
            w=ring(30 if j==0 else 29.8,44)
            if j==0:
                w=(w|rect(10,4,0,-30))-spoke(24,8,10,3.5)-rect(5,2)
            else:w=w-ring(24.8 if abs(j)==1 else 25.7,36)
            plate(f'wheel-{s}-{j}',w,(s*(50+j*2),36,54),SIDE,etch=[arc(27.5,40)] if abs(j)==1 else [])
        for j in (46,48,52,54,56):
            plate(f'hub-{s}-{j}',ring(7 if j<56 else 5,24)-rect(5,2) if j<56 else ring(5,24),
                (s*j,36,54),SIDE,etch=[arc(2.4,16)] if j==56 else [])
        legs=union_all([beam((0,0),(a,49),6) for a in (-12,12)]+[ring(7,24)])-rect(5,2)
        legs=legs&box(-20,-9,20,50)
        for a in (-12,12):legs=legs|rect(5,2,a,51)
        plate(f'fork-{s}',legs,(s*44,36,54),SIDE)
def fuselage():
    # Side longerons converge in plan on the tail post. The cabane is a short horizontal bay.
    if FINAL:
        # Sloping dorsal openwork terminates against the tailplane's leading edge.
        a=atan(.18/cos(atan2(26,248)))
        spine=Polygon([(-18,0),(18,0),(10,78),(-10,78)])
        v=LineString([(-15,0),(12,25),(-10,50),(9,80)]).buffer(1.9)
        spine=spine-(spine.buffer(-3.6,join_style=2)-v)
        plate('dorsal-diagonals',spine,(0,159.58,-36),Rotation.from_rotvec([-a,0,0]).as_matrix()@UP)
    angle=atan2(26,248)
    span=248/cos(angle)
    stations=np.linspace(0,span,13)
    def hi(t):return 159-max(t-116,0)*.18
    def lo(t):return 99+max(t-64,0)*.113
    for s in (-1,1):
        R=Rotation.from_rotvec([0,s*angle,0]).as_matrix()@SIDE
        path=[(x,hi(x)-2.6 if i%2 else lo(x)+2.6) for i,x in enumerate(stations)]
        p=Polygon([(0,99),(64,99),(span,lo(span)),(span,hi(span)),(116,159),(0,159)])
        p=p-box(214,140,260,170)
        if DETAIL:
            web=LineString(path).buffer(2.25,join_style=2)
            p=p-(p.buffer(-5,join_style=2)-web)
        # Cut ends flush on rear face of firewall by clipping plate projection.
        p=p&box(.11,0,span,200)
        plate(f'warren-{s}',p,(s*29,0,82),R,etch=[arc(1.1,8,0,tau,x,y) for x,y in path[1:-1]])
    for z in (71,24,-26,-70,-108,-142):
        u=(82-z)/cos(angle)
        w=29-(82-z)*tan(angle)-1.13
        h=hi(u)-lo(u)-.5
        frame=rect(2*w,h)
        if w>7:frame=frame-rect(2*w-7,h-9).buffer(.5)
        plate(f'former-{z}',frame,(0,(lo(u)+hi(u))/2,z))
    for z in (71,24):
        plate(f'saddle-{z}',rect(42,11.25),(0,93.625,z))
    coaming=Polygon([(-30, -40),(30,-40),(19,33),(-19,33)])-oval(32,46,0,4)
    if FINAL:
        coaming=Polygon([(-24,-35),(24,-35),(18,34),(-18,34)])-oval(32,46,0,4)
    plate('cockpit',coaming,(0,160,2),UP)
    plate('coaming',oval(37,52)-oval(32,46),(0,162,-2),UP)
    if DETAIL:
        arch=(oval(34,38)-oval(29,33))&box(-21,0,21,30)
        plate('windscreen',arch,(0,163,11))
        plate('seat',rect(26,21),(0,129,-10),UP)
        back=rect(27,21,0,10.5)|oval(27,22,0,21)
        if FINAL:back=scale(back,xfact=.72,yfact=1.23,origin=(0,0))
        plate('seatback',back,(0,130,-19),etch=[[(x,3),(x,28-abs(x)*.25)] for x in range(-8,9,4)])
        for s in (-1,1):
            plate(f'seat-rail-{s}',rect(22,23.88),(s*10,116.06,-14),SIDE)
    # Horizontal stabilizer and three parallel fin laminates
    for i in range(2):
        fin=rect(102,2).buffer(21-i,quad_segs=9)
        marks=[[(x,-19),(x,19)] for x in range(-48,49,12)]
        marks.append([(-68,10),(68,10)])
        plate(f'elevator-{i}',fin,(0,141+2*i,-154),UP,etch=marks if i else [])
    rudder=Polygon([(0,0),(3,9),(8,20),(14,31),(22,39),(31,44),(40,45),(48,43),(54,38),(58,31),(60,21),(60,9),(58,0)])
    if FINAL:rudder=scale(rudder.buffer(-3).buffer(3,quad_segs=3),yfact=.87,origin=(0,0))
    for x in (-2,0,2):
        plate(f'rudder-{x}',rudder,(x,144,-119),SIDE,etch=[[(13,20),(57,20)],[(20,30),(51,30)],[(7,10),(58,10)],[(36,1),(36,37 if FINAL else 44)]])
    plate('skid-post',rect(6,19,0,0),(0,130.5,-146))
    plate('tail-skid',beam((0,0),(14,-14),4)|beam((14,-14),(21,-14),4),(0,119,-146),SIDE)
def build(stage):
    global parts,laps,DETAIL,FINAL
    parts=[];laps=[];DETAIL=stage>=2;FINAL=stage>=3
    landing()
    wing(False);wing(True);braces()
    motor()
    fuselage()
    drivers={'fixed':dict(type='fixed')}
    for name,r,y in [('drive',2,H-D),('pinion',-3,H),('prop',-3,H)]:
        drivers[name]=dict(type='rotate',origin=[0,y,103],axis=[0,0,1],ratio=r)
    config=dict(schema='kinetic-birch-blueprint/v1',id='biplane',title='1920s Radial Biplane',stockMm=2,units='mm',
        camera=dict(focus=[0,99,3],view=367,height=272,yaw=-.67,elev=.23,
                    detail=dict(focus=[0,134,90],width=175,height=190,yaw=-.38,elev=.16)),
        theme=dict(bgTop='#b05532',bgBottom='#642415',lanternLights=[]),
        atlas=dict(image='contact.png',size=[4096,2048],pitch=.5),
        sheet=dict(width=332,height=124,svg='laser_sheets/biplane.svg'),
        kinematics=dict(period=1,drivers=drivers),parts=parts)
    return config,laps
