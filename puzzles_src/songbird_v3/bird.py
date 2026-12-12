from stock import *
def crown():
    # Crown envelope from the front orthographic proof. Pixel origin at the crest.
    im=cv2.imread(str(root/'docs/stage1_v2_concepts/gpt/03_ortho_4view.png'))
    b,g,r=cv2.split(im[6:60,1047:1197].astype(float))
    mask=np.uint8((r>98)&(r-b>17))*255
    contours,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
    xy=cv2.approxPolyDP(max(contours,key=cv2.contourArea),1.45,True)[:,0,:]
    p=Polygon((xy-[75,53])*[.252,-.42]).buffer(0).convex_hull
    return largest((p & box(-17,0,17,19)) - oval(16,-2,13,8) - oval(-16,-2,13,8))
def ribcage():
    # Elliptic sections follow the belly and flatten progressively at the rump.
    for i,(u,y,w,h) in enumerate([(-50,139,22,28),(-40,134,33,36),(-28,131,39,40),(-12,130,42,42),(5,129,42,41),(21,129,39,38),(36,129,33,32),(49,129,25,24),(59,130,15,15)]):
        p=oval(0,y,w,h,13)-oval(0,y,w-5.25,h-5.25,13)
        add('hoop '+str(i),p,front(u))
    for x in [-19,0,19]:
        a=abs(x)/19
        p=oval(3,130,60-6*a,41-4*a,15)-oval(3,130,54.8-6*a,35.8-4*a,15)
        add('keel '+str(x),p,side(x))
    for s in [-1,1]:
        add('cheek rail '+str(s),beam((-28,126),(25,126),2.5),side(38*s))
        add('neck post '+str(s),beam((-40,146),(-21,179),6),side(11*s))
def plumage(roundno):
    # Tangent planes on offset elliptical breast forms. A feather is wider near its rounded tip.
    for row,(y,r,depth,h,n,a,tilt) in enumerate([(147,40,53,30,9,1.31,.12),(158,36,49,26,8,1.38,.44),(168,31,43,23,7,1.33,.64),(174,24,38,19,7,1.44,.65)]):
        for i,t in enumerate(np.linspace(-a,a,n)):
            u=depth*cos(t) if row==0 else depth*cos(t)+(3 if row==1 else (6 if row==2 else 8))
            norm=np.array([sin(t),0,cos(t)])
            tangent=[r*cos(t),0,-depth*sin(t)]
            w=r*2*a/(n-1)*1.47
            m=frame([r*sin(t),y-3*sin(t)**2,u],tangent,np.array([0,1,0])-tilt*norm)
            add('bib%d.%d'%(row,i),plume(w,h-4*sin(t)**2,3*sin(t)),m)
    # Imbricated mantle along the back.
    for j,(u,y,w,fall) in enumerate([(32,155,20,.43),(15,164,25,.41),(-2,170,28,.36),(-17,175,24,.29)]):
        for i,t in enumerate(np.linspace(-1,1,5)):
            pos=[t*w,y-t*t*9,-u]
            m=frame(pos,[1,-.52*t,0],[-.25*t,fall,1])
            add('back%d.%d'%(j,i),plume(.76*w,29,t*2),m)
    for s in [-1,1]:
        add('saddle quill '+str(s),plume(17,39,2*s),frame([s*10,164,-23],[1,-s*.32,0],[0,.44,1]))
def head(roundno):
    add('median',oval(-22,175,23,22)|beam((-31,174),(-18,156),9),side(0))
    for i,(u,w,cy,h) in enumerate([(-36,15,175,17),(-25,21,175,21),(-13,19,175,18),(-6,14,175,14)]):
        add('dome '+str(i),oval(0,cy,w,h),front(u))
    for s in [-1,1]:
        add('temple '+str(s),oval(-21,175,18,17),side(17*s))
        # Set eyes into oblique facial planes, sharing the base shell with throat feathers.
        m=frame([s*12.7,176.8,37.3],[.69,0,-s*.724])
        def layer(n,p,d,mat='birch',etch=()):
            a=m.copy();a[:3,3]+=d*m[:3,2];add(n+str(s),p,a,mat=mat,engrave=etch)
        layer('mask',oval(0,0,12.4,13),0)
        layer('orbit',disk(8.1),2)
        layer('iris',disk(5.65,q=10),4,'walnut')
        layer('glint',disk(1.25,-1.6,2),6)
        for i in range(3):
            u=31-9*i
            add('ruff%d.%d'%(s,i),plume(13,21,5*s),frame([s*(18+i*1.4),179-2*i,u],[.34,0,-s],[-s*.17,1,.34]))
        arc=Polygon(np.vstack([bez((-10,8),(-5,17),(12,16),(17,0)),bez((17,0),(6,7),(3,12),(-10,8))])).buffer(0)
        layer('brow',scale(arc,s,1,origin=(0,0)),4)
        add('sweep '+str(s),rotate(plume(15,33,2),60,origin=(0,0)),side(21*s,-31,187))
    add('forehead',crown(),frame([0,181.6,44.3],v=(0,.78,-.63)),lock=True)
    for i,t in enumerate(np.linspace(-1,1,5)):
        m=frame([t*12,196.4-4.4*t*t,34],[1,-.55*t,0],[-.22*t,.18,1])
        add('cap'+str(i),plume(14,33,t*4),m)
    # Closed mandibles with progressively shorter side laminations.
    for i in range(-3,4):
        w=abs(i)
        p=Polygon(np.vstack([bez((-40,171+w*.28),(-46,169+w*.72),(-56+w*3,173),(-64+w*4,175)),bez((-64+w*4,175),(-55+w*4,177),(-46,181-w*.45),(-40,180-w*.54))])).buffer(0)
        add('bill '+str(i),p,side(i*2))
    add('culmen',Polygon([(-8,0),(-6,7),(0,19),(6,7),(8,0)]),frame((0,180.2,44),v=[0,-.27,1]),lock=True)
    for s in [-1,1]:
        for i in range(4):
            m=frame([s*(34+2.5*i),161-11*i,27-i*1.1],[.88,0,-s*.43],[-s*(.73-.19*i),1,0])
            add('epaulet%d.%d'%(s,i),plume(18,29+i*1.48,3*s),m)
        add('shoulder '+str(s),plume(13,30,4*s),frame([s*39,156,22],[.88,0,-s*.53],[-s*.6,1,.09]))
        # Sweep the side of the skull in a broad curve, covering the transverse frame ends.
        p=Polygon(np.vstack([bez((-33,183),(-26,204),(-4,194),(1,175)),bez((1,175),(-14,176),(-16,192),(-33,183))])).buffer(0)
        add('crown sweep '+str(s),translate(scale(p,1,.80,origin=(0,175)),0,-2),side(s*23))
    for i in [-1,0,1]:
        add('nape'+str(i),plume(17,24,2*i),frame([i*10,191-3*abs(i),7],[1,0,i*.47],[0,1,.45]))
def flight(roundno):
    for s,d in [(-1,'port'),(1,'starboard')]:
        def wing(n,p,x,etch=()):
            p-=box(-3.04,-3.04,3.04,3.04)
            if s<0:
                p=scale(p,-1,1,origin=(0,0))
                etch=[np.array(v)*[-1,1] for v in etch]
            add(d+n,p,frame([s*x,136,2],[0,0,-s]),d,engrave=etch)
        for h in [-1,1]:
            add(d+' key lip '+str(h),box(min(s*44,s*50),-5,max(s*44,s*50),1),flat(136+h*2),d,'walnut')
        # Build scalloped planforms as the envelope of swept individual flight feathers.
        def fan(lengths,r,base):
            group=[disk(base)];veins=[]
            for i,l in enumerate(lengths):
                a=pi*(.025-.065*i)
                tip=[l*cos(a),l*sin(a)]
                quill=beam((0,0),tip,r-i*.15)
                group.append(quill)
                veins.append(bez([cos(a)*(base-2),sin(a)*(base-2)],[tip[0]*.59,tip[1]*.6-2],tip,n=4))
            return unary_union(group),veins
        for i,(lengths,r,b) in enumerate([([74,72,65,57,49,39,30,24],8.2,16),([48,45,42,39,36,32,27,22],6.5,17),([27,26,24,21,19,17],5.8,15)]):
            p,v=fan(lengths,r,b)
            # The primaries taper behind the shorter secondary feathers.
            if i==0:
                p=p & box(-17,-38,84,15)
            wing(' covert '+str(i),p,45+i*2,v)
    # Raised tail fan, root seated across the rear hoops.
    for j in range(-3,4):
        m=frame([j*3,131-abs(j)*1.45,-50],[1,j*.05,j*.13],[-j*.10,-.89+j*.043,1])
        h=86-abs(j)*4
        add('tail '+str(j),plume(14,h),m,engrave=[[[0,-3],[0,-h+3]]])
