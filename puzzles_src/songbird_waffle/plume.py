"""Surface sampler for the second generation facial shield, mantle and breast."""
import numpy as np
from math import sin,cos,radians,pi
from shapely.affinity import scale,rotate,translate

def dress(add,support,skin,petal,ellipse,disk,wire,join,frame,pose,flat,head,torso,parts):
    center=[0,179,34]
    def scallop(w,h,skew=0):
        lobes=[ellipse(0,2,.49*w,.39*h)]
        for k in [-1,0,1]:
            lobes.append(wire([(0,1),(k*w*.334,-h*(.39-.105*abs(k))+skew*k)],.184*w))
        return join(*lobes)
    # The two facial fans share a continuous face-grain backing.
    support('mask',ellipse(0,0,5.8,12.5),pose(0,181,57))
    for s in [-1,1]:
        pad=scallop(23,25,s*1.2)
        p=skin(f'cheek{s}',head,center,s*27,3,23,25,pad)
        m=p['M']
        p['engrave']=[np.round(list(disk(6.7).exterior.coords),2).tolist()]
        add(f'pupil{s}',disk(4.45,n=36),m@pose(0,0,2),mat='walnut',lines=[list(disk(3.25).exterior.coords)])
        add(f'catchlight{s}',disk(1.1,n=16),m@pose(-1.45,1.63,4))
        arch=[(s*x,5.4+3.2*sin((x+8)*pi/19)) for x in np.linspace(-8,11,15)]
        p['engrave'].append(np.round(arch,2).tolist())
    for az in [-82,82,-120,120,160,-160]:
        nape=abs(az)>130
        panel=scallop(20,24)
        if not nape:
            panel=scale(panel,.80 if abs(az)<100 else .74,.91,origin=(0,0))
        p=skin(f'auricular{az}',head,center,az,8 if nape else 2,20,24,panel)
        p['engrave']=[]
    for az in [-55,55,-110,110,-162,162]:
        p=skin(f'crest{az}',head,center,az,49,17,20,petal(17,20))
        p['engrave']=[]
    bridge=join(ellipse(0,3,17.5,11.1),*[wire([(0,3),(s*10,1),(s*18,-5)],2.6) for s in [-1,1]])
    p=skin('forehead',head,center,0,33,30,15,bridge)
    p['engrave']=[[(s*x,round(5-x*x*.022,2)) for x in range(1,17,2)] for s in [-1,1]]
    support('cap',ellipse(0,0,11,11),flat(202,34))
    # Lower feathers are shorter than the radius of the tight nose curvature.
    for row,(el,azs,w,h) in enumerate([
        (-10,[0,-18,18,-36,36],18,21),
        (3,[-8,8,-24,24,-40,40],18.5,23),
        (15,[0,-15,15,-30,30],18,22),
        (24,[0,-15,15,-30,30],17.5,21)]):
        for az in azs:
            p=skin(f'bib{row}_{az}',torso,[0,132,7],az,el,w,h,petal(w,h))
            p['engrave']=[]

    # Small planar folded silhouette at song. Both are one unbent sheet.
    for j,(a,width,length) in enumerate([(-.09,5.7,14),(.42,6.3,16)]):
        shape=wire([(-width,0),(width,0),(0,-length),(-width,0)],.9).convex_hull
        v=np.array([0,-sin(a),-cos(a)])
        y=177.2+2.75*j
        from cad_engine.notch import solid
        from cad_engine.primitives import rings
        m=frame([0,y,53],np.array([1.,0,0]),v)
        obj=solid(dict(loops=rings(shape,3))).transform(m[:3])
        others=[solid(p).transform(p['M'][:3]) for p in parts if p['name'].startswith(('bill','bib','cheek','mask','pupil','brow','crown'))]
        lo,hi=0,26
        for _ in range(17):
            mid=(lo+hi)/2
            candidate=obj.translate([0,0,mid])
            if any((p^candidate).volume()>1e-9 for p in others): lo=mid
            else: hi=mid
        m[2,3]+=hi+.025
        add(f'bill{j}',shape,m)







