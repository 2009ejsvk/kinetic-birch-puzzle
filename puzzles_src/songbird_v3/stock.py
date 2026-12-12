"""Stock, fit and common geometry. Side elevation coordinates are (-Z,Y)."""
from pathlib import Path
from math import *
import json,sys,cv2
import manifold3d as mf
import numpy as np
import networkx as nx
from shapely import Polygon, Point, LineString, box, unary_union, orient_polygons
from shapely.affinity import translate,scale,rotate
from scipy.spatial.transform import Rotation
root=Path(__file__).resolve().parents[2]
qa=root/'qa/songbird_v3'
out=root/'public/puzzles/songbird_v3'
sys.path.insert(0,str(root))
from cad_engine.primitives import gear
def dump(path,d):
    path.write_text(json.dumps(d,separators=(',',':'),allow_nan=False),encoding='utf8')
def unit(a): return np.asarray(a)/np.linalg.norm(a)
def frame(o=(0,0,0),u=(1,0,0),v=(0,1,0)):
    n=unit(np.cross(u,v)); u=unit(u)
    m=np.eye(4);m[:3,:3]=np.column_stack((u,np.cross(n,u),n)); m[:3,3]=o
    return m
def side(x,u=0,y=0): return frame((x,y,-u),(0,0,-1))
def flat(y): return frame((0,y,0),v=(0,0,-1))
def front(u): return frame((0,0,-u))
def disk(r,x=0,y=0,q=7): return Point(x,y).buffer(r,q)
def oval(x,y,w,h,q=9):return translate(scale(disk(1,q=q),w,h),x,y)
def beam(a,b,r): return LineString([a,b]).buffer(r,quad_segs=4)
def bez(*a,n=12):
    t=np.linspace(0,1,n)[:,None];k=len(a)-1
    return sum(comb(k,i)*(1-t)**(k-i)*t**i*p for i,p in enumerate(a))
def plume(w,h,lean=0):
    return Polygon(np.vstack([bez((-.23*w,0),(-.48*w,-.33*h),(-.74*w+lean,-.98*h),(lean,-h)),
        bez((lean,-h),(.74*w+lean,-.98*h),(.48*w,-.33*h),(.23*w,0))])).buffer(0)
def largest(p):
    if p.geom_type=='Polygon':return p
    return max([g for g in p.geoms if g.geom_type=='Polygon'],key=lambda g:g.area,default=Polygon())
def compact(a,d=2):
    return json.loads(__import__('re').sub(r'(?<=\d)\.0(?=[,\]])','',json.dumps(np.asarray(a).round(d).tolist(),separators=(',',':'))))
def rings(p,d=2):
    p=orient_polygons(p)
    return [compact(r.coords,d) for r in [p.exterior,*p.interiors]]
parts=[]
def add(n,p,m,drv='fixed',mat='birch',engrave=(),slot=0,lock=False,tol=.11):
    p=largest(p.buffer(0)).simplify(tol)
    assert p.area>1,(n,p)
    parts.append(dict(name=n,poly=p,M=m,driver=drv,material=mat,engrave=list(engrave),slot=slot,lock=lock or drv!='fixed'))
    return parts[-1]
def rot(o,a):
    m=np.eye(4);m[:3,:3]=Rotation.from_rotvec([a,0,0]).as_matrix();m[:3,3]=np.asarray(o)-m[:3,:3]@o
    return m
def poses(t):
    lift=5*sin(t)
    rod=np.eye(4);rod[1,3]=lift
    wing=rot([0,136,2],-asin(lift/13))
    return dict(fixed=np.eye(4),crank=rot([0,27,-17],t),cam=rot([0,27,15],-t),rod=rod,shaft=wing,port=wing,starboard=wing)
def solid(p):
    return mf.CrossSection([np.asarray(r.coords) for r in [p.exterior,*p.interiors]],mf.FillRule.EvenOdd).extrude(2).translate((0,0,-1))
def broad(b,pad=-.0000001):
    b=np.array(b)
    hit=np.all(b[:,None,:3]<b[None,:,3:]+pad,axis=2)
    return zip(*np.where(np.triu(hit & hit.T,1)))
def stamp(s,m): return s.transform(m[:3])

