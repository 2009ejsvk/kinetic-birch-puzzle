"""Similarity registration to GPT sheet 03 using the orthographic plinth and baseline."""
from ornament import *
from PIL import Image
import json,sys

def compare(n):
    folder=QA/('round'+str(n))
    ref=cv2.imread(str(REF/'03_ortho_4view.png'))
    measurements={}
    for label,x0,width,camera,span in [('front',0,286,'front_headon',316),('side',768,122.25 if str(n)=="3" else 150,'left',273)]:
        region=ref[:480,x0:x0+768].copy()
        # Bottom lip endpoints on the calibrated baseline, constrained to the lower band.
        mask=cv2.inRange(region,(0,48,84),(255,255,255))
        mask[:435]=0
        c,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
        x,y,w,h=cv2.boundingRect(max(c,key=cv2.contourArea))
        scale=w/width
        factor=scale*span/1024
        source=cv2.imread(str(folder/(camera+'.png')))
        if label=='side':source=cv2.flip(source,1)
        T=np.array([[factor,0,x+w/2-512*factor],[0,factor,y+h-117*scale-512*factor]])
        mapped=cv2.warpAffine(source,T,(768,480),borderValue=(36,16,9))
        img=cv2.addWeighted(region,.5,mapped,.5,0)
        cv2.imwrite(str(folder/f'overlay_{label}.png'),img)
        measurements[label]=dict(alpha=.5,px_per_mm=scale,reference='docs/stage3_concepts/gpt/03_ortho_4view.png',lip=[x,y,w,h],transform=T.tolist())
    (folder/'alignment.json').write_text(json.dumps(measurements,indent=2))
    print(measurements)
if __name__=='__main__':compare(sys.argv[1])
