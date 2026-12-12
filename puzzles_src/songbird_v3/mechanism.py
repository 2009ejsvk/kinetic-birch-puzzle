"""A pair of 16T wheels and a two-slot vertical Scotch yoke."""
from stock import *
def drive():
    for k,(u,drv,a,end) in enumerate([(17,'crank',0,22),(-15,'cam',pi/16,-3)]):
        for i in [-1,0,1]:
            add(drv+' arbor '+str(i),box(-16,u-3,end,u+3),flat(27+i*2),drv)
        wheel=gear(16,2,phase=a,backlash=.18,samples=6)&disk(17.74,q=64)
        for j in range(6):
            b=tau*j/6
            wheel-=disk(2.55,9*cos(b),9*sin(b),4)
        add(drv+' wheel',wheel-box(-3.03,-3.03,3.03,3.03),side(-6,u,27),drv,tol=.026)
        for x in [-15,-10]:
            add(drv+' keeper '+str(x),disk(6.2)-box(-3.02,-3.02,3.02,3.02),side(x,u,27),drv)
    # The keyed tail of the cam shaft ends at the outside of the eccentric.
    add('eccentric',disk(9)-box(-3.02,-3.02,3.02,3.02),side(-4,-15,27),'cam')
    for x in [-13,-8,12]:
        panel=box(-26,6,28,12)|beam((17,10),(17,27),7)
        if x<0: panel|=beam((-15,10),(-15,27),7)
        for u in [-15,17]: panel-=disk(4.32,u,27,q=12)
        add('journal '+str(x),panel,side(x),lock=True,tol=.025)
    for x in [10,14]:
        add('thrust '+str(x),disk(6)-box(-3.03,-3.03,3.03,3.03),side(x,17,27),'crank')
    crank=beam((0,0),(0,-13),6)-box(-3.03,-3.03,3.03,3.03)-disk(3.5,0,-13)
    add('wind',crank,side(21,17,27),'crank',slot=1)
    # Two coaxial follower pins share the yoke plane.
    add('throw',disk(2.3,-5,0,q=10),side(-2,-15,27),'cam','walnut',tol=.025)
    add('lever',beam((-13,0),(0,0),6)-box(-3.03,-3.03,3.03,3.03),side(-4,-2,136),'shaft')
    add('wrist',disk(2.3,-13,0,q=10),side(-2,-2,136),'shaft','walnut',tol=.025)
    yoke=box(-17.1,27,-12.9,136)
    for y,r in [(27,5.16),(136,1.2)]:
        yoke|=beam((-15-r,y),(-15+r,y),4.7)
        yoke-=beam((-15-r,y),(-15+r,y),2.38)
    add('reed',yoke,side(-2),'rod',tol=.025)
    for y in [49,59]:
        add('guide '+str(y),box(-10,-21,6,-9)-box(-3.08,-17.18,-.92,-12.82),flat(y),lock=True)
    for i in [-1,0,1]:
        length=44 if i else 30
        add('flight shaft '+str(i),box(-length,-5,length,1),flat(136+i*2),'shaft')
    for s,d in [(-1,'port'),(1,'starboard')]:
        add(d+' key',box(min(s*30,s*50),-5,max(s*30,s*50),1),flat(136),d,'walnut',slot=2+(s>0))
        for x in [32,38,42]:
            add(d+' collar '+str(x),disk(6.4)-box(-3.03,-3.03,3.03,3.03),side(x*s,-2,136),'shaft')
        for x in [34,36]:
            p=oval(-2,132,12,20)-disk(4.32,-2,136,12)
            add(d+' socket '+str(x),p,side(s*x),lock=True,tol=.035)
def arch(roundno):
    for i,(w,h) in enumerate([(48,69),(46,67),(43,64)]):
        p=box(-w+22,-h+22,w-22,h-22).buffer(22,quad_segs=9)
        add('plinth '+str(i),p,flat(1+i*2),mat='walnut' if i==1 else 'birch')
    for s in [-1,1]:
        a=(box(-48,6,48,26)|oval(0,26,48,30,15))-box(-41,5,41,24)-oval(0,24,41,25,14)
        b=(box(-19,6,19,27)|oval(0,27,19,17))-box(-13,5,13,27)-oval(0,27,13,11)
        add('vault '+str(s),a,side(s*18))
        add('gate '+str(s),b,front(45*s))
        for j in range(3):
            # A tracery of stems inside the arched end windows.
            u=45*s
            if j==0:
                p=beam((0,6),(0,36),1.35)
                for k in [-1,1]:
                    for y in [10,21]:
                        p|=beam((0,y),(k*11,y+9),1.22)
                        p|=rotate(oval(k*7,y+6,6,2.8),k*40)
                add('vine '+str(s),p,front(u))
        for i in (range(1,6) if s==1 else []):
            t=i*pi/6
            v=np.array([0,30*cos(t),s*48*sin(t)])
            u=s*48*cos(t)
            add('arc '+str(s)+str(i),box(-17,-2.8,17,2.8),frame([0,25+30*sin(t),-u],v=v))
    add('saddle',box(-19,-23,19,20).buffer(4),flat(55))
    add('crossbar',beam((-49,0),(49,0),5)|box(-8,-19,8,0),flat(61))
    for i in [-1,1]:
        add('bough '+str(i),beam((-50,60),(50,60),3.8),front(3*i))
        # The three claws are slotted over the bough.
        for j in range(-1,2):
            p=beam((-1,66),(6,68),2.3)|beam((-5,65),(0,66),2.3)|beam((-5,65),(-6,60),1.8)
            if j==0:p|=beam((1,66),(14,99),2.6)
            add('claw '+str(i)+str(j),p,side(19*i+4*j))
        add('ankle '+str(i),beam((1,66),(14,99),2.6)|beam((14,94),(14,99),4),side(i*21))
