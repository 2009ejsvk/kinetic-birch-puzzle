from cad_engine.primitives import *
import manifold3d as mf
def cog():
    return (gear(16,2,phase=pi/16,samples=5,backlash=.04) & circle(17.45,n=128)).simplify(.02)
def evaluate():
    a=mf.CrossSection(rings(cog()),mf.FillRule.EvenOdd).extrude(2).translate([0,0,15])
    for tip in [14,14.35,14.6,14.9,15.1,15.3]:
        pin=mf.Manifold.cube((2,5,4)).translate([-1,tip,14])
        for bias in [0,.4,-.4]:
            gaps=[]
            for phi in np.linspace(-18,18,73):
                p=pin.rotate([0,-phi+bias,0])
                q=a.rotate([0,0,phi])
                gaps.append(round(p.min_gap(q,1) if (p^q).volume()<1e-7 else -(p^q).volume(),4))
            print(tip,bias,min(gaps),gaps[::10])
if __name__=='__main__': evaluate()
