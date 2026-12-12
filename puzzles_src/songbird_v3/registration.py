"""Register the compiled model to exterior contours. No nonuniform rescaling."""
from stock import *
from cad_engine.overlay import project
from itertools import product
def bounds(bp):
    pts=[]
    for p in bp['parts']:
        ring=np.array(p['loops'][0]);m=np.array(p['M'])
        pts.extend(np.array(list(product(*zip(ring.min(0),ring.max(0)),[-1,1],[1])))@m.T)
    return np.array(pts)[:,:3]
def register(dest,bp,view,kind,sheet):
    path=root/'docs/stage1_v2_concepts'/kind/('03_ortho_4view.png' if sheet==3 else '02_front_and_hero_proof.png')
    img=cv2.imread(str(path));h,w=img.shape[:2]
    right=(view=='front')==(sheet==3)
    crop=img[:h//2 if sheet==3 else h,w//2 if right else 0:w if right else w//2].copy()
    b,g,r=cv2.split(crop.astype(float))
    # Threshold against the neutral orthographic ground. Exclude cast shadows below the plinth.
    mask=np.uint8((r>93)&(r-b>19)&(g>54))*255
    if sheet==3 and kind=='nb3':mask[int(.935*len(mask)):]=0
    mask=cv2.morphologyEx(mask,cv2.MORPH_CLOSE,np.ones((5,5),np.uint8))
    cs,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
    cs=sorted(cs,key=cv2.contourArea,reverse=True)
    if sheet==2 and kind=='gpt':
        y=10;X=360;H=960;factor=H/138
    elif sheet==2:
        x,y,W,H=cv2.boundingRect(cs[0]);X=x+W/2;factor=H/197
    else:
        extent=np.concatenate([c for c in cs if cv2.contourArea(c)>400])
        x,y,W,H=cv2.boundingRect(extent)
        # Plinth center is the horizontal datum, independent of the tail.
        low=np.where(mask[y+int(.934*H):y+int(.967*H)])[1]
        X=(low.min()+low.max())*.5 if len(low) else x+W/2
        factor=H/197
    basis=np.array([[1,0,0],[0,1,0]] if view=='front' else [[0,0,-1],[0,1,0]])
    origin=np.array([X,y+factor*197])
    cad=project(bp,dict(basis=basis,mm_per_px=1/factor,origin=origin),mask.shape)
    corners=bounds(bp)
    focus=.5*(corners.min(0)+corners.max(0))
    span=2*np.max(np.abs((corners-focus)@basis.T))*1.13
    # Blender renders use the same box-corner fit as these two basis matrices.
    name='front_headon' if view=='front' else 'right'
    render=cv2.imread(str(dest/(name+'.png')))
    px=span/render.shape[0]*factor
    offset=origin+(basis@focus)*[factor,-factor]-np.array(render.shape[:2])*.5*px
    overlay=cv2.warpAffine(render,np.array([[px,0,offset[0]],[0,px,offset[1]]]),mask.shape[::-1])
    mix=cv2.addWeighted(crop,.5,overlay,.5,0)
    target=crop.copy();target[cad>0]=mix[cad>0]
    outlines,_=cv2.findContours(cad,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
    cv2.drawContours(target,outlines,-1,(151,169,45),1,cv2.LINE_AA)
    fit=float(np.count_nonzero(mask&cad)/np.count_nonzero(mask|cad))
    return target,dict(reference=str(path.relative_to(root)),opacity=.5,origin=origin.tolist(),mm_per_px=float(1/factor),silhouette_iou=round(fit,5),contour_box=cv2.boundingRect(cs[0]),registered_height=H)
def run(n):
    dest=qa/('round'+str(n))
    bp=json.loads((dest/'blueprint.json').read_text())
    result={}
    for view in ['front','side']:
        panels=[];result[view]=[]
        for k in ['gpt','nb3']:
            for sheet in ([3,2] if view=='front' else [3]):
                im,metrics=register(dest,bp,view,k,sheet)
                result[view].append(metrics)
                # For 02 the proof is a close-up. Its right half is perspective and not used as an ortho.
                if sheet==2:im=im[:int(im.shape[0]*(.895 if k=='gpt' else 1.0))]
                panels.append(cv2.resize(im,(round(830*im.shape[1]/im.shape[0]),830),interpolation=cv2.INTER_AREA))
        cv2.imwrite(str(dest/('overlay_'+view+'.png')),np.hstack(panels))
    print(n,result);dump(dest/'alignment.json',result)
if __name__=='__main__':
    for n in sys.argv[1:]:run(n)
