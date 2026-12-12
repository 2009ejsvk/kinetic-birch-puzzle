from model import *
import cv2
from PIL import Image
import sys
def meshdata(c,folder):
    out=[]
    for p in c['parts']:
        a=solid(dict(p,M=np.eye(4))).to_mesh()
        out.append([a.vert_properties[:,:3].tolist(),a.tri_verts.tolist()])
    (folder/'meshes.json').write_text(json.dumps(out,separators=(',',':')))
    return out
def anchors():
    ref=cv2.imread(str(ROOT/'docs/stage2_concepts/gpt/03_ortho_4view.png'))
    # Separate light varnish from the red studio backdrop in the upper wing ROIs.
    crop=ref[35:85,800:1520]
    mask=((crop[:,:,1]>104)&(crop[:,:,2]>167)).astype('uint8')
    contours,_=cv2.findContours(cv2.morphologyEx(mask,cv2.MORPH_CLOSE,np.ones((5,5),np.uint8)),cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
    x,y,w,h=cv2.boundingRect(max(contours,key=cv2.contourArea))
    crop=ref[38:270,95:733]
    mask=((crop[:,:,1]>115)&(crop[:,:,2]>172)).astype('uint8')
    coords=cv2.findNonZero(cv2.morphologyEx(mask,cv2.MORPH_OPEN,np.ones((3,3),np.uint8)))
    x2,y2,w2,h2=cv2.boundingRect(coords)
    return ref,dict(front=[800+x+w/2,178,w/320],side=[95+x2+108*w2/288,181,w2/288])
def overlay(c,folder,cycles=False):
    ref,cal=anchors()
    (folder/'registration.json').write_text(json.dumps(cal,indent=2))
    for key in ['front','side']:
        x,y,ppm=cal[key]
        img=ref[:489,768:,:].copy() if key=='front' else ref[:489,:768,:].copy()
        x-=768*(key=='front')
        if cycles:
            render=cv2.imread(str(folder/('front_headon_matte.png' if key=='front' else 'left_matte.png')),cv2.IMREAD_UNCHANGED)
            cam=json.loads((folder/'cameras.json').read_text())['front_headon' if key=='front' else 'left']
            ratio=ppm*cam['scale']/len(render)
            mat=np.array([[ratio,0,x-ratio*cam['anchor'][0]],[0,ratio,y-ratio*cam['anchor'][1]]])
            projected=cv2.warpAffine(render,mat,(768,489))
            alpha=(projected[:,:,3:]/510)
            result=np.rint(img*(1-alpha)+projected[:,:,:3]*alpha).astype('uint8')
        else:
            image=img.copy()
            ex=[1,0,0] if key=='front' else [0,0,-1]
            ez=[0,0,1] if key=='front' else [-1,0,0]
            view=np.array([ex,[0,-1,0],ez])
            faces=[]
            for p in c['parts']:
                mesh=solid(p).to_mesh()
                points=mesh.vert_properties[:,:3]@view.T
                points[:,:2]=points[:,:2]*ppm+[x,y+H*ppm]
                for f in mesh.tri_verts:
                    tri=points[f]
                    normal=np.cross(tri[1]-tri[0],tri[2]-tri[0])
                    if normal[2]<-.000001:
                        faces.append((tri[:,2].mean(),np.rint(tri[:,:2]*8).astype(np.int32),(173,220,253) if abs(np.dot(np.array(p['M'])[:3,2],ez))>.85 else (32,74,124)))
            for _,tri,col in sorted(faces,key=lambda a:a[0]):cv2.fillConvexPoly(image,tri,col,shift=3)
            result=cv2.addWeighted(image,.5,img,.5,0)
        cv2.imwrite(str(folder/f'overlay_{key}.png'),result)
    print(cal)
if __name__=='__main__':
    folder=QA/f'round{sys.argv[1]}'
    cfg=json.loads((folder/'blueprint.json').read_text())
    meshdata(cfg,folder)
    overlay(cfg,folder,len(sys.argv)>2)
