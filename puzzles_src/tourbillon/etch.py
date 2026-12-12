"""Score the front chart and add a separate low-power SVG engraving layer."""
import re
from xml.etree import ElementTree
import numpy as np
import cv2

def apply(bp,pub,laser):
    path=pub/'contact.png'
    atlas=cv2.imread(str(path))
    tree=ElementTree.parse(laser)
    score=[]
    for el in tree.getroot().findall('{*}path'):
        if not el.attrib['id'].startswith('cut-'):
            continue
        i=int(el.attrib['id'].split('-')[1])
        p=bp['parts'][i]
        if not p['engrave']:
            continue
        points=np.array(p['loops'][0])
        first=el.attrib['d'].split('Z')[0][1:]
        placed=np.array([[float(v) for v in s.split(',')] for s in first.split('L')])
        # These engraved pieces are nested without in-plane rotation.
        assert not (p.get('insert') or {}).get('sheetRot')
        shift=placed.min(0)-(points*[1,-1]).min(0)
        x,y,w,h,low,pitch=p['uvChart']
        tile=atlas[y:y+h,x+w+2:x+2*w+2]
        mask=np.zeros((h,w),np.uint8)
        svg=[]
        for line in p['engrave']:
            uv=np.int32(np.rint((np.array(line)-low)/pitch))
            cv2.polylines(mask,[uv],False,255,2 if p['name']=='chapter' else 1,cv2.LINE_AA)
            svg.append('M'+'L'.join(f'{a:.3f},{b:.3f}' for a,b in np.array(line)*[1,-1]+shift))
        tile[:,:,1]=np.minimum(tile[:,:,1],255-mask)
        tile[:,:,2]=np.minimum(tile[:,:,2],255-np.uint8(mask*.68))
        score.append(f'<path id="engrave-{i}" d="{"".join(svg)}"/>')
    cv2.imwrite(str(path),atlas)
    text=laser.read_text()
    if 'id="engrave-' not in text:
        layer='<g id="etch" stroke="#2452bb" stroke-width=".11">'+''.join(score)+'</g>'
        laser.write_text(text.replace('</svg>',layer+'</svg>'),encoding='utf-8')

