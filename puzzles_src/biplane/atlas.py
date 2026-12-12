"""CPU voxel baker. Face tiles are unflipped rows, back then front."""
from model import *
import cv2
from PIL import Image
from numba import njit
@njit(cache=False)
def illuminate(pts,normal,rays,grid):
    out=np.zeros(len(pts),np.float32)
    for i in range(len(pts)):
        x,y,z=pts[i]+normal*1.48
        for dx,dy,dz in rays:
            for distance in (.5,1.3,2.25,3.5,5.,7.,10.,14.,19.):
                a,b,c=int(x+dx*distance+.5),int(y+dy*distance+.5),int(z+dz*distance+.5)
                if grid[a,b,c]:
                    out[i]+=1/(1+.075*distance)
                    break
    return out/len(rays)
def mask(p):
    x,y,w,h,lo,pitch=p['uvChart']
    im=np.zeros((h,w),np.uint8)
    cv2.fillPoly(im,[np.rint((np.array(l)-lo)/pitch*16).astype(np.int32) for l in p['loops']],1,shift=4)
    v,u=np.where(im)
    M=np.array(p['M'])
    pts=(np.c_[u,v]*pitch+lo)@M[:3,:2].T+M[:3,3]
    return im,u,v,pts
def layout(cfg):
    W=4096
    pitch=cfg['atlas']['pitch']
    todo=[]
    for p in cfg['parts']:
        xy=np.array(p['loops'][0])
        lo=np.floor(xy.min(axis=0)-1)
        w,h=np.ceil((xy.max(axis=0)+1-lo)/pitch).astype(int)+1
        todo.append((int(w),int(h),lo.astype(int).tolist(),p))
    x=y=row=0
    for w,h,lo,p in sorted(todo,key=lambda a:(-a[1],-a[0])):
        if x+2*w+2>W:x=0;y+=row;row=0
        p['uvChart']=[x,y,w,h,lo,pitch]
        row=max(row,h)
        x+=2*w+2
    cfg['atlas']['size']=[W,2**ceil(log2(y+row))]
    return cfg
def bake(cfg,folder):
    layout(cfg)
    W,h=cfg['atlas']['size']
    atlas=np.zeros((h,W,3),np.uint8)
    cell=.75
    offset=np.array([195.,32.,218.])
    grid=np.zeros((520,340,480),np.uint8)
    for p in cfg['parts']:
        im,u,v,pts=mask(p)
        normal=np.array(p['M'])[:3,2]
        for dz in [-.93,-.45,0,.45,.93]:
            ijk=np.rint((pts+offset+dz*normal)/cell).astype(int)
            grid[tuple(ijk.T)]=1
    j=np.arange(16)
    a=j*pi*(3-sqrt(5))
    z=np.sqrt((j+.5)/16);r=np.sqrt(1-z*z)
    for p in cfg['parts']:
        x,y,w,h,lo,pitch=p['uvChart']
        im,u,v,pts=mask(p)
        edge=np.clip((cv2.distanceTransform(im,cv2.DIST_L2,5)-.46)*pitch/.96,0,1)
        R=np.array(p['M'])[:3,:3]
        for front,sg in enumerate([-1,1]):
            rays=np.c_[r*np.cos(a),r*np.sin(a),z*sg]@R.T
            heat=illuminate((pts+offset)/cell,sg*R[:,2]/cell,rays/cell,grid)
            oc=np.zeros_like(edge)
            oc[v,u]=heat
            oc=cv2.GaussianBlur(oc,(3,3),.7)
            xx=x+front*(w+2)
            atlas[y:y+h,xx:xx+w,0]=np.rint(255*(1-.77*oc))
            atlas[y:y+h,xx:xx+w,1]=np.rint(255*edge)
    Image.fromarray(atlas).save(folder/'contact.png')
    (folder/'blueprint.json').write_bytes(json.dumps(cfg,separators=(',',':')).encode())
    print('atlas',cfg['atlas'],(folder/'blueprint.json').stat().st_size)
if __name__=='__main__':
    cfg,_=build(2)
    bake(cfg,QA/'round2')
