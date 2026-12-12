"""Y-up millimetres. Run from repository root with python -B -m puzzles_src.songbird_waffle.build 3."""
from pathlib import Path
import json,sys
from math import sin,cos,tau,pi,asin,radians
import numpy as np
import trimesh, manifold3d as mf, networkx as nx, cv2
from shapely import Polygon,Point,LineString,box,unary_union,orient_polygons,get_parts
from shapely.affinity import translate,scale,rotate
from cad_engine.primitives import pose,circle,rect,rounded_tab,rings
from cad_engine.notch import solid,pairs
from cad_engine.motion import Motion
from cad_engine.compiler import clean,normalize,nest
from cad_engine.baker import bake

key='songbird_waffle'
qa=Path('qa')/key
public=Path('public/puzzles')/key
laser=Path('output/laser_sheets')/(key+'.svg')
X,Y,Z=np.eye(3)
def frame(pt,u=X,v=Y):
    m=np.eye(4);m[:3,3]=pt;m[:3,:3]=np.array([u,v,np.cross(u,v)]).T
    return m
def side(x,y=0,z=0): return frame([x,y,z],-Z,Y)
def flat(y,z=0): return frame([0,y,z],X,-Z)
def wire(pts,r): return LineString(pts).buffer(r,quad_segs=4)
def disk(r,x=0,y=0,n=28): return circle(r,x,y,n)
def ellipse(x,y,a,b): return scale(disk(1,n=40),a,b,origin=(0,0)).buffer(0) if x==y==0 else translate(ellipse(0,0,a,b),x,y)
def join(*shapes): return unary_union(shapes).buffer(.14,quad_segs=2).buffer(-.14,quad_segs=2).simplify(.065)
def loops(p):
    return rings(p,3)
def geo(p): return Polygon(p['loops'][0],p['loops'][1:])
def world(p): return solid(p).transform(np.array(p['M'])[:3])
def grow(p):
    if p.geom_type=='MultiPolygon': p=max(p.geoms,key=lambda a:a.area)
    return p
def add(name,p,m,driver='fixed',mat='birch',slot=None,lines=()):
    p=grow(p).simplify(.035)
    assert p.is_valid and p.area>1,name
    d=dict(name=name,loops=loops(p),M=m,driver=driver,material=mat,engrave=[np.round(l,2).tolist() for l in lines])
    if slot:
        d.update(playerSlot=slot,insert=dict(axis=[-int(np.sign(m[0,3])),0,0],travel=68,
            dependsOn=[],causesDriver=driver,targetFocus=m[:3,3]))
    parts.append(d)
    return d

def slice_at(mesh,m):
    lines=trimesh.intersections.mesh_plane(mesh,m[:3,2],m[:3,3])
    cloud=(lines.reshape(-1,3)-m[:3,3])@m[:3,:2]
    from scipy.spatial import ConvexHull
    return Polygon(cloud[ConvexHull(cloud).vertices]).simplify(.16)
def normal(mesh,o,d):
    q,_,f=mesh.ray.intersects_location([o],[d])
    j=np.argmin(np.linalg.norm(q-o,axis=1))
    return q[j],mesh.face_normals[f[j]]
def lap(a,b):
    # Match the two ends of each independent crossing, even in a hollow rib.
    hit=world(a)^world(b)
    for island in hit.decompose():
        if island.volume()<.00008: continue
        low,high=np.array(island.bounding_box())[[1,4]]
        cut=(low+high)/2
        top=cut>134
        half=island.split_by_plane(Y,cut)
        for k,p in enumerate([a,b]):
            sign=(1 if top else -1)*(1 if k==0 else -1)
            shared=half[0 if sign>0 else 1]
            if shared.is_empty(): continue
            q=shared.transform(np.linalg.inv(p['M'])[:3]).project()
            hi=max((Polygon(v) for v in q.to_polygons()),key=lambda s:s.area)
            l,r=hi.bounds[0],hi.bounds[2]
            notch=box(l-.03,cut-.03 if sign>0 else low-6,r+.03,high+6 if sign>0 else cut+.03)
            p['loops']=loops(grow(geo(p)-notch).simplify(.015))
        cuts.append([a['name'],b['name'],round(float(cut),3)])

def skeleton():
    # The keel is a pair of longitudinal webs straddling the internal yoke.
    sagittals=[]
    for x in [-18,-6,6,18]:
        m=side(x)
        outer=slice_at(torso,m)
        p=outer-outer.buffer(-7)
        if abs(x)==18:
            p=join(p,wire([(-5,96),(-16,70),(-27,70)],2.65),wire([(-16,70),(-11,70)],2.5))
            p &= box(-90,68,90,240)
        else:
            p=join(p,slice_at(head,m))
        sagittals.append(add(f'keel{x}',p,m))
    # More cross sections at the high curvature nose and tail.
    for z in [-68,-54,-47,-33,-18,0,20,34,43,56,61]:
        m=pose(0,0,z)
        outside=slice_at(torso,m)
        p=(outside-outside.buffer(-6.6)) & box(-38,0,38,200)
        if z in [0,20]:
            for s in [-1,1]:
                p=join(p,rect(6,15,s*35,137))
        rib=add(f'rib{z}',p,m)
        for a in sagittals: lap(a,rib)
    if stage>1:
        # XY face-grain cores, individually cut to the skull loft.
        for z in ([13,18,26,32,38,41,46,50,52,54] if stage==3 else [8,15,22,29,36,40,48,51]):
            m=pose(0,0,z)
            q=slice_at(head,m)
            q=q & box(-40,172.1 if z<=38 else 167.2,40,215)
            for a in sagittals:
                x=a['M'][0,3]
                # Mortise the interior cheek discs around the central double keel.
                if abs(x)==6: q-=box(x-1.035,150,x+1.035,213)
            for j,t in enumerate(get_parts(q)):
                if t.area>8: add(f'crown{z}_{j}',t,m)
    for s in [-1,1]:
        add(f'bearing{s}',disk(16)-disk(4.07),side(39*s,137,10))
        add(f'journal{s}',disk(4)-rect(2.06,2.06),side(39*s,137,10),'rock','walnut')
        for i in [37,41]:
            add(f'thrust{s}_{i}',disk(7.4)-rect(2.06,2.06),side(i*s,137,10),'rock')
    add('shoulder',rect(98,2),pose(0,137,10),'rock','walnut')
    add('rocker',wire([(0,0),(16,0)],4)-rect(2.06,2.06)-rect(2.06,2.06,16,0),side(2.03,137,10),'rock')
    add('follower-pin',rect(6,2),pose(0,137,-6),'rock','walnut')
    add('follower-bush',disk(3.1)-rect(2.05,2.05),side(0,137,-6),'rock')
    add('pin-cap',disk(3.2)-rect(2.06,2.06),side(-2.03,137,-6),'rock')
    # Scotch yoke. Pin rises 4 mm and walks 0.508 mm along slot.
    rod=join(rect(4,94,0,90),rounded_tab(17,3,1,0,43.54),rounded_tab(12,10,2,0,137))
    rod-=rounded_tab(6.92,6.3,3.14,-.26,137)
    add('pushrod',rod,side(0,0,-6),'lift')
    for s in [-1,1]:
        base=rounded_tab(114,62,9,0,34) & box(-57,6,57,62)
        opening=rounded_tab(96,64,19,0,21)
        arch=(base-opening)|rect(98,7,0,28)
        arch=join(arch,disk(7,6,28))-disk(3.56,6,28)
        add(f'portal{s}',arch,side(28*s))
        add(f'cam-bush{s}',disk(3.5)-rect(2.05,2.05),side(28*s,28,-6),'turn','walnut')
        for i in [26,30]:
            add(f'cam-stop{s}_{i}',disk(5.5)-rect(2.05,2.05),side(i*s,28,-6),'turn')
        add(f'wall{s}',rect(54,56,0,34),pose(0,0,55*s))
    for i in range(3):
        add(f'plinth{i}',rounded_tab(90-5*i,145-5*i,28),flat(1+i*2),'fixed','walnut' if i==1 else 'birch')
    for y in [63,65,67]:
        add(f'perch{y}',rounded_tab(59,114,8)-rect(2.14,4.15,0,6),flat(y))
    add('crankshaft',rect(66,2),pose(0,28,-6),'turn','walnut')
    add('eccentric',disk(14,4,0,96)-rect(2.06,2.06),side(0,28,-6),'turn')
    for s in [-1,1]:
        add(f'cam-hub{s}',disk(5)-rect(2.06,2.06),side(s*2,28,-6),'turn','walnut')
    add('handle',wire([(0,0),(14,0)],4.4)-rect(2.06,2.06),side(32,28,-6),'turn')
    for x in [34,36,38,40,42]:
        add(f'grip{x}',disk(3.8),side(x,28,-20),'turn','walnut' if x==42 else 'birch')
def drive():
    lift=[];rock=[]
    for i in range(72):
        h=4*sin(i*tau/72)
        lift.append(pose(0,h,0))
        rock.append(pose(0,137,10,asin(h/16),X)@pose(0,-137,-10))
    return dict(fixed=dict(type='fixed'),turn=dict(type='rotate',axis=X,origin=[0,28,-6],ratio=1),
                lift=dict(type='keyframes',frames=lift,requiresDriver='turn'),
                rock=dict(type='keyframes',frames=rock,requiresDriver='lift'),
                port=dict(type='rotate',ratio=0,parent='rock'),starboard=dict(type='rotate',ratio=0,parent='rock'))
def wings():
    for s,d in [(-1,'port'),(1,'starboard')]:
        fan=[disk(16)];lines=[]
        for j,a in enumerate(np.linspace(-.89,.12,11)):
            l=36+4.3*j
            fan.append(wire([(5,-4),(l*cos(a),l*sin(a))],6.3))
            lines.append([(t*cos(a),t*sin(a)-2*(1-t/l)) for t in [15,l-1]])
        wing=join(*fan)-rect(2.09,2.09)
        add(d,wing,side(43*s,137,10),d,slot=1 if s<0 else 2,lines=lines)
        if stage>1:
            cap=join(disk(14),*[wire([(5,-2),(l*cos(a),l*sin(a))],4) for a,l in zip(np.linspace(-1,.12,6),[17,21,24,28,31,32])])-rect(2.09,2.09)
            add(d+'-cover',cap,side(45*s,137,10),d,lines=[list(disk(11).exterior.coords)]+[[(13*cos(a),13*sin(a)),(l*cos(a),l*sin(a))] for a,l in zip(np.linspace(-.9,.06,5),[18,21,25,28,29])])['requiresSlot']=1 if s<0 else 2

def build(round_no=3):
    global stage,parts,cuts,torso,head
    stage=round_no;parts=[];cuts=[]
    torso,head=[trimesh.Trimesh(v,f) for v,f in json.loads((qa/'sculpt.json').read_text()).values()]
    if stage==3: head.apply_translation([0,0,5])
    assert torso.is_volume and head.is_volume
    skeleton();wings()
    if stage>1: finish()
    bp=normalize(dict(id=key,root='plinth0',title='Dawn chorus',parts=parts,
       camera=dict(focus=[0,104,0],view=230,height=245,yaw=.75,elev=.17,
       detail=dict(focus=[38,137,10],width=86,height=86,yaw=1.15,elev=.13)),
       theme=dict(bgTop='#a5b19b',bgBottom='#637569',lanternLights=[]),
       kinematics=dict(period=1,drivers=drive())))
    return bp



def compile_round(stage):
    from cad_engine.falsifier import verify
    folder=qa/f'round{stage}'
    folder.mkdir(exist_ok=True)
    bp=build(stage)
    dest=public if stage==3 else folder
    sheet=laser if stage==3 else folder/'draft.svg'
    nest(bp,sheet)
    bake(bp,dest/'contact.png',.42 if stage<3 else .36)
    ink(bp,dest/'contact.png')
    bp=clean(bp)
    data=json.dumps(bp,separators=(',',':')).encode()
    (dest/'blueprint.json').write_bytes(data)
    (folder/'mortises.json').write_text(json.dumps(cuts))
    print(stage,len(parts),len(cuts),len(data),flush=True)
    report=verify(bp,folder,sheet,len(data))
    print(json.dumps(report['gates'],indent=1),flush=True)

def ink(bp,path):
    # Engraving is applied to both charts in the char channel.
    a=cv2.imread(str(path))
    for p in bp['parts']:
        if not p['engrave']:continue
        x,y,w,h,lo,step=p['uvChart']
        for dx in (x,x+w+2):
            tile=a[y:y+h,dx:dx+w,1].copy()
            for line in p['engrave']:
                cv2.polylines(tile,[np.rint((np.array(line)-lo)/step*16).astype('int32')],False,0,1,cv2.LINE_AA,4)
            a[y:y+h,dx:dx+w,1]=tile
    # Indexed PNG retains high spatial resolution and all three decoded
    # channels. Char, AO and the empty emissive mask share a single palette.
    from PIL import Image
    im=Image.fromarray(cv2.cvtColor(a,cv2.COLOR_BGR2RGB))
    im.quantize(colors=12,dither=Image.Dither.NONE).save(path,optimize=True)




def petal(w,h):
    # A rounded pendant with gently tapering shoulders.
    return Polygon([(w*.5*cos(a)*(1-.21*sin(a)),h*.5*sin(a)) for a in np.arange(20)*tau/20])
def support(name,p,m,lines=(),mat='birch',back=16):
    # Cast the ENTIRE footprint against already installed stock. The highest
    # clipped point, rather than the centroid, defines a safe tangent seat.
    inv=np.linalg.inv(m)
    shaft=mf.CrossSection(loops(p),mf.FillRule.EvenOdd).extrude(back+24).translate([0,0,-back]).transform(m[:3])
    a=np.array(shaft.bounding_box())
    top=-back;seat=None
    for part in parts:
        if part.get('driver')!='fixed' or part['name'].startswith('bill'):continue
        if part['name'] not in cache:
            shape=world(part)
            cache[part['name']]=(shape,np.array(shape.bounding_box()))
        shape,b=cache[part['name']]
        if np.any(a[:3]>b[3:]) or np.any(a[3:]<b[:3]):continue
        common=shape^shaft
        if common.is_empty():continue
        z=common.transform(inv[:3]).bounding_box()[5]
        if z>top: top=z;seat=part['name']
    if not seat: raise RuntimeError(name)
    m=m.copy()
    m[:3,3]+=m[:3,2]*(top+1.021)
    if abs(top)>6: print(name,'offset',round(top,2),seat)
    return add(name,p,m,lines=lines,mat=mat)
def skin(name,mesh,center,az,el,w,h,pattern=None):
    t=radians(az);b=radians(el)
    d=np.array([sin(t)*cos(b),sin(b),cos(t)*cos(b)])
    q,n=normal(mesh,np.array(center),d)
    u=np.cross(Y,n);u/=np.linalg.norm(u)
    v=np.cross(n,u)
    if stage==3 and mesh is torso:
        pitch=.19 if el<20 else -.20
        v=cos(pitch)*v-sin(pitch)*n
    profile=petal(w,h) if pattern is None else pattern
    lines=[[(0,-.36*h),(0,.25*h)],[(-.24*w,-.17*h),(0,.03*h),(.24*w,-.17*h)]]
    return support(name,profile,frame(q,u,v),lines)
def plumage():
    global cache
    cache={}
    if stage==3:
        from .plume import dress
        return dress(add,support,skin,petal,ellipse,disk,wire,join,frame,pose,flat,head,torso,parts)
    for row,(el,azs,w,h) in enumerate([
        (-20,[0,16,-16,32,-32],16,23),
        (-3,[8,-8,24,-24,40,-40],16,24),
        (14,[0,16,-16,32,-32],16,23),
        (30,[9,-9,27,-27,45,-45],16,23)]):
        for az in azs:
            skin(f'ruff{row}_{az}',torso,[0,132,7],az,el,w,h)
    center=[0,179,29]

    for az in [0,-33,33,-66,66,-99,99,-132,132,-165,165]:
        if abs(az)==33:
            profile=join(ellipse(0,1,8.4,10.1),*[wire([(0,0),(k*5,-8+abs(k)*2)],3.8) for k in [-1,0,1]])
        else:
            profile=petal(15.2,24)
        plate=skin(f'mantle{az}',head,center,az,4,15,23,profile)
        if abs(az)==33:
            m=plate['M']
            plate['engrave']=[np.round(list(disk(6.5).exterior.coords),2).tolist()]
            add(f'iris{az}',disk(5.05),m@pose(0,0,2),mat='walnut',lines=[list(disk(3.7).exterior.coords)])
            add(f'spark{az}',disk(1.12,n=16),m@pose(-1.32,1.55,4))
    for az in [0,-40,40,-80,80,-120,120,-160,160]:
        skin(f'brow{az}',head,center,az,45,14.3,19)
    support('cap',ellipse(0,0,12,11),flat(202,29))
    # Horizontal bill laminations close at the tip and meet the facial shield.
    for j,(width,length) in enumerate([(5,11),(7.3,16),(6.8,14),(4.8,10)]):
        shape=Polygon([(-width,0),(0,-length),(width,0)]).buffer(.92,quad_segs=3)
        m=flat(176+j*2,54)
        # Slide along the bill axis to seat its back edge against a cheek.
        seat=frame([0,176+j*2,54])
        foot=support('gauge',rect(2*width+1.84,1.999),seat)
        parts.pop()
        m[2,3]=foot['M'][2,3]-.08
        add(f'bill{j}',shape,m,mat='walnut' if j==1 else 'birch')
def tail():
    v=np.array([0,.855,-np.sqrt(1-.855**2)])
    m=frame([0,136,-67],X,v)
    spread=[];lines=[]
    for k in range(-2,3):
        t=radians(11*k)
        h=65-4*abs(k)
        end=(sin(t)*h,cos(t)*h)
        spread.append(wire([(k*2,0),end],6.7))
        lines.append([(2*k,4),end])
    shape=join(*spread)
    model=mf.CrossSection(loops(shape),mf.FillRule.EvenOdd).extrude(2).translate([0,0,-1]).transform(m[:3])
    lo,hi=-4,28
    for _ in range(16):
        mid=(lo+hi)/2
        shell=model.translate(v*mid)
        if any((shell^world(p)).volume()>1e-8 for p in parts if p['name'].startswith(('keel','rib'))): lo=mid
        else: hi=mid
    m[:3,3]+=v*(hi+.025)
    add('fan',shape,m,lines=lines)

def flowers():
    def bloom(r):
        return join(*[disk(.49*r,.58*r*sin(i*tau/5),.58*r*cos(i*tau/5),20) for i in range(5)])
    for s in [-1,1]:
        for i in [-1,1]:
            m=side(30.52*s,62,i*60)
            stick=wire([(i*11,0),(0,0),(-17*i,9)],1.5)
            stem=join(stick,wire([(0,0),(-19*i,-9)],1.6),wire([(-8*i,5),(-8*i,15)],1.2),
                rotate(ellipse(-16*i,-8,10,4),25*i),rotate(ellipse(-15*i,9,9,4),-35*i),ellipse(-8*i,15,3.7,5.5))
            add(f'spray{s}_{i}',stem,m,lines=[[(-5*i,-3),(-22*i,-11)],[(-7*i,4),(-20*i,12)]])
            add(f'blossom{s}_{i}',bloom(10),side(32.52*s,62,i*60),lines=[[(0,0),(6*cos(k*pi/5),6*sin(k*pi/5))] for k in range(10)])
            add(f'stamen{s}_{i}',disk(2.05),side(34.52*s,62,i*60),mat='walnut')
        m=pose(0,61,58*s)
        p=join(wire([(-26,0),(26,0)],2.8),*[rotate(ellipse(17*i,-6,12,5),-23*i) for i in [-1,1]],
            *[wire([(16*i,0),(25*i,10)],1.45) for i in [-1,1]],*[ellipse(25*i,10,3.9,5) for i in [-1,1]])
        leaflines=[[(-25,-10),(0,0),(25,-10)]]
        for k in [-1,1]:
            for t in [11,15,19]:
                leaflines.extend([[(k*t,-.4*t),(k*(t+3),-.4*t+2)],[(k*t,-.4*t),(k*(t+1),-.4*t-3.5)]])
        add(f'bough{s}',p,m,lines=leaflines)
        add(f'rose{s}',bloom(11),pose(0,61,60*s),lines=[[(0,0),(7*cos(k*pi/5),7*sin(k*pi/5))] for k in range(10)])
        add(f'heart{s}',disk(2.3),pose(0,61,62*s),mat='walnut')

def finish():
    plumage();tail();flowers()
    if stage==3:
        for s in [-1,1]:
            for i in [-1,1]:
                toe=join(wire([(-29,69),(-21,70),(-16,72),(-11,71)],1.85),wire([(-15,72),(-9,87)],2.6))&box(-40,68,0,90)
                add(f'toe{s}_{i}',toe,side(18*s+2*i))


            # A radiating shoulder fan is bonded to the moving key plate.
            shape=join(*[wire([(3,-2),(l*cos(a),l*sin(a))],3.55) for l,a in zip([15,19,22,24,26],np.linspace(-1.38,-.12,5))],disk(10))-rect(2.09,2.09)
            d='port' if s<0 else 'starboard'
            add(d+'-pinion',shape,side(47*s,137,10),d,lines=[list(disk(7.5).exterior.coords)])['requiresSlot']=1 if s<0 else 2
            # A small stem and three round toes cross the perch.
            for i in [-1,1]:
                add(f'claw{s}_{i}',disk(1.5),pose(18*s+2*i,69.55,31.88))
            # The underside of the flight feathers carries the leading-edge scallop.
            # Install it on the moving axial plane, outside the stationary cage.
            cover=next(p for p in parts if p['name']==d+'-cover')
            plume=join(*[wire([(-8,4),(-14-2*i,13-6*i)],4.5) for i in range(4)])
            cover['loops']=loops(join(Polygon(geo(cover).exterior),plume)-rect(2.09,2.09))
            cover['engrave'] += [[[-9,5],[-14,12]],[[-11,2],[-17,7]],[[-11,0],[-19,1]]]

if __name__=='__main__': compile_round(int(sys.argv[1]))










