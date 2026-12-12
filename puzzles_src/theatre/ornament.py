"""Flat stock profiles. Geometry in millimetres, artwork in the local sheet frame."""
from pathlib import Path
from math import *
import cv2
import numpy as np
from shapely import Point, LineString, Polygon, box, union_all, affinity as A
from shapely.geometry.polygon import orient
from shapely.ops import substring

ROOT = Path(__file__).resolve().parents[2]
REF = ROOT/'docs/stage3_concepts/gpt'
QA = ROOT/'qa/theatre'
PUBLIC = ROOT/'public/puzzles/theatre'
def arc(x,y,r,a=0,b=360,n=24,ry=None):
    return [(x+r*cos(t),y+(ry or r)*sin(t)) for t in np.linspace(radians(a),radians(b),n+1)]
def disk(x,y,r,n=24,ry=None):
    return Polygon(arc(x,y,r,n=n,ry=ry)[:-1])
def tube(points,r):
    return LineString(points).buffer(r,quad_segs=4)
def star(x,y,r,k=.34,m=4,turn=0):
    return Polygon([(x+d*cos(t),y+d*sin(t)) for j in range(m*2)
                    for t in [j*pi/m+turn] for d in [r if j%2==0 else r*k]])
def bez(p,q,r,s,n=14):
    return [tuple((1-t)**3*np.array(p)+3*t*(1-t)**2*np.array(q)+3*t*t*(1-t)*np.array(r)+t**3*np.array(s)) for t in np.linspace(0,1,n+1)]
def swirl(x,y,r,flip=1):
    return [(x+flip*r*t*cos(t*8.7-2),y+r*t*sin(t*8.7-2)) for t in np.linspace(.06,1,33)]
def outside(p):
    return list(p.exterior.coords)
def mirror(p,s):
    return A.scale(p,s,1,origin=(0,0))
def gear(n,phase,cam):
    # External spur gear, 20 degree pressure angle, reduced addendum, 0.08mm flank backlash.
    pitch=n*1.25
    base=pitch*cos(radians(20))
    root=pitch-3.125
    tip=pitch+2.2
    inv=lambda t:tan(t)-t
    def half(r):
        return pi/(2*n)-.04/pitch+inv(radians(20))-inv(acos(min(1,base/r)))
    outline=[]
    for j in range(n):
        t=phase+2*pi*j/n
        rr=[root,*np.linspace(max(root,base),tip,5)]
        for s in [-1,1]:
            for r in (rr if s<0 else reversed(rr)):
                a=t+s*half(r)
                outline.append((r*cos(a),r*sin(a)))
    # Cut radiused sector windows, with spoke count invariant under one crank cycle.
    holes=[disk(0,0,2.62)]
    ns=8 if cam else (6 if n==24 else 5)
    inner=11 if cam else 6.7
    for j in range(ns):
        t=360*j/ns
        u,v=degrees(asin(1.85/inner)),degrees(asin(1.85/(root-3)))
        sector=Polygon(arc(0,0,inner,t+u,t+360/ns-u,6)+arc(0,0,root-3,t+360/ns-v,t+v,9))
        holes.append(sector.buffer(-1,quad_segs=3).buffer(1,quad_segs=3))
    return Polygon(outline).difference(union_all(holes)),[arc(0,0,root-1.52,n=56),arc(0,0,inner-1.1,n=28)]

def trace_hare():
    # The closed contour includes the sleeping kit, both ears, tail and paws.
    from skimage.morphology import skeletonize
    src=cv2.imread(str(REF/'01_screen_concept.png'),0)[965:1478,80:535]
    mask=(src<98).astype('uint8')
    contours,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE)
    c=max(contours,key=cv2.contourArea)
    def mm(points):
        return (np.array(points)-[226,295])*[.24,-.24]
    pts=cv2.approxPolyDP(c,1.25,True)[:,0,:]
    raw=Polygon(mm(pts)).buffer(0)
    # Replace the traced hook with a clearance-controlled round bearing and tangent stem.
    body=raw.intersection(box(-60,-60,60,48)).buffer(1.15).buffer(-1.15)
    hook=tube(arc(0,60,4.74,-18,180,35)+[(-4.74,45)],2.16)
    body=body.union(hook).buffer(.55).buffer(-.55)
    # Follow the actual ink strokes, not the compression shadows at the perimeter.
    region=np.zeros_like(mask)
    cv2.drawContours(region,[c],-1,1,-1)
    inside=(cv2.distanceTransform(region,cv2.DIST_L2,5)>6)&(np.indices(mask.shape)[0]>95)
    sk=skeletonize((src<150)&inside)
    remaining={tuple(i) for i in np.argwhere(sk)}
    def neighbors(p):
        y,x=p
        return [(y+j,x+i) for j in (-1,0,1) for i in (-1,0,1) if (y+j,x+i) in remaining and (i or j)]
    lines=[]
    while remaining:
        p=next((a for a in sorted(remaining) if len(neighbors(a))==1),min(remaining))
        path=[]
        while p:
            remaining.remove(p)
            path.append(p[::-1])
            p=min(neighbors(p),key=lambda a:abs(a[0]-p[0])+abs(a[1]-p[1]),default=None)
        if len(path)>4:
            lines.append(mm(cv2.approxPolyDP(np.array(path,np.int32),1.05,False)[:,0,:]).tolist())
    # Redraw the bright cut-paper stars whose skeletons collapse to crosses.
    decals=[(-3.1,43.7,2),(-10.9,40.2,3.4),(-20.2,32.3,4.6),(-30.2,30,1.9),(-24.7,11,2.45),(-27,-4.4,4.7)]
    for x,y,r in decals:
        lines=[l for l in lines if not disk(x,y,r+1.2).covers(LineString(l))]
        lines.append(outside(star(x,y,r,.27)))
    return body,lines

def cloud(scale=1):
    p=union_all([disk(-21,0,9),disk(-11,6,11),disk(2,8,14),disk(17,3,10),disk(25,0,6),box(-21,-3,25,4)])
    p=p.intersection(box(-50,0,50,32)).buffer(.9).buffer(-.9)
    lines=[swirl(3,10,9),bez((-27,2),(-25,10),(-19,8),(-18,6)),
           bez((-18,6),(-15,17),(-4,16),(-5,7)),bez((11,5),(14,12),(23,11),(25,3))]
    return A.scale(p,scale,scale,origin=(0,0)),[(np.array(l)*scale).tolist() for l in lines]

def arch(rx,ry):
    return Polygon([(-rx,12),(rx,12)]+arc(0,130,rx,0,180,60,ry))
def facade(xy,detail):
    shell=arch(129,96)-arch(72,33)
    # A pierced colonnade below, concentric interrupted ribs and star lights above.
    holes=[]
    lines=[]
    for s in [-1,1]:
        for x in [81,120]:
            holes.append(tube([(s*x,28),(s*x,104)],3))
        for y,r in [(34,8),(57,11),(85,9),(106,5)]:
            holes.append(star(s*100,y,r))
        for x in [88,112]:
            lines.append([(s*x,22),(s*x,110)])
        if detail:
            for y in (43,70,95):
                lines.append([(s*x1,y1) for x1,y1 in outside(star(92,y,2))])
                lines.append([(s*x1,y1) for x1,y1 in outside(star(108,y,2))])
    for j in range(12):
        for rx,ry in [(120,87),(81,42)]:
            holes.append(tube(arc(0,130,rx,j*15+4.18,(j+1)*15-4.18,6,ry),2.36))
        t=radians(j*15+7.5)
        holes.append(star(100*cos(t),130+64*sin(t),8 if j not in (0,11) else 6))
    shape=shell-union_all(holes)
    # True solid journal seats, joined to the arch by radial webs.
    for x,y in xy:
        shape=shape.union(disk(x,y,8))
    shape=shape.union(tube([(0,146),(0,169)],6))
    if detail:
        lines.extend([arc(0,130,125,0,180,52,92),arc(0,130,76,0,180,52,37)])
    return shape,lines
