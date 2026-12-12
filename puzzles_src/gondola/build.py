"""Serenata. Coordinates in mm. yz() takes (world z, world y)."""
from math import sin, cos, pi, sqrt, atan2, asin, tau
from pathlib import Path
import cv2
import numpy as np
from shapely import LineString, Polygon, box, unary_union as union, Point
from shapely.affinity import translate, scale
from cad_engine.primitives import circle, pose, rect, rings
from cad_engine.compiler import normalize, nest, clean
from cad_engine.notch import machine
from cad_engine.baker import bake
from cad_engine.falsifier import verify
from cad_engine.overlay import overlay
from PIL import Image
from . import finish
import json

def c(x,y,r,n=24):
    return circle(r,x,y,n)
def bar(a,b,w):
    return LineString([a,b]).buffer(w/2,quad_segs=5)
def stroke(pts,w):
    return LineString(pts).buffer(w/2,quad_segs=4)
def xy(z):
    return pose(z=z)
def yz(x):
    return np.array([[0,0,-1,x],[0,1,0,0],[1,0,0,0],[0,0,0,1]])
def deck(y):
    return np.array([[1,0,0,0],[0,0,-1,y],[0,1,0,0],[0,0,0,1]])
def rz(origin,t):
    x,y=origin
    return pose(x,y,0,t)@pose(-x,-y)
def apply(m,p):
    return (m@np.r_[p,0,1])[:2]
def link(a,b,u,v):
    return pose(*u,0,atan2(*(v-u)[::-1])-atan2(*(b-a)[::-1]))@pose(*-a)
def elbow(a,d):
    v=d-a
    r=np.linalg.norm(v)
    return a+v*.5+np.array([v[1],-v[0]])*sqrt(16**2-r*r/4)/r

P=np.array([-31,87])
A=np.array([-66,137])
B=np.array([-54,111])
E=3.4
X=(-74,-32,31,71)
Z=(22,-27,-20,27)
def h(i,t):
    return E*sin(t+i*pi/2)
def rowing(t):
    hull=rz(P,asin(h(2,t)/62))
    a,b=apply(hull,A),apply(hull,B)
    v=(b[1]-86-h(0,t))/33
    d=b+np.array([sqrt(1-v*v),v])*27
    return hull,a,b,elbow(a,d),d

class Boat:
    def __init__(self,rnd):
        self.rnd=rnd
        self.parts=[]
        self.drivers={'fixed':dict(type='fixed'),'shaft':dict(type='rotate',origin=[0,28,0],axis=[1,0,0],ratio=1,requiresSlot=[6,7,8])}
        self.mortises=[]
        self.hull,self.a,self.b,self.e,self.d=rowing(0)
        for k in ['wave0','wave1','wave2','wave3','pitch','oar','sleeve','forearm']:
            req={'pitch':[3],'oar':[1,3],'forearm':[5],'sleeve':[5]}.get(k,[int(k[-1])+1] if k.startswith('wave') else [])
            source={'pitch':'wave2','oar':['wave0','pitch'],'forearm':'oar','sleeve':['forearm','pitch']}.get(k,'shaft')
            self.drivers[k]=dict(type='keyframes',requiresSlot=req,frames=[],requiresDriver=source)
        for i in range(72):
            t=tau*i/72
            hull,a,b,e,d=rowing(t)
            ms=[pose(y=h(j,t)-h(j,0)) for j in range(4)]+[hull@np.linalg.inv(self.hull),
               link(self.b,self.d,b,d),link(self.a,self.e,a,e),link(self.e,self.d,e,d)]
            for (key,driver),m in zip(list(self.drivers.items())[2:],ms):
                driver['frames'].append(np.round(m,7).tolist())
    def add(self,name,p,m,drive='fixed',slot=None,axis=None,focus=None,etch=(),mat='birch'):
        assert p.geom_type=='Polygon' and p.is_valid and p.area>0, (name,p.geom_type)
        insert=None
        if slot:
            insert=dict(axis=axis,travel=260 if slot==6 else 52,dependsOn=[slot-1] if slot>=7 else [],targetFocus=focus,causesDriver=drive)
        lines=[]
        for path in etch:
            clipped=LineString(path).intersection(p.buffer(-.24))
            for g in getattr(clipped,'geoms',[clipped]):
                if g.length>.35:lines.append(g.coords)
        self.parts.append(dict(name=name,loops=rings(p,3),M=m,driver=drive,playerSlot=slot,insert=insert,
            material=mat,engrave=[np.round(s,2).tolist() for s in lines]))
    def cabinet(self):
        for i in range(4):
            self.add('plinth' if not i else f'step{i}',rect(220-4*i,70-2*i),deck(1+2*i))
        for s in (-1,1):
            if self.rnd>=2: finish.bridge(self,s,yz)
            p=box(-102,8,102,59)
            archs=(-62,0,62)
            for x in archs:
                arc=scale(c(x,27,26,48),1,.89,origin=(x,27))
                p-=arc|box(x-26,6,x+26,27)
            for x in (-91,-31,31,91):
                p-=c(x,48,2.8)|union([c(x+2.7*cos(i*pi/2),48+2.7*sin(i*pi/2),2.4,16) for i in range(4)])
            self.add(f'arcade{s}',p,xy(s*30))
            for j,x in enumerate((-93,-31,31,93)):
                self.add(f'pilaster{s}.{j}',box(x-3,8,x+3,27),xy(s*32))
                for k,y in enumerate([10,26]):
                    self.add(f'capital{s}.{j}.{k}',rect(11,3,x,y),xy(s*34))
            side=box(-29,8,29,59)-c(0,28,3.24,40)
            self.add(f'endwall{s}',side,yz(s*101))
            self.add(f'bearing{s}',c(0,28,8)-c(0,28,3.24,40),yz(s*103))
        for j,y in enumerate([60,62]):
            p=rect(206+4*j,64+2*j)
            for i,(x,z) in enumerate(zip(X,Z)):
                p-=rect(2.14,4.14,x,z)
                for u in [-90,90]:
                    p-=rect(5.14,2.14,u,z)
            for x,z in [(-74,16),(31,0)]:
                p-=rect(2.14,4.14,x,z)
            self.add(f'cornice{j}',p,deck(y))
    def machine(self):
        self.add('spindle',box(-106,-3,108,3),deck(28),'shaft',6,[-1,0,0],[100,28,0])
        for x in (-105,-99,99,105):
            self.add(f'collar{x}',c(0,28,5.6)-rect(6.08,2.08,0,28),yz(x),'shaft')
        self.add('crank',bar((0,28),(0,12),10)-rect(6.08,2.08,0,28)-rect(4.08,2.08,0,12),
                 yz(107),'shaft',7,[-1,0,0],[107,20,0])
        self.add('grip',box(106,-2,126,2)|bar((112,0),(123,0),6),deck(12),'shaft',8,[-1,0,0],[116,12,0])
        for i,(x,z) in enumerate(zip(X,Z)):
            t=1.5*pi+i*pi/2
            d='wave'+str(i)
            y=h(i,0)
            self.add('eccentric'+str(i),c(E*sin(t),28+y,12,72)-rect(6.08,2.08,0,28),yz(x),'shaft')
            for side in [-1,1]:
                self.add(f'key{i}.{side}',c(0,28,5)-rect(6.08,2.08,0,28),yz(x+side*2),'shaft')
            shoe=box(min(z-2,-6),40,max(6,z+2),45)|box(z-2,44,z+2,70)
            if i==0:
                shoe|=box(14,44,18,78)
                self.add('blade-lifter',box(-86,78,-61,83),pose(y=y,z=16),d)
            if i==2:
                shoe|=box(-2,44,2,84)
            self.add(f'tappet{i}',shoe,pose(y=y)@yz(x),d)
            wave=self.wave(i)
            self.add('swell'+str(i),wave,pose(y=y,z=z),d,i+1,[0,-1,0],[0,76,z])
    def wave(self,i):
        if self.rnd>=2: return finish.canal(i)
        return box(-99,70,99,75)|box(-92.5,52,-87.5,71)|box(87.5,52,92.5,71)
    def boat(self,name,p,m,**kw):
        self.add(name,p,self.hull@m,'pitch',**kw)
    def woodwork(self):
        for s in [-1,1]:
            self.add(f'trunnion{s}',(bar((-31,66),P,8)&box(-40,63,-22,94))-rect(2.06,2.06,*P),xy(s*2))
        self.add('pivot',rect(2,10,-31,0),deck(87))
        for s in [-1,1]:
            self.add(f'pin-cap{s}',c(-31,87,3)-rect(2.06,2.06,*P),xy(s*4))
        # Machined half-laps at the keel intersections in hull coordinates.
        def sheer(x):
            return 7*(x/89)**2+7*(x/89)**8
        def strake(l,r,b,t):
            xs=np.linspace(l,r,33)
            return Polygon([(x,b+sheer(x)) for x in xs]+[(x,t+sheer(x)) for x in xs[::-1]])
        keel=strake(-95,95,92,104)|bar((-31,94),P,4.5)|c(*P,3.6)|bar((31,94),(31,87),6)
        keel-=c(*P,1.5)
        for x in [-78,-45,-20,0,20,45,78 if self.rnd>=3 else 70]:
            y=round((101 if self.rnd>=2 else 98)+sheer(x),2)
            keel-=box(x-1.03,y,x+1.03,y+15)
            rib=box(-11,y-3,11,y+8)-box(-1.03,y-5,1.03,y+.03)
            self.boat(f'frame{x}',rib,yz(x))
            self.mortises.append(dict(station=x,split=y,clearance=.03))
        if self.rnd>=2:
            ferro=box(92,117,96,144)|Polygon([(92,142),(94,148),(99,152),(104,153),(104,146),(98,146),(95,140)])
            for y in range(119,143,4): ferro|=box(94,y,103,y+2)
            keel|=ferro|stroke([(-93,120),(-96,129),(-96,136),(-98,139),(-100,139)],4)
            finish.lamp(self,deck)
            for p in self.parts:
                if p['name'].startswith(('glass','cage','lantern')):
                    p['M']=self.hull@pose(y=-10)@np.linalg.inv(self.hull)@p['M']
            self.light=[self.light[0],self.light[1]-10,0]
            keel|=translate(self.arm,0,-10)
            keel-=box(-76.96,109,-60,116)
        self.boat('keel',keel,xy(0))
        if self.rnd>=3:
            for s in [-1,1]:
                # Level deck bears on the frame crown with a through slot
                # for the steeply rising stem. Curved edges taper in plan.
                half=[(76.9,13),(80,12.95),(83,12.6),(86,11.6),(89,9.9),(92,7.1),(95,3.6)]
                cap=Polygon(half+[(x,-z) for x,z in half[::-1]])-box(81,-1.04,98,1.04)
                marks=[[(78,sign*9),(82,sign*8.7),(87,sign*7),(93,sign*3)] for sign in [-1,1]]
                self.boat(f'canopy{s}',cap,deck(117.81)@pose(angle=pi if s==-1 else 0),etch=marks)
            for x,y in [(0,110),(-20,110.35),(20,110.35)]:
                self.boat(f'thwart{x}',rect(6,24,x,0),deck(y),
                          etch=[[(x-1.7,-10),(x-1.7,10)],[(x+1.7,-10),(x+1.7,10)]])
        for s in [-1,1]:
            if self.rnd>=2:
                for k,z in enumerate(range(2,12,2)):
                    l=93-2*k
                    p=strake(-l,l,91.8+k*.28,99+k*1.2)
                    for x in [-78,-45,-20,0,20,45,78 if self.rnd>=3 else 70]:
                        p-=box(x-1.03,round(98+sheer(x),2)-.03,x+1.03,130)
                    if s==1 and z==10: p-=box(-57.05,99.96,-50.95,122)
                    self.boat(f'bilge{s}.{k}',p,xy(s*z))
                xs=np.linspace(-82,82,26)
                etch=[[(x,sheer(x)+off) for x in xs] for off in [99,102.5]]
            else: etch=[]
            self.boat(f'rail{s}',strake(-83,83,96,106),xy(s*12),etch=etch)
        self.boat('rowlock',box(-57,100,-51,115)-c(*B,1.5),xy(10))
        self.boat('thole',rect(2,6,-54,12),deck(111))
        if self.rnd>=2: finish.figure(self,deck)
        else: self.boat('gondolier',bar((-68,102),A,10)|c(-64,148,6)|bar(A,(-64,145),6),xy(2))
        self.boat('shoulder',rect(2,12,-66,9),deck(137))
    def row(self):
        a,b,e,d=self.a,self.b,self.e,self.d
        v=(d-b)/27
        f=b-v*33
        self.add('oar',(bar(b-48*v,d,3.6)|bar(b-46*v,b-35*v,6)|c(*d,3.5)|c(*b,3.6))-c(*b,1.51),xy(14),'oar')
        self.add('roller',c(*f,3,72),xy(16),'oar')
        self.add('sleeve',bar(a,e,7)-c(*a,1.51),xy(14),'sleeve')
        self.add('forearm',bar(e,d,7)-c(*d,1.51)-c(*e,1.51),xy(16),'forearm',5,[0,0,-1],[*e,16])
        for p,key,l in [(e,'sleeve','elbow'),(d,'oar','wrist')]:
            self.add(l,rect(2,2,p[0],16),deck(p[1]),key)
        if self.rnd>=3:
            for key,pt in [("armpin",A),("fulcrum",B)]:
                self.boat(key,c(*pt,2.9),xy(16))
    def build(self):
        self.cabinet()
        self.machine()
        self.woodwork()
        self.row()
        if self.rnd>=3: finish.elevate(self,yz,deck)
        return dict(id='gondola',title='Serenata · Venetian Gondola',stockMm=2.0,
           camera=dict(focus=[6,91,0],view=266,height=200,yaw=.45,elev=.21,detail=dict(focus=[-60,146,9],width=84,height=96,yaw=.33,elev=.13)),
           kinematics=dict(drivers=self.drivers,outputs=['wave0','wave1','wave2','wave3','pitch','oar','forearm','sleeve']),
           theme=dict(bgTop='#16565b',bgBottom='#072531',lanternLights=[dict(pos=self.light,intensity=2.9,distance=43,color="#FF9B29")] if self.rnd>=2 else []),parts=self.parts)

def build(rnd=3):
    return Boat(rnd).build()

def run(rnd,fast=False):
    boat=Boat(rnd)
    bp=normalize(boat.build())
    qa=Path(f'qa/gondola/round{rnd}')
    laser=Path('output/laser_sheets/gondola.svg')
    target=Path('public/puzzles/gondola')
    if not fast:
        (qa/'machining.json').write_text(json.dumps(dict(intersections=boat.mortises,scan=machine(bp)),indent=2))
    nest(bp,laser)
    if not fast:
        bake(bp,target/'contact.png',.45)
        finish.scorch(bp,target/'contact.png')
        assert list(Image.open(target/'contact.png').size)==bp['atlas']['size']
        if rnd>=2: overlay(bp,finish.tracing,qa)
    data=json.dumps(clean(bp),ensure_ascii=False,separators=(',',':')).encode()
    if not fast:
        (target/'blueprint.json').write_bytes(data)
        (qa/'blueprint.json').write_bytes(data)
    report=verify(bp,qa,laser,len(data))
    print(len(bp['parts']),len(data))
    for k,v in report['gates'].items():
        print(k,v['pass'],v if k in ('F1','F2','F4') or (k=='F3' and not v['pass']) else '')
if __name__=='__main__':
    import sys
    run(int(sys.argv[1]),'--fast' in sys.argv)

