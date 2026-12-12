"""Pixel registration of actual laser stock against the approved front and side views."""
from pathlib import Path
import cv2,json,numpy as np
from cad_engine.overlay import project
from .build import qa,public

def overlay(n):
    folder=qa/f'round{n}'
    bp=json.loads(((public if n==3 else folder)/'blueprint.json').read_text())
    image='docs/stage1_v2_concepts/gpt/03_ortho_4view.png'
    reference=cv2.imread(image)
    result={}
    # Orthographic scale is locked to 205 mm nominal total height and the
    # baseline of the plinth. No local rescaling or contour deformation.
    for name,x,origin,u in [('side',143,405,[0,0,-1]),('front',858,1122,[1,0,0])]:
        ref=reference[:510,x:x+524].copy()
        grey=cv2.cvtColor(ref,cv2.COLOR_BGR2GRAY)
        _,mask=cv2.threshold(grey,59,255,cv2.THRESH_BINARY)
        contours,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
        pts=np.concatenate([c for c in contours if cv2.contourArea(c)>45])
        _,y0,_,h=cv2.boundingRect(pts)
        view=dict(basis=[u,[0,1,0]],origin=[origin-x,y0+h],mm_per_px=205/h)
        actual=project(bp,view,grey.shape)
        target=mask>0;cad=actual>0
        iou=(target & cad).sum()/(target | cad).sum()
        # Teal = compiled solid. Amber = reference only. Pale marks overlap.
        plate=np.full_like(ref,(29,24,23))
        plate[cad]=(247,220,48)
        out=cv2.addWeighted(ref,.5,plate,.5,0)
        cv2.imwrite(str(folder/f'overlay_{name}.png'),out)
        result[name]=dict(source=image,opacity=.5,projection=view,crop=[x,0,524,510],
                        target_height_px=h,reference_threshold=59,registration_iou=float(iou))
    (folder/'alignment.json').write_text(json.dumps(result,indent=2))
    print(result)
if __name__=='__main__':
    overlay(2);overlay(3)
