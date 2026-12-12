"""Two-face sheet rasterization, directional visibility and laser nesting."""
import json,math
from itertools import combinations
import numpy as np
from PIL import Image
import cv2
from ornament import ROOT,QA,PUBLIC,Polygon,box,A

def atlas(bp,path):
    charts=[]
    for p in bp['parts']:
        pitch=.24 if p['role']=='player' else .48
        xy=np.array(p['loops'][0])
        lo=np.floor(xy.min(0)-1)
        w,h=np.ceil((xy.max(0)+1-lo)/pitch).astype(int)+1
        charts.append((int(w),int(h),lo.tolist(),pitch,p))
    W=3072
    x=y=hmax=0
    for w,h,lo,pitch,p in sorted(charts,key=lambda x:-x[1]):
        if x+2*w+2>W:
            y+=hmax;x=hmax=0
        p['uvChart']=[x,y,w,h,lo,pitch]
        hmax=max(h,hmax);x+=2*w+2
    H=y+hmax
    image=np.zeros((H,W,3),np.uint8)
    cell=.72
    origin=np.array([-175,-32,-111])
    vol=np.zeros((490,425,310),np.uint8)
    def sample(p):
        x,y,w,h,lo,pitch=p['uvChart']
        mask=np.zeros((h,w),np.uint8)
        cv2.fillPoly(mask,[np.rint((np.array(l)-lo)/pitch).astype(np.int32) for l in p['loops']],1)
        v,u=np.nonzero(mask)
        M=np.array(p['M'])
        q=(np.column_stack((u,v))*pitch+lo)@M[:3,:2].T+M[:3,3]
        return q,M[:3,:3],u,v,mask
    for p in bp['parts']:
        q,R,_,_,_=sample(p)
        for z in np.linspace(-.96,.96,5):
            ids=np.rint((q+R[:,2]*z-origin)/cell).astype(int)
            vol[tuple(ids.T)]=2 if p['material']=='emissive_lantern' else 1
    strides=np.array(vol.strides)
    vox=vol.ravel()
    for p in bp['parts']:
        x,y,w,h,lo,pitch=p['uvChart']
        q,R,u,v,mask=sample(p)
        edge=cv2.distanceTransform(mask,cv2.DIST_L2,5)
        for side,sign in enumerate([-1,1]):
            offset=x+side*(w+2)
            tile=image[y:y+h,offset:offset+w]
            n=R[:,2]*sign
            start=np.rint((q+1.62*n-origin)/cell).astype(int)@strides
            ao=np.zeros(len(q),np.float32)
            glow=ao.copy()
            for j in range(16):
                t=j*math.pi*(3-math.sqrt(5))
                c=math.sqrt((j+.5)/16)
                s=math.sqrt(1-c*c)
                d=R@np.array([s*math.cos(t),s*math.sin(t),c*sign])
                seen=np.zeros(len(q),bool)
                for r in (.7,1.55,2.55,3.7,5.1,6.8,8.6,11,14,18,23):
                    first=vox[start+np.rint(d*r/cell).astype(int)@strides]
                    hit=(first!=0)&(~seen)
                    ao+=hit*math.exp(-r/13)/16
                    glow+=(hit&(first==2))*math.exp(-r/19)/16
                    seen|=hit
            for light in bp['theme']['lanternLights']:
                delta=light['pos']-q-n
                dist=np.sqrt(np.sum(delta*delta,axis=1))
                cosine=np.clip(delta@n/(dist+.001),0,1)
                glow+=.27*(.28+.72*cosine)*np.maximum(0,1-dist/light['distance'])**2*(1-ao)
            if p['material']=='emissive_lantern':glow.fill(1)
            tile[v,u,0]=np.rint(255*(1-.74*ao))
            tile[:,:,1]=np.rint(255*np.clip((edge-.43)*pitch/.84,0,1))
            # The runtime uses vector lines on +Z. Engrave the other face into the burn field.
            if sign<0 and p['engrave']:
                soot=np.zeros((h,w),np.uint8)
                strokes=[np.rint((np.array(l)-lo)*16/pitch).astype(np.int32) for l in p['engrave']]
                cv2.polylines(soot,strokes,False,255,2 if pitch<.3 else 1,cv2.LINE_AA,4)
                tile[:,:,1]=np.minimum(tile[:,:,1],255-soot)
            tile[v,u,2]=np.rint(255*np.minimum(glow,1))
            for ch in (0,2):
                pad=cv2.dilate(tile[:,:,ch],np.ones((3,3),np.uint8))
                tile[:,:,ch][mask==0]=pad[mask==0]
    Image.fromarray(image).save(path)
    bp['atlas']=dict(image=path.name,size=[W,H],pitch=.48)

def nest(bp,dest):
    # Tray positions are bounding-box centers measured from the top left.
    pack=[];pieces=[]
    for p in bp['parts']:
        poly=Polygon(p['loops'][0],p['loops'][1:])
        pieces.append((p,poly))
    def layout(items,width,y0):
        x=2;y=y0;row=0
        for p,poly in sorted(items,key=lambda v:v[1].bounds[1]-v[1].bounds[3]):
            a,b,c,d=poly.bounds
            if x+c-a+2>width:
                y+=row+3;row=0;x=2
            pack.append((p,poly,x-a,y-b))
            row=max(row,d-b);x+=c-a+3
        return math.ceil(y+row+2)
    h=layout([q for q in pieces if q[0]['role']=='player'],325,2)
    for p,poly,x,y in pack:
        p['insert']['sheetPos']=[round(x+(poly.bounds[0]+poly.bounds[2])/2,3),round(h-y-(poly.bounds[1]+poly.bounds[3])/2,3)]
    bp['sheet']=dict(width=325,height=h,svg='laser_sheets/theatre.svg')
    H=layout([q for q in pieces if q[0]['role']=='static'],890,h+3)
    svg=[f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 890 {H}" width="890mm" height="{H}mm" fill="none" stroke-width=".08">']
    for p,poly,x,y in pack:
        top=h if p['role']=='player' else H+h+3
        def path(l):
            return 'M'+'L'.join(f'{x+u:.3f},{top-y-v:.3f}' for u,v in l)
        if p['engrave']:
            svg.append(f'<g id="ink-{p["name"]}" stroke="#244afe">')
            for i,l in enumerate(p['engrave']):
                svg.append(f'<path id="engrave-{p["name"]}-{i}" d="{path(l)}"/>')
            svg.append('</g>')
        d=''.join(path(l[:-1])+'Z' for l in p['loops'])
        svg.append(f'<path id="cut-{p["name"]}" stroke="#ed1000" d="{d}"/>')
    dest.write_text('\n'.join(svg+['</svg>']))

def compile_art(bp,out,stage):
    nest(bp,out/'theatre.svg')
    atlas(bp,out/'contact.png')
    blob=json.dumps(bp,separators=(',',':'))
    print('compiled bytes',len(blob),'parts',len(bp['parts']),bp['atlas'],flush=True)
    if stage==3:
        assert len(blob)<200000
        (PUBLIC/'blueprint.json').write_text(blob)
        (PUBLIC/'contact.png').write_bytes((out/'contact.png').read_bytes())
        (ROOT/'output/laser_sheets/theatre.svg').write_bytes((out/'theatre.svg').read_bytes())
