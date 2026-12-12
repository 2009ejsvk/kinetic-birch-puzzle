"""Pierced scrollwork, chapter scale and laser score paths."""
from math import sin,cos,tau,pi
import numpy as np
from shapely import Polygon,unary_union as union,set_precision,box
from shapely.affinity import scale
from .build import curve,scroll,mirror,tube,disk,rim,B,pose,rings

def engrave(p,lines):
    p.setdefault('engrave',[]).extend(np.round(q,1).tolist() for q in lines)

def score_circle(r,c=(0,0),n=56):
    a=np.linspace(0,tau,n+1)
    return c+r*np.array([np.cos(a),np.sin(a)]).T

def chapter():
    lines=[score_circle(i,n=104) for i in (93,94,108,111.8)]
    for i in range(120):
        a=i*tau/120
        lines.append(np.outer([108.3 if i%2==0 else 110,111.6],[sin(a),cos(a)]))
    # Serifed duplex strokes survive laser reduction better than outline fonts.
    strokes={'I':[[[0,-5],[0,5]],[[-1.8,-5],[1.8,-5]],[[-1.8,5],[1.8,5]]],
             'X':[[[-3,5],[3,-5]],[[3,5],[-3,-5]],[[-4,5],[4,5]],[[-4,-5],[4,-5]]],
             'V':[[[-3,5],[0,-5],[3,5]],[[-4,5],[-2,5]],[[2,5],[4,5]]]}
    for i,number in enumerate('XII I II III IV V VI VII VIII IX X XI'.split()):
        a=i*tau/12
        M=np.array([[cos(a),-sin(a)],[sin(a),cos(a)]])
        widths=[4.5 if ch=='I' else 8 for ch in number]
        x=-sum(widths)/2
        for ch,w in zip(number,widths):
            for j,line in enumerate(strokes[ch]):
                for delta in ([-.51,0,.51] if j==0 else [0]):
                    lines.append((np.array(line)+[x+w/2+delta,101])@M)
            x+=w
        a+=pi/12
        M=np.array([[cos(a),-sin(a)],[sin(a),cos(a)]])
        flower=[np.array([[-10,0],[-4,-.8],[1,0],[6,.7],[10,0]])]
        for u in (-1,1):
            for v in (-1,1):
                flower.append(np.array([[1,0],[3,2],[7,3.4],[5,1],[1,0]])*[u,v])
        lines.extend((p+[0,101])@M for p in flower)
    return lines

def enrich(parts,version):
    lookup={p['name']:p for p in parts}
    def attach(name,extra):
        p=lookup[name]
        q=Polygon(p['loops'][0],p['loops'][1:])|extra
        q=q.buffer(.85,quad_segs=3).buffer(-.85,quad_segs=3)
        q=Polygon(q.exterior,[i for i in q.interiors if Polygon(i).area>5])
        p['loops']=rings(set_precision(q.simplify(.14),.01),2)
    engrave(lookup['chapter'],chapter())
    engrave(lookup['crown-2'],[[(x,-5),(x*1.12,0),(x,5)] for x in np.arange(-9,10,2)])
    # Leaf scrolls rise from the curved ribs and disappear under the chapter.
    sprig=union([tube(curve([34,-53],[80,-54],[47,-3],[90,3]),2.5),
                 tube(curve([49,52],[83,44],[49,2],[93,0]),2.7),
                 tube(curve([58,-38],[74,-25],[80,-52],[82,-58]),2.3),
                 scroll([49,-30],15,-.5,2.25),
                 scroll([52,27],15,-.6,2.05),
                 tube(curve([5,73],[26,76],[32,99],[52,87]),2.8),
                 tube(curve([0,-75],[17,-67],[46,-88],[58,-71]),2.9)])
    # Generate the outer scroll on each side as a single welded profile.
    attach('skeleton',mirror(sprig)|disk(29,B,n=72))
    for s in (-1,1):
        lobe=tube(curve([6,30],[24,4],[42,38],[20,49]),2.35)
        curls=union([lobe,scroll([24,29],14,.36,2.35),
                     tube(curve([20,49],[4,63],[20,79],[6,115]),2.35)])
        attach('easel-'+str(s),curls|scale(curls,xfact=-1,origin=(0,0)))
    # Inlaid botanical engraving across the top of the plinth.
    deck=lookup['plinth-deck']
    engrave(deck,[np.array(Polygon(deck['loops'][0]).buffer(-k,join_style='mitre').exterior.coords)
                  for k in (2.,3.)])
    for s in (-1,1):
        for v in (-1,1):
            stem=curve([0,14],[30,46],[67,5],[98,19])
            engrave(deck,[stem*[s,v]])
            for n in [1,6,11,16]:
                x=stem[n]
                for sign in [-1,1]:
                    end=x+[13,sign*10]
                    engrave(deck,[np.vstack([curve(x,x+[3,sign*7],end-[4,0],end)[::3],
                                   curve(end,end-[0,sign*4],x+[9,sign*3],x)[::3]])*[s,v]])
    engrave(lookup['balance-wheel'],[score_circle(22),score_circle(9)])
    engrave(lookup['spring-barrel'],[score_circle(28.1)])
    engrave(lookup['minute-hand'],[score_circle(5.2)])
    if version>=3:
        finish(parts,lookup,attach)


def finish(parts,lookup,attach):
    from .build import P,C,rounded_tab
    def mount(name,q,z,m=None,**kwargs):
        item=dict(name=name,loops=rings(set_precision(q.simplify(.1),.01),2),
                  M=P@pose(0,0,z) if m is None else m,**kwargs)
        parts.append(item)
        return item
    # The lower brackets lap into the top deck behind the case flange.
    leg=union([tube(curve([110,-151],[99,-123],[108,-79],[93,-51]),3.4),
               tube(curve([93,-51],[99,-94],[69,-115],[72,-151]),3.7),
               tube([(72,-151),(110,-151)],3.4),
               tube(curve([71,-151],[74,-112],[107,-152],[104,-96]),2.8),
               tube(curve([102,-150],[70,-137],[102,-127],[92,-86]),2.5),
               disk(7,[93,-52]),scroll([88,-119],14,1,2.35),
               scroll([98,-140],11,.1,2.2)])
    leg=leg.buffer(1).buffer(-1)
    leg=Polygon(leg.exterior,[r for r in leg.interiors if Polygon(r).area>7])
    for s in [-1,1]:
        mount('acanthus-'+str(s),scale(leg,xfact=s,origin=(0,0)),-4)
        mount('acanthus-button-'+str(s),disk(5,[93*s,-52]),-8)
    mount('outer-lip',rim(112.8,2.25,n=104),6)
    mount('inner-lip',rim(94,2.3,n=108),6)
    mount('case-rim',rim(111,7,n=104),-6)
    # Back plate has an annular rebate for the legs.
    mount('back-flange',rim(109,4,n=104)&box(-112,-39,112,112),-4)
    mount('barrel-boss',rim(27.3,3.5,B),-2)
    mount('barrel-eye',disk(9,B),-2)
    mount('barrel-nut',disk(5,B),-4)
    mount('sunburst',disk(3,B),-6,material='emissive_lantern')
    for z in (-4,4):
        p=mount('fluted-winder-'+str(z),rounded_tab(20,10,4,0,135),z)
        engrave(p,[[(i,131),(i*1.08,135),(i,139)] for i in range(-7,8,2)])
    # The spring is an etched Archimedean spiral on the fixed basket.
    t=np.linspace(0,15*tau,512)
    engrave(lookup['skeleton'],[B+(4+t[:,None]*.25)*np.array([np.cos(t),np.sin(t)]).T])



