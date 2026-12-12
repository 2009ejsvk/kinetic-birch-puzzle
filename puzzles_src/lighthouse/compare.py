"""Register true orthographic CAD projections to the measured concept bounds."""
import json,cv2,sys
import numpy as np
from cad_engine.overlay import project
from .build import QA, ORTHO, TARGET, calibration

def compare(n):
    folder=QA/f'round{n}'
    bp=json.loads(((TARGET if n==3 else folder)/'blueprint.json').read_bytes())
    img=cv2.imread(str(ORTHO))
    h,w=img.shape[:2]
    metrics={}
    for j,landmark in enumerate(calibration()):
        ref=img[:h//2,j*w//2:(j+1)*w//2]
        x,y,dx,dy=landmark['bounds']
        view=dict(basis=[[1-j,0,j],[0,1,0]],origin=[x+dx/2,y+dy],mm_per_px=235/dy)
        mask=project(bp,view,ref.shape[:2])>0
        target=(ref[:,:,2]>108)
        proof=ref.copy()
        proof[mask]=(199,176,30)
        name=['front','side'][j]
        cv2.imwrite(str(folder/f'overlay_{name}.png'),cv2.addWeighted(ref,.5,proof,.5,0))
        metrics[name]={**view,'opacity':.5,'reference':str(ORTHO),'quadrant':j,'silhouette_iou':np.sum(mask&target)/np.sum(mask|target)}
    print(metrics)
    (folder/'alignment.json').write_text(json.dumps(metrics,indent=2))

if __name__=='__main__':compare(int(sys.argv[1]))
