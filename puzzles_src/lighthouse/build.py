"""West Reach, dimensions in mm. Run from repository root as a module."""
import json, sys
from pathlib import Path
from math import *
import numpy as np
import cv2
from shapely import Polygon, box, LineString, unary_union
from shapely.affinity import rotate, translate, scale
from cad_engine.primitives import circle, rect, pose, rings
from cad_engine.compiler import normalize, clean, nest, bake
from cad_engine.notch import solid
from .mesh_test import cog

QA = Path('qa/lighthouse')
TARGET = Path('public/puzzles/lighthouse')
LASER = Path('output/laser_sheets/lighthouse.svg')
ORTHO = Path('docs/stage4_lighthouse/gpt/03_ortho_4view.png')
REST_Y = 144
KEY = rect(6.08,2.08)
BORE = circle(3.24,n=32)
def radial(r,a):
    return r*cos(a),r*sin(a)
def turn(poly,a):
    return rotate(poly,a,origin=(0,0),use_radians=True)
def octagon(d):
    return Polygon([radial(d/cos(pi/8),(i+.5)*pi/4) for i in range(8)])
def up(y):
    return pose(0,y,0,-pi/2,(1,0,0))
def yaw(a):
    return pose(angle=a,axis=(0,1,0))
def side(a,z,y=0):
    return yaw(a)@pose(0,y,z)
def arch(r,y,h,x=0):
    return (circle(r,x,y+h-r,20)|box(x-r,y,x+r,y+h-r)).simplify(.05)
def cut_plate(deck, tabs, log):
    """Project only tab volumes actually inside the deck to its local cutting plane."""
    M=np.asarray(deck['M'])
    stock=solid(deck).transform(M[:3])
    slab=Polygon(deck['loops'][0],deck['loops'][1:])
    for tab in tabs:
        hit=stock ^ solid(tab).transform(np.asarray(tab['M'])[:3])
        v=hit.volume()
        if v<1e-6: continue
        for contour in hit.transform(np.linalg.inv(M)[:3]).project().to_polygons():
            tool=Polygon(contour).convex_hull.buffer(.04,join_style='mitre').simplify(.005)
            slab-=tool
        log.append([deck['name'],tab['name'],round(v,5)])
    deck['loops']=rings(slab,3)

def calibration():
    img=cv2.imread(str(ORTHO))
    h,w=img.shape[:2]
    cells=[]
    for j in (0,1):
        crop=img[:h//2,j*w//2:(j+1)*w//2]
        mask=(crop[:,:,2]>108).astype('uint8')*255
        cs,_=cv2.findContours(cv2.morphologyEx(mask,cv2.MORPH_CLOSE,np.ones((5,5),np.uint8)),cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
        outline=max(cs,key=cv2.contourArea)
        x,y,dx,dy=cv2.boundingRect(outline)
        cells.append(dict(bounds=[x,y,dx,dy],mmPerPx=234/dy,contour=cv2.approxPolyDP(outline,1,True)[:,0].tolist()))
    return cells

def build(round_no=3):
    parts=[]; machining=[]
    fine=round_no>=2
    final=round_no>=3
    Y=134 if final else REST_Y
    rise=Y-54
    pitch_window=rise/3
    if fine:
        reference=calibration()
        (QA/f'round{round_no}'/'landmarks.json').write_text(json.dumps(reference))
        unit=reference[0]['mmPerPx']
    else: unit=.36
    def add(name,poly,M,drive='fixed',slot=None,axis=(0,0,-1),travel=42,deps=(),material='birch',marks=None,focus=None):
        if poly.geom_type!='Polygon' or not poly.is_valid: raise ValueError((name,poly.geom_type))
        ins=None
        if slot:
            ins=dict(axis=list(axis),travel=travel,dependsOn=list(deps),causesDriver=drive,
                     targetFocus=focus if focus else M[:3,3])
        item=dict(name=name,loops=rings(poly,3),M=M,driver=drive,playerSlot=slot,insert=ins,material=material,engrave=marks or [])
        parts.append(item)
        return item
    # Laminated shoal. Runout of each terrace varies with azimuth.
    R=round(reference[0]['bounds'][2]*unit/2) if fine else 81
    add('tideline',circle(R,n=80),up(1))
    add('water-table',circle(R-1,n=80),up(3))
    for i in range(13):
        outer=[]
        for a in np.arange(64)*tau/64:
            reef=(4*sin(5*a+.5*i)+2.2*cos(9*a-.28*i)+1.5*sin(14*a+i*.4)) if fine else 0
            r=(67-i*1.26+reef if final else 64-i*1.42+reef)
            outer.append(radial(r,a))
        p=Polygon(outer)
        if fine:
            # A flight of steps aligned with the lantern door.
            step=box(-11,-(82-i*3.38),11,-32)
            p=(p-box(-13,-90,13,-37))|step
        p-=circle(19,n=20)
        add('basalt-%02d'%i,p.simplify(.18),up(5+2*i))
    if final:
        # Cross bracing spanning the hollow plinth. Cut opposing open half laps.
        a=add('keel',rect(36,26),pose(y=17))
        b=add('transom',rect(36,26),pose(y=17)@yaw(pi/2))
        shared=solid(a).transform(a['M'][:3])^solid(b).transform(b['M'][:3])
        for item,half in zip([a,b],shared.split_by_plane([0,1,0],17)):
            edge=half.transform(np.linalg.inv(item['M'])[:3]).project().to_polygons()[0]
            tool=Polygon(edge).buffer(.04,join_style='mitre')
            item['loops']=rings(rect(36,26)-tool,3)
            machining.append([item['name'],'opposing half lap',half.volume()])
    base=add('foundation',octagon(36),up(31))
    if fine:
        for k in range(8):
            a=k*pi/4
            for bank in [-1,1]:
                t=np.linspace(0,1.34*pi,31)
                rr=9.2-1.52*t
                sw=np.c_[rr*np.cos(pi-t)+1,rr*np.sin(pi-t)+8]
                stem=LineString([(-13,0),(-10,4),*sw]).buffer(2.0,quad_segs=3)
                foam=unary_union([circle(2.5,sw[j][0],sw[j][1],12) for j in [8,11,14]])
                wave=((stem|foam|box(-14,0,14,2.8)|Polygon([(0,0),(12,6),(14,0)]))&box(-16,0,16,23)).simplify(.22)
                wave=translate(scale(wave,xfact=-bank,yfact=(1.28+.22*cos(k*2+bank) if final else 1),origin=(0,0)),bank*15,4)
                if k==0 and not final: wave=translate(wave,bank*10,0)
                if final and k==0: wave=translate(scale(wave,xfact=.55,origin=(bank*15,4)),bank*5.9,0)
                add('breaker-%d-%s'%(k,bank),wave,side(a,76 if k else 73))
                if final:
                    # A second foam contour sits at the foot of each breaker.
                    shore=LineString([(u,2.4+1.25*sin(u*.42)) for u in range(-12,13,2)]).buffer(1.7,quad_segs=3)
                    if k==0: shore=scale(shore,xfact=.54,origin=(0,0))
                    shore=translate(shore,bank*(15 if k else 21),4.62)
                    add('spindrift-%d-%s'%(k,bank),shore.simplify(.21),side(a,78 if k else 75))
    # Three flights of separately cut treads visible through the lancets.
    for i in range(rise//2):
        a=i*tau/(pitch_window/2)
        p=Polygon([radial(r,t) for r,t in [(3,-.31),(21,-.31),(21,.31),(3,.31)]])|circle(5,n=12)
        add('helix-%02d'%i,p.simplify(.1),yaw(a)@up(33+i*2))
    deck=add('watch-floor',octagon(31),up(Y-21))
    gallery=add('balcony',octagon(33)-(BORE if fine else Polygon()),up(165))
    walls=[]; posts=[]
    slope=atan2(-4,rise)
    L=hypot(rise,4)
    # End cuts are normal to the stock. Extra setback at both ends leaves
    # the square tenons as the only volumes penetrating either diaphragm.
    for k in range(8):
        a=k*pi/4
        b=12.39; t=10.73
        p=Polygon([(-b,.06),(b,.06),(t,L-.06),(-t,L-.06)])|box(-5,-1.92,5,L+1.92)
        for j in range(3):
            p-=arch(6.6 if k%2==0 else 3.4,3.5+j*pitch_window,pitch_window-7 if k%2==0 else pitch_window-14)
            if fine and k%2: p-=circle(2.3,0,pitch_window-6.4+j*pitch_window,12)
        M=side(a,31,32)@pose(angle=slope,axis=(1,0,0))
        marks=[]
        if fine:
            for i in range(1,rise//6+1):
                for s in [-1,1]:
                    e=round(b-1.66*i/15-.2,2)
                    x=7 if k%2==0 else 3.8
                    marks.append([[s*x,6*i],[s*e,6*i]])
                    if final and i%2 and 6*i+6<rise:marks.append([[s*9,6*i],[s*9,6*i+6]])
        walls.append(add('lantern-wall-%d'%k,p,M,marks=marks))
        if fine and k%2==0:
            for j in range(3):
                h=3.5+j*pitch_window
                trim=(arch(8.6,h-1.8,pitch_window-3.2)-arch(6.6,h,pitch_window-7))|rect(19,2,0,h-1)
                add('architrave-%d-%d'%(k,j),trim,M@pose(z=2))
        if k in (0,4):
            p=rect(20,40)|rect(10,44)
            p=p-BORE-arch(5.2,6.3,11)-arch(5.2,-17.3,11)
        else:
            p=rect(9,40)|rect(15,4,0,18)|rect(15,4,0,-18)|rect(5,44)
            if fine:p-=arch(2.5,-13,26)
        if final:
            if k in (0,4):
                p=box(-10,-20,10,30)|box(-5,29,5,32)
                p=p-BORE-arch(5.6,6,20)-arch(5.6,-17,11)
            else:
                p=box(-4.5,-20,4.5,30)|box(-7.5,-20,7.5,-16)|box(-6,28,6,30)|box(-2.5,29,2.5,32)
                p-=arch(2.5,-14,40)
        elif fine: p=p&box(-16,-20,16,22)
        posts.append(add('arcade-%d'%k,p,side(a,27,Y)))
    cut_plate(base,walls,machining)
    cut_plate(deck,walls+posts,machining)
    cut_plate(gallery,posts,machining)
    if fine:
        for k in range(8):
            rail=rect(24.8,11,0,5.5)
            for j in [-9,-3,3,9]:rail-=arch(1.86 if final else 2.05,1.8,7.4,j*.97 if final else j)
            add('tracery-%d'%k,rail,side(k*pi/4,31.2,166))
        add('handrail',octagon(33)-octagon(29),up(178))
        if final:
            for k in range(8):
                add('baluster-%d'%k,rect(4,3)|rect(2.4,2,0,2),side((k+.5)*pi/4,33.3,180.5))
    # The shaft journal circumscribes a 6 by 2 rectangular key.
    crank=(box(-3,-43,3,36)|box(-4,36,19,44)|circle(7,19,40,24))-circle(3.6,19,40,20)
    add('capstan-and-key',crank,up(Y),'wind',1,[0,0,1],83,focus=[0,Y,-30])
    for sign in [-1,1]:
        for z in [29,31,33,35]:
            add(f'thrust-{sign}-{z}',circle({29:10,31:8,33:7,35:9}[z],n=24)-KEY,pose(0,Y,z*sign),'wind')
    add('wind-flange',circle(16,n=40)-KEY,pose(0,Y,37),'wheel',2,deps=[1])
    core=circle(14,n=48)-KEY
    root=Polygon([(-5,8),(5,8),(3.4,12),(3.4,15),(-3.4,15),(-3.4,12)])
    length=round(242*unit) if fine else 84
    for k in range(4):
        a=(1+2*k)*pi/4
        core-=turn(root.buffer(.04,join_style='mitre'),a)
        blade=root|Polygon([(-3.4,14),(3.4,14),(11,27),(11,length),(-11,length),(-11,27)])
        count=8 if fine else 5
        for j in range(count):
            pitch=(length-29)/count
            for x in [-6.6,0,6.6]:
                blade-=rect(4.6,pitch-1.95,x,28+j*pitch+pitch/2)
        add(f'sail-{k+1}',blade,pose(0,Y,39,a),f'vane{k}',4+k,deps=[3],focus=[-44*sin(a),Y+44*cos(a),39])
    add('dovetail-rotor',core,pose(0,Y,39),'wheel',3,deps=[2])
    cap=circle(15,n=40)-KEY
    for a in np.arange(8)*pi/4:cap-=circle(2.1,*radial(10,a),n=12)
    add('keeper-rosette',cap,pose(0,Y,41),'wheel',8,deps=[4,5,6,7],marks=[rings(circle(r,n=32),2)[0] for r in (6,13.5)] if final else [])
    pinion=cog()-(turn(KEY,-pi/16) if final else KEY)
    for a in np.arange(6)*pi/3:pinion-=circle(2.45,*radial(8.4,a),n=16)
    add('azimuth-involute',pinion,pose(0,Y,16,pi/16 if fine else 0),'wind')
    for z in range(18,26 if fine else 27,2):add(f'boss-{z}',circle(6,n=20)-KEY,pose(0,Y,z),'wind')
    add('journal-cheek',rect(14,26,0,-7)-BORE,pose(0,Y,14))
    crown=add('crown',circle(21,n=48)-KEY,up(163),'crown')
    pins=[]
    for k in range(16):
        pins.append(add('trundle-%02d'%k,rect(4,164-Y-15),side(k*pi/8-(pi/16 if fine else 0),16,(164+Y+15)/2)@yaw(pi/2),'crown'))
    cut_plate(crown,pins,machining)
    # Square arbor directly keys the face wheel, lens, cage and wind pointer.
    add('beacon-arbor',rect(6,84),pose(0,193,0),'beacon',9,[0,-1,0],86,[1])
    for y,r in [(167,8),(169,14),(171,20),(205,20)]:
        add(f'lens-seat-{y}',circle(r,n=32)-KEY,up(y),'beacon')
    for k in range(8):
        a=(k+.5)*pi/4
        p=rect(2.65,32)|rect(5,3,0,14.5)|rect(5,3,0,-14.5)
        add(f'cage-{k}',p,side(a,17.5,188),'beacon')
    for y in ([181,189,197] if final else [181,193]):
        add(f'guard-{y}',circle(20.7,n=40)-circle(18.6 if fine else 18.7,n=40),up(y),'beacon')
    for i in range(16):
        r=12-.046*(i-7.5)**2-(i%2)*1.15
        add('fresnel-%02d'%i,circle(r,n=24)-KEY,up(173+2*i),'beacon',material='emissive_lantern' if not final or i not in [0,4,11,15] else 'birch')
    for i,r in enumerate([21,19,16,14,12,10,8,9,7,5.5,6.5,6,5]):
        add('cupola-%02d'%i,octagon(r)-KEY,up(207+2*i),'beacon')
    vane=circle(6,n=24)|rect(32,3.4)|Polygon([(11,-5),(21,-1),(21,1),(11,5)])|rect(7,9,-15,0)
    add('wind-pointer',vane-KEY,up(233),'pointer',10,[0,-1,0],35,[9])
    drivers={'fixed':dict(type='fixed')}
    for name,slots in [('wind',[1]),('wheel',[1,2,3,8]),('crown',[1]),('beacon',[1,9]),('pointer',[1,9,10])]+[(f'vane{k}',[1,2,3,4+k,8]) for k in range(4)]:
        v=name in ['crown','beacon','pointer']
        drivers[name]=dict(type='rotate',axis=[0,1,0] if v else [0,0,1],origin=[0,Y,0],ratio=-1 if v else 1,requiresSlot=slots)
    (QA/f'round{round_no}'/'machining.json').write_text(json.dumps(machining))
    for name,prior in {'beacon':'crown','crown':'wind','pointer':'beacon','wheel':'wind',**{f'vane{k}':'wind' for k in range(4)}}.items():
        drivers[name]['requiresDriver']=prior
    return dict(id='lighthouse',title='West Reach Lighthouse',stockMm=2.,parts=sorted(parts,key=lambda p:p['playerSlot'] or 0),
        camera=dict(focus=[0,117,0],view=196,height=264,yaw=-.43,elev=.14,detail=dict(focus=[0,149,16],width=32,height=32,yaw=-1.84,elev=.035)),
        theme=dict(bgTop='#263e53',bgBottom='#112337',lanternLights=[dict(pos=[0,188,13],color='#ffaa44',intensity=2.4,distance=62)]),
        kinematics=dict(period=1,drivers=drivers,outputs=['pointer','beacon','vane0','vane1','vane2','vane3']))

def compile_round(n):
    bp=normalize(build(n))
    folder=QA/f'round{n}'
    dest=folder if n<3 else TARGET
    nest(bp,LASER if n==3 else folder/'lighthouse.svg')
    if n==3:
        from PIL import Image
        from xml.etree import ElementTree as ET
        # Convert engraved face coordinates to the matching nested sheet coordinates.
        root=ET.parse(LASER).getroot()
        lines=[]
        for shape in root.findall('{*}path'):
            i=int(shape.attrib['id'].split('-')[1])
            p=bp['parts'][i]
            if not p['engrave']:continue
            lower=np.array(p['loops'][0]).min(0)
            pts=np.array([list(map(float,z.split(','))) for z in shape.attrib['d'][1:].split('Z')[0].split('L')])
            dx,dy=pts[:,0].min()-lower[0],pts[:,1].max()+lower[1]
            for j,path in enumerate(p['engrave']):
                xy=' '.join(f'{x+dx:.4f},{dy-y:.4f}' for x,y in path)
                lines.append(f'<polyline id="engrave-{i}-{j}" stroke="#0060cc" points="{xy}"/>')
        LASER.write_text(LASER.read_text().replace('</svg>','\n'.join(lines)+'</svg>'))
        for p in bp['parts']:
            if p['name'].startswith(('basalt','tideline','water-table','helix')):p['chartPitch']=1.4
        atlas=dest/'contact.png'
        bake(bp,atlas,.61)
        tex=Image.open(atlas)
        bp['atlas']['size']=list(tex.size)
        assert all(p['uvChart'][1]+p['uvChart'][3]<=tex.height for p in bp['parts'])
        for colors in [96,80,64,56,48]:
            reduced=tex.quantize(colors=colors,dither=Image.Dither.NONE)
            reduced.save(atlas,optimize=True)
            if atlas.stat().st_size<200000:break
        print('atlas bytes',atlas.stat().st_size,colors,reduced.convert('RGB').getextrema())
    else:bake(bp,dest/'contact.png',.45 if n>1 else .65)
    bp=clean(bp)
    data=json.dumps(bp,separators=(',',':'),allow_nan=False)
    (dest/'blueprint.json').write_text(data)
    print(n,len(bp['parts']),len(data),bp['atlas'],flush=True)
if __name__=='__main__':compile_round(int(sys.argv[1]))
