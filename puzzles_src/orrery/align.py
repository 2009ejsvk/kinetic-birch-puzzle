"""Register to the concept plinth baseline and diameter, independently of the crank."""
import json,sys
from pathlib import Path
import numpy as np
import cv2
from cad_engine.overlay import project

def align(n):
    qa=Path(f'qa/orrery/round{n}')
    ref=Path('docs/stage5_orrery/gpt/03_ortho_4view.png')
    src=cv2.imread(str(ref))
    bp=json.loads(Path('public/puzzles/orrery/blueprint.json').read_text())
    summary={}
    for i,name in enumerate(('front','side')):
        image=src[:627,i*627:(i+1)*627].copy()
        target=((image[:,:,2]>82)&(image[:,:,1]>43)).astype(np.uint8)
        contours,_=cv2.findContours(target,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
        x,y,w,h=cv2.boundingRect(max(contours,key=cv2.contourArea))
        # Only the foot is used for calibration, ignoring the projecting handle.
        a,b,c,d=cv2.boundingRect(target[y+h-22:y+h])
        view=dict(basis=[[0,0,-1] if i else [1,0,0],[0,1,0]],origin=[a+c/2,y+h-1],mm_per_px=302/c)
        mask=project(bp,view,target.shape)>0
        layer=np.zeros_like(image)
        layer[:]=(30,13,4)
        layer[mask]=(248,198,41)
        cv2.imwrite(str(qa/f'overlay_{name}.png'),cv2.addWeighted(image,.5,layer,.5,0))
        summary[name]=dict(reference=str(ref),quadrant=i,opacity=.5,**view,
            contour_count=len(contours),silhouette_iou=float((mask & target).sum()/(mask | target).sum()))
    (qa/'alignment.json').write_text(json.dumps(summary,indent=2))
    print(summary)

if __name__=='__main__':align(int(sys.argv[1]))

