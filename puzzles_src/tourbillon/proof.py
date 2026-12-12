"""Build from project root with python -B -m puzzles_src.tourbillon.proof 3."""
import json
from pathlib import Path
import cv2
import numpy as np
from cad_engine.compiler import compile_puzzle
from .build import build
QA=Path('qa/tourbillon')
SOURCE=Path('docs/stage7_tourbillon/gpt/03_ortho_4view.png')

def concepts(qa):
    img=cv2.imread(str(SOURCE))
    h,w=np.array(img.shape[:2])//2
    result={}
    for i,name in enumerate(['front','side']):
        panel=img[0:h,i*w:(i+1)*w]
        path=qa/(name+'_reference.png')
        cv2.imwrite(str(path),panel)
        # Uniform dark background, select the main connected silhouette.
        gray=cv2.cvtColor(panel,cv2.COLOR_BGR2GRAY)
        mask=cv2.morphologyEx(np.uint8(gray>59)*255,cv2.MORPH_CLOSE,np.ones((5,5),np.uint8))
        contours,_=cv2.findContours(mask,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
        hull=max(contours,key=cv2.contourArea)
        x,y,bw,bh=cv2.boundingRect(hull)
        pitch=(154+.96*162)/bh
        (qa/(name+'_contour.json')).write_text(json.dumps(dict(bounds=[x,y,bw,bh],
            mm_per_px=pitch,outline=cv2.approxPolyDP(hull,1.2,True)[:,0,:].tolist())))
        result[name]=dict(path=path,origin=[x+bw/2,y+bh],mm_per_px=pitch,
                          basis=[[0,0,-1] if i else [1,0,0],[0,1,0]],source=str(SOURCE))
    return result

if __name__=='__main__':
    import sys
    n=int(sys.argv[1])
    bp=compile_puzzle(build(n),notch=True,qa_dir=QA/f'round{n}',concepts=concepts if n>=2 else None)


    # Read back the actual PNG dimensions. Some shared baker versions reuse y
    # when populating the chart pixels after computing the packing height.
    pub=Path('public/puzzles/tourbillon')
    actual=list(cv2.imread(str(pub/'contact.png')).shape[1::-1])
    if actual != bp['atlas']['size']:
        bp['atlas']['size']=actual
        (pub/'blueprint.json').write_text(json.dumps(bp,separators=(',',':')),encoding='utf-8')
    print('atlas',actual,'bytes',(pub/'blueprint.json').stat().st_size)
    from .etch import apply
    apply(bp,pub,Path('output/laser_sheets/tourbillon.svg'))
