import {Shape,Path,Vector2,ExtrudeGeometry} from 'three'
import {THICKNESS} from './shapes.js'

const points=ring=>ring.slice(0,-1).map(p=>new Vector2(...p))
export function extrude(profile,depth=THICKNESS){
  const outline=new Shape(points(profile.outer))
  outline.holes=profile.holes.map(r=>new Path(points(r)))
  const g=new ExtrudeGeometry(outline,{depth,bevelEnabled:false,steps:1})
  g.translate(0,0,-depth/2)
  g.computeBoundingBox()
  return g
}

