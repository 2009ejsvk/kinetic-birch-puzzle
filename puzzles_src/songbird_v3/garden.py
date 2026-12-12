from stock import *
def orchard(rnd):
    for s in [-1,1]:
        def flower(c,right,up,id):
            base=frame(c,right,up)
            add('calyx'+id,disk(7),base)
            for i in range(5):
                t=tau*i/5+.5
                m=base@frame([0,0,1.3],[-sin(t),cos(t),0],[-cos(t),-sin(t),-.31])
                add('petal'+id+str(i),plume(11,13),m,engrave=[[[0,-3],[0,-8]]])
            add('pollen'+id,disk(3.6,q=5),base@frame([0,0,3.6]),mat='walnut')
            add('heart'+id,disk(1.8,q=4),base@frame([0,0,5.6]))
        flower([s*40,66,9],[.9,0,-s*.44],[0,1,0],str(s))
        add('twig'+str(s),beam((36*s,60),(58*s,77),2.25)|beam((39*s,61),(59*s,53),1.7),front(-5),lock=True)
        for i,(x,y,ang) in enumerate([(47,57,-24),(54,71,24),(34,61,-65)]):
            m=frame([s*x,y,6],[s*cos(radians(ang)),sin(radians(ang)),.22],[0,1,.3])
            p=Polygon(np.vstack([bez((0,0),(4,9),(15,7),(22,0),n=9),bez((22,0),(14,-7),(6,-8),(0,0),n=9)]))
            add('leaf'+str(s)+str(i),p,m,engrave=[[[1,0],[21,0]]])
        add('bud'+str(s),oval(58*s,78,4,6),front(-7))
