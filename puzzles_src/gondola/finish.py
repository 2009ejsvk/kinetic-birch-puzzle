"""Facade tracery, sheer planking, canal and reference registration."""
from pathlib import Path
import cv2
from PIL import Image
import numpy as np
from shapely import box, Polygon, LineString, unary_union as union
from shapely.affinity import translate, scale
from math import pi,cos,sin
from cad_engine.primitives import rect,circle,pose
def c(x,y,r,n=24):
    return circle(r,x,y,n)
def stroke(a,w):
    return LineString(a).buffer(w/2,quad_segs=4)
def xy(z):
    return pose(z=z)
def band(x,y,a,b):
    return [(x+a*cos(t),y+b*sin(t)) for t in np.linspace(0,pi,25)]

def bridge(b,s,yz):
    for x in (-62,0,62):
        # Archivolts, joints follow the thrust radius.
        outer=band(x,27,31,27)
        inner=band(x,27,26.1,23.25)
        arch=Polygon(outer+inner[::-1])
        lines=[[(x+a*cos(t),27+d*sin(t)) for a,d in [(26.1,23.25),(31,27)]]
               for t in np.linspace(0,pi,14)[1:-1]]
        b.add(f'arch{s}.{x}',arch,xy(s*32),etch=lines)
    for x in [-93,-31,31,93]:
        b.add(f'foot{s}.{x}',rect(10,3,x,9.5),xy(s*32+2*s+2*s))
        b.add(f'order{s}.{x}',rect(8,2,x,23.5),xy(s*34))
    border=box(-27,10,27,57)-box(-24,13,24,54)
    b.add(f'border{s}',border,yz(s*103))
    for z in [-17,17]:
        a=box(z-5,16,z+5,42)|c(z,42,5)
        a-=box(z-2,19,z+2,42)|c(z,42,2)
        b.add(f'lancet{s}.{z}',a,yz(s*103))
    b.add(f'oculus{s}',c(0,46,6)-c(0,46,3.4),yz(s*103))
    for x in [-95,95]:
        b.add(f'stylobate{s}.{x}',rect(10,4,x,10),xy(28*s))

def canal(i):
    # Each crest is a widening Bezier climb that breaks in a curled lip.
    wave=box(-99,70,99,73.6)
    height=[15,10,16,10][i]
    for x in range(-108+4*i,102,32):
        if x< -84 or x>89:continue
        p=np.array([[x-20,72],[x-4,72],[x-3,72+height],[x+5,72+height]])
        arc=[(1-t)**3*p[0]+3*(1-t)**2*t*p[1]+3*t*t*(1-t)*p[2]+t**3*p[3] for t in np.linspace(0,1,10)]
        lip=[(x+5+r*cos(t),72+height-3.6+r*sin(t)) for t,r in zip(np.linspace(pi/2,-pi*.88,15),np.linspace(3.6,1.55,15))]
        wave|=stroke(arc+lip,3.35)
    wave=wave&box(-99,65,99,100)
    wave=wave|box(-92.5,52,-87.5,71)|box(87.5,52,92.5,71)
    return wave.simplify(.14)

def figure(b,deck):
    # One slotted standing profile. Multi-ply shoulders and cheek give the
    # figure thickness when looking down the length of the hull.
    leg=stroke([(-70,124),(-66,116),(-63,104),(-59,104)],5.4)
    leg|=stroke([(-69,124),(-72,117),(-74,110)],5.6)
    body=stroke([(-69,123),(-66,137)],11)|stroke([(-66,137),(-63,147)],6)
    head=c(-63,147,6)|box(-65,141,-58,149)|Polygon([(-58,149),(-55.7,145.4),(-59,145.4)])
    etch=[[(-76,y),(-58,y-4)] for y in range(124,144,3)]
    for z in [-2,0,2]:
        b.boat('mariner'+str(z),(leg|body|head)&box(-80,109,-54,152),xy(z),etch=etch+[[(-60,148),(-59,148)]])
    for z in (-4,4,6,8,10,12):
        sleeve=stroke([(-68,128),(-66,137)],9) if abs(z)<7 else c(-66,137,4.8)
        if z>0:
            sleeve-=rect(2.1,2.1,-66,137)
        b.boat(f'tunic{z}',sleeve,xy(z),etch=etch)
    for z in (-4,4):
        b.boat(f'cheek{z}',c(-63,147,5),xy(z),etch=[[(-61,148),(-59.5,148)]])
    for j,r in enumerate([10,6.6,6.6,6.2]):
        b.boat(f'boater{j}',c(-63,0,r,32),deck(153+2*j))
    ribbons=stroke([(-68,154),(-75,153),(-79,150),(-86,149)],2.25)
    ribbons|=stroke([(-69,154),(-74,153),(-81,154),(-87,153)],2.2)
    b.boat('ribbons',translate(ribbons,0,-2.6)&box(-92,140,-69.2,152),xy(0))
    # Cantilever the ribbons from the underside of the brim.
def lamp(b,deck):
    # Warm vertical panes, horizontal sill and cornice.
    for z in [-2,0,2]:
        b.boat(f'glass{z}',box(73,131,81,142),xy(z),mat='emissive_lantern')
    for z in [-4,4]:
        b.boat(f'cage{z}',box(72,131,82,142)-box(74,132.8,80,140.2),xy(z))
    for j,(y,r) in enumerate([(130,7),(143,7),(145,5),(147,2.8)]):
        b.boat(f'lantern{j}',c(77,0,r,20),deck(y))
    arm=stroke([(77,148),(77,151),(80,154),(84,155),(89,153),(93,146)],2.6)
    b.arm=arm-box(72,141,82,148)
    b.light=(*b.hull[:2,:2]@[77,136]+b.hull[:2,3],0)
def tracing(qa):
    img=cv2.imread('docs/stage6_gondola/gpt/03_ortho_4view.png')
    views={}
    for key,(l,t,r,d),basis in [('front',(0,0,785,628),[[1,0,0],[0,1,0]]),('side',(795,0,1254,628),[[0,0,-1],[0,1,0]])]:
        ref=img[t:d,l:r].copy()
        hsv=cv2.cvtColor(ref,cv2.COLOR_BGR2HSV)
        mask=cv2.inRange(hsv,(0,24,60),(42,255,255))
        cs,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
        main=max(cs,key=cv2.contourArea)
        x,y,w,h=cv2.boundingRect(main)
        yy=y+h
        foot=np.where(mask[yy-4])[0]
        origin=[float((foot[0]+foot[-1])/2),yy]
        pitch=(220 if key=='front' else 70)/float(foot[-1]-foot[0]+1)
        f=qa/(key+'_reference.png')
        cv2.imwrite(str(f),ref)
        np.savetxt(qa/(key+'_contour_mm.csv'),(main[:,0,:]-origin)*[pitch,-pitch],fmt='%.3f',delimiter=',')
        views[key]=dict(path=str(f),origin=origin,basis=basis,mm_per_px=pitch,source='OpenCV plinth width and baseline, ortho upper row')
    return views

def scorch(bp,path):
    rgb=np.asarray(Image.open(path)).copy()
    for p in bp['parts']:
        x,y,w,h,lo,step=p['uvChart']
        for line in p['engrave']:
            a=np.rint((np.array(line)-lo)/step).astype('int32')
            for j in (0,w+2):
                roi=rgb[y:y+h,x+j:x+j+w]
                cv2.polylines(roi,[a],False,(42,12,0),2,cv2.LINE_AA)
    # Keep the full eight bits of lantern radiance, 16 gradations for AO and edge.
    rgb[:,:,:2]=np.rint(rgb[:,:,:2]/17)*17
    Image.fromarray(rgb).save(path,optimize=True)

def elevate(b,yz,deck):
    """Make room for longer follower stems and a raised water table.
    Raise shaft by 10 and scene by 20. Keep true stock at every crossing.
    """
    for p in b.parts:
        n=p['name']
        if n.startswith(('step','plinth')): continue
        dy=20
        if p['driver']=='shaft' or n.startswith(('bearing','stylobate','foot')): dy=10
        if n.startswith(('endwall','arcade','pilaster','border')):
            dy=10
            for ring in p['loops']:
                for pt in ring:
                    if pt[1]> (36 if n.startswith('endwall') else 15): pt[1]+=10
        if n.startswith('tappet'):
            dy=10
            for ring in p['loops']:
                for pt in ring:
                    if pt[1]>49: pt[1]+=10
        if n.startswith('capital') and n.endswith('.0'):dy=10
        p['M']=pose(y=dy)@p['M']
        if p['insert']:p['insert']['targetFocus'][1]+=dy
    b.drivers['shaft']['origin'][1]+=10
    for key,driver in b.drivers.items():
        if 'frames' in driver:
            driver['frames']=[np.round(pose(y=20)@m@pose(y=-20),7).tolist() for m in driver['frames']]
    b.light=[b.light[0],b.light[1]+20,0]
    for i in range(5):
        b.add('socle'+str(i),rect(208-2*min(i,4-i),64),deck(9+2*i))
    for x in (-53,0,51):
        saddle=box(-12,18,12,22)|stroke([(0,24),(0,38)],11)|c(0,38,8)
        b.add('steady'+str(x),saddle-c(0,38,3.24,40),yz(x))
    for x in (-74,-32,31,71):
        for s in [-1,1]:
            # Broad transverse bushing cheeks carry the long camshaft.
            b.add(f'hub{x}.{s}',c(0,38,7)-rect(6.08,2.08,0,38),yz(x+s*4),'shaft')
    for j,x in enumerate([-74,-32,31,71]):
        z=[22,-27,-20,27][j]
        s=1 if z>0 else -1
        y=[0,3.4,0,-3.4][j]
        p=stroke([(x,60),(x,69)],7)|c(x,60,5)
        b.add(f'follower-cheek{j}',p,pose(y=y,z=z-3*s),'wave'+str(j),etch=[c(x,60,2.2,16).exterior.coords])
    for s in (-1,1):
        for i in range(2):
            x=6+1.6*i
            b.add(f'ripple{s}.{i}',stroke([(a,s*(x+1.5*sin(a*.16))) for a in range(-98,99,4) if a<-36 or -26<a<25 or a>37],1.95).simplify(.28),deck(84+2*i))

