import {Shape,Path,Vector2,ExtrudeGeometry,Float32BufferAttribute} from 'three'
import {THICKNESS} from './shapes.js'

const points=ring=>ring.slice(0,-1).map(p=>new Vector2(...p))
export function extrude(profile,depth=THICKNESS,part,atlas){
  const outline=new Shape(points(profile.outer))
  outline.holes=profile.holes.map(r=>new Path(points(r)))
  // The wall stays at the cut outline. Inset the caps and recess the core so the
  // bevel never increases the stock thickness or changes a gear pitch.
  const radius=Math.min(.15,depth*.2)
  const g=new ExtrudeGeometry(outline,{depth:depth-2*radius,bevelEnabled:true,steps:1,
    bevelSegments:part?3:2,bevelThickness:radius,bevelSize:radius,bevelOffset:-radius})
  g.translate(0,0,radius-depth/2)
  const {position:p,normal:n,uv}=g.attributes
  const side=g.groups[1].start
  const z0=depth/2-radius
  for(let i=side;i<p.count;i++){
    const z=p.getZ(i),nz=Math.sign(z)*Math.min(1,Math.max(0,(Math.abs(z)-z0)/radius))
    const scale=Math.sqrt(Math.max(0,1-nz*nz))/(Math.hypot(n.getX(i),n.getY(i))||1)
    n.setXYZ(i,n.getX(i)*scale,n.getY(i)*scale,nz)
  }
  if(part){
    const [ax,ay,cw,,[loX,loY],pitch]=part.uvChart
    const tex=new Float32Array(p.count*2),ply=new Float32Array(p.count*4)
    const a=.175*Math.sin(part.seed*123.74),s=Math.sin(a),c=Math.cos(a)
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
      tex[2*i]=(ax+(z>0?cw+2:0)+(x-loX)/(pitch??atlas.pitch)+.5)/atlas.size[0]
      tex[2*i+1]=(ay+(y-loY)/(pitch??atlas.pitch)+.5)/atlas.size[1]
      uv.setXY(i,c*x-s*y+part.seed*37.31,s*x+c*y+part.seed*13.19)
      ply[4*i]=z
      ply[4*i+1]=i<side?0:1-Math.abs(n.getZ(i))
      ply[4*i+2]=part.name?.includes('indigo')?2:Number(part.material==='walnut')
      ply[4*i+3]=Number(part.material==='emissive_lantern')
    }
    g.setAttribute('stockAtlas',new Float32BufferAttribute(tex,2))
    g.setAttribute('ply',new Float32BufferAttribute(ply,4))
    g.clearGroups()
  }
  g.computeBoundingBox()
  return g
}
