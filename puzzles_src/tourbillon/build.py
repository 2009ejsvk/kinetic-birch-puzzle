"""Open heart watch. Coordinates in the moving dial frame unless specified."""
from math import pi,tau,atan2,cos,sin,hypot
import numpy as np
from shapely import LineString, Polygon, box, unary_union as union, set_precision
from shapely.affinity import translate, rotate, scale
from cad_engine.primitives import pose, circle, gear, spokes, rect, rings, rounded_tab

P = np.array([[1.,0,0,0],[0,.96,.28,154],[0,-.28,.96,-7],[0,0,0,1]])
C=np.array([0.,0.])
B=np.array([0.,-56.])
T=np.array([48.,0.])
E=T+40*np.array([-.2,.96**.5])
A=np.array([9.,32.])
W=np.array([0.,59.])
J=np.array([-29.4,0.])
normal=P[:3,2]
def world(c,z=0):
    return (P @ [*c,z,1])[:3]
def disk(r,c=C,n=36):
    return circle(r,*c,n)
def rim(r,w,c=C,n=96):
    return disk(r,c,n)-disk(r-w,c,n)
def tube(points,r):
    return LineString(points).buffer(r,quad_segs=5)
def curve(a,b,c,d):
    return np.array([np.array([u**3,3*u*u*t,3*t*t*u,t**3])@[a,b,c,d] for t in np.linspace(0,1,22) for u in [1-t]])
def scroll(c,r,a,rad=1.8):
    t=np.linspace(0,pi*1.55,26)
    return tube(c+((1-t/5.7)*r)[:,None]*np.array([np.cos(a+t),np.sin(a+t)]).T,rad)
def mirror(p):
    return p | scale(p,xfact=-1,origin=(0,0))
def conjugate(c1,c2,z1,z2,phase):
    a=atan2(*(c2-c1)[::-1])
    return a+pi-(pi-z1*(a-phase))/z2

def build(round=3):
    parts=[]
    drivers={'fixed':{'type':'fixed'}}
    def add(name,p,m,driver='fixed',slot=None,deps=(),glow=False,tol=.065,**kw):
        p=set_precision(p.simplify(tol),.01)
        if p.geom_type!='Polygon':
            raise ValueError(name,[(g.area,g.bounds) for g in p.geoms])
        item=dict(name=name,loops=rings(p,2),M=m,driver=driver,playerSlot=slot,
                  material='emissive_lantern' if glow else 'birch',**kw)
        if slot:
            item['insert']=dict(axis=-normal,travel=26,dependsOn=list(deps),causesDriver=driver)
        parts.append(item)
    def dial(name,p,c,z,*args,**kw):
        add(name,p,P@pose(*c,z),*args,**kw)
    def rotary(k,c,ratio,slots):
        drivers[k]=dict(type='rotate',origin=world(c),axis=normal,ratio=ratio,requiresSlot=slots)
    for args in [('barrel',B,.5,[1]),('center',C,-2/3,[1]),('third',T,2/3,[1,2]),
                 ('escape',E,-1,[1,2,3]),('counter',J,2/9,[1]),('hourGear',C,-1/18,[1,8]),
                 ('hour',C,-1/18,[1,8]),('minute',C,-2/3,[1,9])]:
        rotary(*args)
    drivers['counter']['requiresDriver']='center'
    drivers['hourGear']['requiresDriver']='counter'
    drivers['hour']['requiresDriver']='hourGear'
    drivers['minute']['requiresDriver']='center'
    # Cranked slotted fork. Its second arm transfers the beat to a short balance crank.
    d=np.linalg.norm(E-A)
    l=np.linalg.norm(W-A)
    e,r=5.4,9.
    amp=e/d*(l-r)/r
    frames=[]
    for f in np.arange(32)/32:
        a=atan2(-e*sin(tau*f),d+e*cos(tau*f))
        m=P@pose(*A,0,a)@pose(*-A)@np.linalg.inv(P)
        frames.append(np.round(m,8))
    drivers['anchor']=dict(type='keyframes',frames=frames,requiresSlot=[1,2,3,5,6])
    drivers['balance']=dict(type='oscillate',origin=world(W),axis=normal,ratio=1,
                            amplitude=amp,requiresSlot=[1,2,3,4,5,6,7])
    # Horizontal stock has +Y face normal.
    def horizontal(y):
        return pose(0,y,0,-pi/2,[1,0,0])
    foot=Polygon([(0,-81),(82,-62),(130,-62),(148,-30),(148,30),(130,62),(82,62),(0,81),
                  (-82,62),(-130,62),(-148,30),(-148,-30),(-130,-62),(-82,-62)])
    for i,inset in enumerate((0,2,5)):
        p=foot.buffer(-inset,join_style='mitre').buffer(-3).buffer(3)
        if i:
            for s in [-1,1]:
                for z in [-30,30]:
                    p-=rect(2.08,14.08,s*115,z)
        add(['plinth','plinth-reveal','plinth-deck'][i],p,horizontal(1+2*i))
    # Pierced side brackets and a transverse lap stretcher.
    side=union([tube(curve([48,9],[15,39],[12,102],[7,153]),3.3),
                tube(curve([-48,9],[-8,56],[-2,80],[7,153]),3.3),
                tube([(-48,9),(48,9)],3),disk(10,[7,154]),
                tube(curve([44,9],[10,11],[7,32],[1,84]),3.1),
                tube(curve([-38,9],[-13,8],[1,32],[1,84]),3.1),
                rect(15,17,34,19),
                *(rect(14,6,z,5) for z in [-30,30])])
    for s in [-1,1]:
        m=pose(s*115,0,0,pi/2,[0,1,0])
        add('easel-'+str(s),side,m)
        for t in (1,3):
            add(f'trunnion-{s}-{t}',disk(9 if t==1 else 4),m@pose(7,154,s*(t+1)),glow=t==3)
    add('stretcher',rounded_tab(246,12,3),pose(0,20,-34))
    # Pierced rear plate, winding bow and laminated bezel.
    shell=rim(114,22,n=144)|mirror(rect(10,15,109,0))
    structure=union([shell,tube([(0,-98),(0,96)],3.6),
        tube([J,C,T,E,A,W],3.6),tube([C,A],3.1),
        mirror(tube(curve([0,-55],[43,-56],[77,-52],[98,0]),3.8)),
        mirror(tube(curve([0,58],[35,59],[68,61],[92,3]),3.6)),
        tube([T,(96,0)],3.1),tube([J,(-96,0)],3.1),
        *(disk(7.2,c) for c in [B,C,T,E,A,W,J])])
    bow=rim(31,5,[0,131])|rounded_tab(16,24,3,0,119)|rounded_tab(30,17,7,0,135)
    dial('skeleton',structure|bow,C,0)
    dial('back-bezel',rim(112,17,n=128),C,-2)
    dial('spacer',shell,C,2)
    dial('chapter',rim(113,21,n=144),C,4,chartPitch=.25)
    for z in [-2,2]:
        dial('crown-'+str(z),rounded_tab(26,13,6),[0,135],z)
    # Rear thrust collars and full depth journals. All pins are 2 mm laminations.
    for name,c in [('barrel',B),('third',T),('escape',E),('balance',W),('anchor',A),('counter',J)]:
        for h in range(2,{'anchor':5,'counter':7}.get(name,3),2):
            dial(name+'-post-'+str(h),disk(2.38,n=32),c,h)
    bore=disk(2.47,n=32)
    def wheel(name,c,z,n,m,phase,driver,slot=None,deps=(),web=5,hub=6,hole=bore):
        p=gear(n,m,bore=hole,phase=phase,web=web,rim=2.65,hub=hub,width=3.4,
               pressure=20,backlash=.09,samples=5)
        dial(name,p,c,z,driver,slot,deps,tol=.019)
    a0=pi/2
    a1=conjugate(B,C,32,24,a0)
    a2=conjugate(C,T,24,24,a1)
    a3=conjugate(T,E,24,16,a2)
    wheel('spring-barrel',B,2,32,2,a0,'barrel',1,web=7)
    wheel('center-wheel',C,2,24,2,a1,'center',web=6,hole=bore)
    dial('center-bearing',disk(2.38,n=32),C,2)
    wheel('third-wheel',T,2,24,2,a2,'third',2,[1])
    wheel('escape-wheel',E,2,16,2,a3,'escape',3,[2],web=4,hub=8)
    # Motion works, common centre distance 29.4, exact 3 x 4 reduction.
    wheel('cannon-pinion',C,4,12,1.225,0,'center',web=0,hole=0)
    wheel('counter-wheel',J,4,36,1.225,conjugate(C,J,12,36,0),'counter',web=6)
    wheel('counter-pinion',J,6,14,.84,0,'counter',web=0)
    wheel('hour-wheel',C,6,56,.84,conjugate(J,C,14,56,0),'hourGear',web=6)
    parts[-1]['requiresSlot']=8
    for z in (6,8):
        dial('minute-staff-'+str(z),disk(2.38,n=32),C,z,'center')

    balance=(rim(23.6,3.3)|spokes(22,10.5,6,2.9))-bore
    dial('balance-wheel',balance,W,2,'balance',4,[3])
    u,v=(E-A)/d,(W-A)/l
    seg=[E-e*u,E+e*u]
    out=W-r*v
    fork=union([disk(5.6,A),tube([A,E],2.45),tube(seg,4.65),
                tube([A,out],2.6),tube([out,out+.92*v],4.32)])
    fork-=tube(seg,2.1)|tube([out,out+.92*v],2.58)|translate(bore,*A)
    dial('anchor-fork',translate(fork,*-A),A,4,'anchor',5,[3,4],tol=.018)
    dial('impulse-jewel',disk(2),E+e*u,4,'escape',6,[5],True,tol=.012)
    dial('roller-jewel',disk(2),out,4,'balance',7,[6],True,tol=.012)
    def hand(name,length,a,z,slot):
        eye=length*.72
        p=union([disk(7),tube([(0,-13),(0,eye-4)],2.2),rim(6,2.4,[0,eye]),
                 disk(3.5,[0,-14]),Polygon([(-3.6,eye+4),(0,length),(3.6,eye+4)])])
        if name=='hour':
            p-=bore
        dial(name+'-hand',rotate(p,a,origin=(0,0)),C,z,name,slot,[slot-1])
    hand('hour',72,55,8,8)
    hand('minute',96,-60,10,9)
    # Slot-owned face plates keep the wheels on laminated posts. Two crank jewels
    # travel inside the slotted yoke. A button retains the yoke at its pivot.
    for name,c,h,slot in [('barrel',B,4,1),('third',T,4,2),('balance',W,4,4),
                          ('anchor',A,6,5)]:
        dial(name+'-retainer',disk(2.9 if name=='balance' else 3.65),c,h,requiresSlot=slot)
        if h==4: dial(name+'-cabochon',disk(1.8),c,h+2,glow=True,requiresSlot=slot)
    dial('minute-boss',disk(3.4),C,12,'minute',glow=True,requiresSlot=9)
    if round>=2:
        from .ornament import enrich
        enrich(parts,round)
    return dict(id='tourbillon',title='Open-Heart Tourbillon',stockMm=2.,parts=parts,
                camera=dict(focus=[0,155,0],view=346,height=355,yaw=-.32,elev=.24,
                detail=dict(focus=world([19,40],4),width=99,height=99,yaw=.22,elev=.3)),
                theme=dict(bgTop='#462824',bgBottom='#21110e',lanternLights=[
                    dict(pos=world(out,8),intensity=.63,distance=32,color='#ffac46')]),
                kinematics=dict(period=1,drivers=drivers,outputs=['hour','minute','balance']))





