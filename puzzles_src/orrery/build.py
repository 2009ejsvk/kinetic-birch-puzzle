"""Grand Celestial Orrery. All profiles in millimetres, all plate normals local Z."""
import math
from math import pi, tau, sin, cos, sqrt, radians
from pathlib import Path
import numpy as np
from shapely import Polygon, box, unary_union, orient_polygons
from shapely.affinity import rotate, translate
from cad_engine.primitives import gear, pose, rect, rings

Y = (0,1,0)
H = pose(angle=-pi/2,axis=(1,0,0))
def turn(a):
    return pose(angle=a,axis=Y)
def along(a,x,y=0):
    return turn(a) @ pose(x,y,0)
def disc(r,n=24,x=0,y=0):
    return Polygon([(x+r*cos(a*tau/n),y+r*sin(a*tau/n)) for a in range(n)])
def band(r,b,n=24):
    return disc(r,n)-disc(b,n)
def repeat(p,n,phase=0):
    return unary_union([rotate(p,phase+tau*i/n,origin=(0,0),use_radians=True) for i in range(n)])
def star(r,b,n=8):
    return Polygon([((r if i%2==0 else b)*cos(pi*i/n),(r if i%2==0 else b)*sin(pi*i/n)) for i in range(n*2)])
def web(r,hub,n,w):
    return disc(hub) | repeat(box(0,-w/2,r,w/2),n)
def wheel(z,module,hub,n,phase,bore,spoke=5):
    rim=module*(z/2-1.25)-4
    wheel=gear(z,module,phase=phase,backlash=.105,samples=5)
    if rim>hub+2:
        wheel -= disc(rim,48)-web(rim+1,hub,n,spoke)
    return wheel-bore
def beam(L,w,R,r):
    m=box(0,-w,L,w)|disc(R)|disc(r,16,L)
    for i in range(int((L-R-r)//16)):
        m -= translate(disc(w-2.6,8),R+8+16*i,0)
    return m

def build(round_number=3):
    parts=[]
    c,s,e=map(radians,(-48,31,205))
    D=135
    E=79.2
    Q=along(c,D)
    P=along(e,E)
    lift=23 if round_number>=3 else 0
    def rotate_driver(rate,frame=np.eye(4),**extra):
        return dict(type='rotate',axis=Y,origin=frame[:3,3],ratio=rate,**extra)
    drivers=dict(fixed=dict(type='fixed'),
        crank=rotate_driver(1,Q,requiresSlot=[2,3,4,5]),
        annual=rotate_driver(-2,requiresDriver='crank',requiresSlot=1),
        saturn=rotate_driver(-1,requiresDriver='crank'),
        lunar=rotate_driver(-4,P,parent='annual',requiresSlot=[6,7]),
        moon=rotate_driver(0,parent='lunar',requiresSlot=8),
        moonCross=rotate_driver(0,parent='moon',requiresSlot=9),
        earth=rotate_driver(0,parent='annual',requiresSlot=[10,11]),
        earthCross=rotate_driver(0,parent='earth',requiresSlot=12))
    def add(name,p,M,driver='fixed',slot=None,mat='birch',depend=None,causes=None):
        assert p.is_valid and p.geom_type=='Polygon',name
        paths=rings(p.simplify(.016),8 if name=='saturn-standard' else (1 if name.startswith(('ember-','solstice-','saturn-','capital-')) and name not in ('saturn-30','saturn-carrier') else 2))
        assert Polygon(paths[0],paths[1:]).is_valid,name
        item=dict(name=name,M=M,loops=paths,driver=driver,material=mat)
        if slot:
            item.update(playerSlot=slot,role='player',insert=dict(
                axis=[0,-1,0],travel=140,dependsOn=depend if depend!=None else ([slot-1] if slot>1 else []),
                causesDriver=causes or driver))
        if lift and name.startswith('pier-'):
            for ring in item['loops']:
                for xy in ring:
                    if xy[1]>44:xy[1]+=lift
        elif lift and (name.startswith('capital-') and M[1,3]>20 or any(t['name']=='architrave' for t in parts) or name=='architrave'):
            item['M']=pose(y=lift)@M
        if name.startswith('zodiac-') and round_number==3:
            item['engrave']=zodiac(int(name.split('-')[1]))
        if name.startswith('gaia-') and round_number==3:
            item['engrave']=graticule(182)
        if name.startswith('selene-') and round_number==3:
            item['engrave']=[rings(disc(r,8,x,170+y),1)[0] for x,y,r in [(-2.7,1,1.1),(2.8,2,.65),(2.65,-2,1)]]
        if slot:
            centre=np.r_[np.array(p.bounds).reshape(2,2).mean(0),0,1]
            item['insert']['targetFocus']=(item['M']@centre)[:3]
        parts.append(item)
    def flat(name,p,y,driver='fixed',slot=None,*,frame=np.eye(4),**kw):
        add(name,p,frame@pose(y=y)@H,driver,slot,**kw)
    # Stepped openwork colonnade. Opposed notches at the two crossed webs of each pier.
    flat('plinth',disc(151,72),1)
    flat('stylobate',band(149,117,48),3)
    flat('lower-race',band(146,120,48),5)
    if round_number>1:
        flat('compass',star(114,35,16)-disc(12),3)
        flat('rose',star(40,17,8),5)
        flat('boss',disc(13),7)
    if lift:
        # Interlocked armillary inclinations under the meridian deck.
        for i in range(2):
            frame=turn(pi*i/2)
            circle=band(43,38,48)|band(31,28,40)|disc(9)
            cage=circle|rect(7,96,0,3)|rect(83,5)
            cage-=box(-1.04,0,1.04,56) if i==0 else box(-1.04,-56,1.04,.04)
            add('armillary-'+str(i),cage,frame@pose(y=53))
        flat('armillary-cap',disc(15),105)
        for y in range(107,121,2):flat('drum-'+str(y),disc(9 if y<119 else 14,12),y)
    for i in range(8):
        foot=along(tau*(i+.5)/8,133)
        for j,y in enumerate([7,9,79,81]):
            flat(f'capital-{i}-{j}',disc([18,15,15,18][j],8),y,frame=foot)
        pier=box(-10,10,10,78)
        if round_number>1:
            flank=[(13,10),(13,14),(9,19),(7,31),(7,57),(9,69),(13,74),(13,78)]
            pier=Polygon(flank+[(-x,y) for x,y in reversed(flank)])
            for sign in [-1,1]:
                for y in (24,64):
                    pier-=disc(1.65,6,sign*4.45,y)

        for j in range(2):
            add(f'pier-{i}-{j}',pier,foot@turn(j*pi/2))
    flat('architrave',band(148,118,48),83)
    # Twelve planar zodiac panels on the sides of a regular dodecagon.
    for i in range(12):
        fr=along((i+.5)*tau/12,139,91)@turn(pi/2)
        fascia=rect(73,14)
        if round_number>1:
            for sign in (-1,1):
                fascia-=translate(star(5,2.45,6),sign*25,0)
                fascia-=translate(disc(1.65,8),sign*14,0)
        add(f'zodiac-{i}',fascia,fr)
    dial=band(150,115,72)|web(124,21,8,11)
    # The spindle at the crank has an integral tenon.
    dial-=rotate(disc(3.26,24,135),c,origin=(0,0),use_radians=True)
    dial-=rect(6.06,2.06)
    if round_number>1:
        dial-=repeat(translate(star(8.5,3.6),130,0),12)
        dial-=repeat(translate(disc(3,8),129,0),12,pi/12)
    flat('astrolabe',dial,99)
    flat('fixed-thrust',disc(14)-rect(6.06,2.06),101)
    flat('crank-thrust',disc(15)-disc(3.26,24),101,frame=Q)
    add('solar-axle',box(-3,98,3,130),np.eye(4))

    # Both horizontal input pairs share the same 135 mm centre distance.
    # Downward sliding keys engage the two wheel webs and chamfered winch.
    journal=disc(3.26,24)
    dog=rect(6.06,2.06)
    for k,z,y in [(1,40,103),(2,30,105)]:
        g=wheel(z,4.5,17,8,pi/z,dog,8)-dog
        flat('input-'+str(z),g,y,'crank',k,frame=Q,causes='annual' if k==1 else 'crank')
        if k==1:
            parts[-1]['insert'].update(axis=(-Q[:3,0]).tolist(),travel=200)
    handle=Polygon([(-10,-5),(-5,-10),(55,-10),(62,-4),(62,4),(55,10),(-5,10),(-10,5)])
    handle-=dog|rect(6.06,2.06,53)
    for x in [23,35]:
        handle-=disc(4,8,x)
    flat('winding-lever',handle,107,'crank',3,frame=Q)
    add('through-key',rect(6,10,0,103)|rect(12,3,0,109.5),Q,'crank',4)
    grip=Polygon([(50,106),(56,106),(56,108),(59,108),(59,111),(57,113),(59,116),(57,119),(49,119),(47,116),(49,113),(47,111),(47,108),(50,108)])
    add('grip',grip,Q,'crank',5)
    flat('annual-20',wheel(20,4.5,14,6,0,journal),103,'annual',frame=turn(c))
    flat('saturn-30',wheel(30,4.5,19,8,0,disc(8.26,32)),105,'saturn',frame=turn(c))
    for y in range(105,125,2):
        flat('inner-hub-'+str(y),band(8,3.26,16),y,'annual')
    for y in range(107,123,2):
        flat('outer-hub-'+str(y),band(15 if y in [107,121] else 13,8.32,20),y,'saturn')
    flat('saturn-carrier',beam(143,7,16,10)-disc(8.32,20),123,'saturn',frame=turn(s))
    flat('earth-carrier',beam(E,7,14,10)-journal-rect(5.06,2.06,E),125,'annual',frame=turn(e))

    # Align the fixed tooth with the carrier's radial centreline, without rotating the mortise.
    flat('stationary-sun-24',rotate(wheel(24,4.4,10,6,0,Polygon()),e,origin=(0,0),use_radians=True)-rect(6.06,2.06),127)
    add('planet-journal',box(-2.5,124,2.5,132),P,'annual')
    flat('lunar-pinion-12',wheel(12,4.4,7,4,pi/12,disc(2.83)),127,'lunar',6,frame=P,depend=[1])
    moonframe=P@turn(radians(15))
    flat('lunar-link',beam(24,4,7,5)-disc(2.83)-rect(4.06,2.06,24),129,'lunar',7,frame=moonframe)
    # Orthogonal half laps in the two globe pairs slide home from above.
    for key,R,x,y,lo,k,driver in [('selene',6,24,170,130,8,'moon'),('gaia',16,0,182,132,11,'earth')]:
        if k==11:
            flat('earth-key',disc(7,16)-rect(5.06,2.06),131,'annual',10,frame=P,depend=[7],causes='earth')
        disk=disc(R,40,0,y)
        body=disk|box(-2.5,lo,2.5,y)|rect(8,3,0,lo+1.5)
        if k==8: body|=rect(4,2,0,129)
        a=body-box(-1.03,y,1.03,y+R+2)
        b=disk-box(-1.03,y-R-1,1.03,y+.03)
        fr=moonframe@pose(x) if k==8 else P@turn(pi)
        add(key+'-meridian',a,fr,driver,k)
        add(key+'-latitude',b,fr@turn(pi/2),driver+'Cross',k+1)
    saturn(add,flat,along(s,143),round_number)
    sun(add,flat,round_number)
    return dict(id='orrery',stockMm=2.,title='Grand Celestial Orrery',parts=parts,
        kinematics=dict(drivers=drivers,period=1,outputs=['saturn','moon','moonCross','earth','earthCross']),
        camera=dict(focus=[11,127,19],view=402,height=410,yaw=-.38,elev=.31,
            detail=dict(focus=[34,134,37],width=142,height=142,yaw=.13,elev=.59)),
        theme=dict(bgTop='#191733',bgBottom='#080b1a',lanternLights=[dict(pos=[0,192+lift,0],color='#ffad47',intensity=2.4,distance=152)]))

def saturn(add,flat,F,stage):
    tilt=radians(23)
    pivot=F@turn(-radians(-3))@pose(y=184)@pose(angle=tilt)
    # Cut a matching slope across the top of the support vane.
    def top(x): return 184-17/cos(tilt)+x*math.tan(tilt)
    stand=Polygon([(-7,124),(7,124),(7,127),(3,132),(10,top(10)),(3,top(3)),(-3,132),(-7,127)])
    add('saturn-standard',stand,F@turn(-radians(-3)),'saturn')
    for y in range(-16,17,2):
        p=disc(sqrt(17**2-y*y),20)
        if y==0:
            p=disc(30,56)-repeat(disc(2.65,10,24),20)
            if stage>1:p-=repeat(disc(1,8,18.48),16)
        flat(f'saturn-{y}',p,y,'saturn',frame=pivot)

def sun(add,flat,stage):
    flat('solar-key',disc(11)-rect(6.06,2.06),129)
    foot=Polygon([(-9,130),(9,130),(9,134),(5,138),(5,150),(9,154),(9,157),(-9,157),(-9,154),(-5,150),(-5,138),(-9,134)])
    for i in range(2):add('solar-neck-'+str(i),foot,turn(i*pi/2))
    for i,y in enumerate((158,226)):
        flat('solar-rim-'+str(i),disc(14,32),y)
    flat('finial',disc(8),228)
    flat('crown',disc(4),230)
    # Meridian cage and faceted luminous core, both seated between the caps.
    for i in range(16 if stage>1 else 8):
        a=tau*i/(16 if stage>1 else 8)
        ys=np.linspace(-33,33,17)
        curve=[(sqrt(35**2-y*y),192+y) for y in ys]
        rib=Polygon(curve+[(x-3,y) for x,y in reversed(curve)])
        add('solstice-'+str(i),rib,turn(a))
    if stage<3:
        for i in range(10):
            fr=along(i*tau/10,7,192)@turn(pi/2)
            add('ember-'+str(i),rect(3.8,66),fr,mat='emissive_lantern')
    else:
        for y in range(-32,33,2):
            radius=sqrt(max(49,27**2-y*y))
            flat('ember-'+str(y),disc(radius,12),192+y,mat='emissive_lantern')
        for y in (176,192,208):
            inner=sqrt(35**2-(abs(y-192)-1)**2)
            flat('tropic-'+str(y),band(inner+3.8,inner+.05,64),y)

def zodiac(i):
    from PIL import Image,ImageFont,ImageDraw
    import cv2
    im=Image.new('L',(180,180))
    ImageDraw.Draw(im).text((90,85),chr(0x2648+i),font=ImageFont.truetype('C:/Windows/Fonts/seguisym.ttf',128),anchor='mm',fill=255)
    a=np.array(im)
    x,y,w,h=cv2.boundingRect(a)
    curves,_=cv2.findContours(a,cv2.RETR_LIST,cv2.CHAIN_APPROX_SIMPLE)
    ans=[]
    for contour in curves:
        line=cv2.approxPolyDP(contour,2.1,True)[:,0]
        if len(line)>2:
            pts=(line-[x+w/2,y+h/2])*[10/h,-10/h]
            ans.append(np.round(np.vstack((pts,pts[0])),2).tolist())
    return ans

def graticule(y):
    lines=[]
    for sign in [-1,1]:
        for offset in (-10,-5,0,5,10):
            x=sqrt(15**2-offset**2)
            lines.append([[sign*1.35,y+offset],[round(sign*x,2),y+offset]])
        lines.append([[round(sign*10*cos(t),2),round(y+15*sin(t),2)] for t in np.linspace(-1.4,1.4,14)])
    return lines




