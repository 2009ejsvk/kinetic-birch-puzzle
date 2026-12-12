import {Vector2,Vector3,ShapeUtils,Box3} from 'three'
import {THICKNESS} from './shapes.js'

// A cut sheet is a union of convex triangular prisms. For each pair of
// prisms intersect the open time intervals on every separating axis.
// Thus a sliding fit / face contact is allowed, but even a short overlap
// between samples on a straight insertion is caught.
const eps=1e-7,zero=new Vector3(),cache=new WeakMap()
function triangles(profile){
  if(!cache.has(profile)){
    const [outer,...holes]=[profile.outer,...profile.holes].map(r=>r.slice(0,-1).map(v=>new Vector2(...v)))
    const points=[outer,...holes].flat()
    cache.set(profile,ShapeUtils.triangulateShape(outer,holes).map(t=>t.map(i=>points[i])))
  }
  return cache.get(profile)
}
function tree(items){
  if(items.length===1)return items[0]
  const box=new Box3()
  for(const t of items)box.union(t.box)
  const d=box.getSize(new Vector3()),axis=d.x>d.y&&d.x>d.z?'x':d.y>d.z?'y':'z'
  items.sort((a,b)=>a.box.min[axis]+a.box.max[axis]-b.box.min[axis]-b.box.max[axis])
  const k=items.length>>1
  return {box,left:tree(items.slice(0,k)),right:tree(items.slice(k)),count:items.length}
}
export function placed(o,M){
  const normal=new Vector3(0,0,1).transformDirection(M)
  const half=normal.clone().multiplyScalar((o.length??THICKNESS)/2)
  const extent=new Vector3(Math.abs(half.x),Math.abs(half.y),Math.abs(half.z))
  const points=vs=>vs.map(({x,y})=>new Vector3(x,y,0).applyMatrix4(M))
  const box=new Box3().setFromPoints(o.profile.outer.map(([x,y])=>new Vector3(x,y,0).applyMatrix4(M))).expandByVector(extent)
  let root
  return {o,box,normal,half,M,get root(){
    return root??=tree(triangles(o.profile).map(tri=>{
      const p=points(tri),edges=p.map((v,i)=>v.clone().sub(p[(i+1)%3]).normalize())
      return {p,edges:[...edges,normal],axes:edges.map(e=>e.clone().cross(normal)),
        box:new Box3().setFromPoints(p).expandByVector(extent),count:1}
    }))
  }}
}
function broad(a,b,v){
  return a.min.x+Math.min(0,v.x)<b.max.x-eps && a.max.x+Math.max(0,v.x)>b.min.x+eps &&
    a.min.y+Math.min(0,v.y)<b.max.y-eps && a.max.y+Math.max(0,v.y)>b.min.y+eps &&
    a.min.z+Math.min(0,v.z)<b.max.z-eps && a.max.z+Math.max(0,v.z)>b.min.z+eps
}
export function collision(a,b,v=zero){
  if(!broad(a.box,b.box,v))return false
  const parallel=Math.abs(a.normal.dot(b.normal))>1-1e-12
  if(parallel){
    const z=new Vector3().setFromMatrixPosition(a.M).sub(new Vector3().setFromMatrixPosition(b.M)).dot(b.normal)
    const h=a.half.length()+b.half.length(),end=z+v.dot(b.normal)
    if(Math.min(z,end)>=h-eps||Math.max(z,end)<=-h+eps)return false
  }
  const cross=new Vector3()
  function test(x,y){
    if(!broad(x.box,y.box,v))return false
    if(x.left&&x.count>=y.count)return test(x.left,y)||test(x.right,y)
    if(y.left)return test(x,y.left)||test(x,y.right)
    let enter=0,exit=1
    function overlap(n){
      const p=x.p[0].dot(n),q=x.p[1].dot(n),r=x.p[2].dot(n)
      const s=y.p[0].dot(n),t=y.p[1].dot(n),u=y.p[2].dot(n)
      const h=Math.abs(a.half.dot(n))+Math.abs(b.half.dot(n))
      const lo=Math.min(s,t,u)-Math.max(p,q,r)-h+eps,hi=Math.max(s,t,u)-Math.min(p,q,r)+h-eps
      const d=v.dot(n)
      if(Math.abs(d)<1e-12)return lo<0&&hi>0
      enter=Math.max(enter,(d>0?lo:hi)/d)
      exit=Math.min(exit,(d>0?hi:lo)/d)
      return enter<exit
    }
    if(!overlap(a.normal)||!overlap(b.normal)||!x.axes.every(overlap)||!y.axes.every(overlap))return false
    if(!parallel)for(const e of x.edges)for(const f of y.edges){
      cross.crossVectors(e,f)
      if(cross.lengthSq()>1e-16&&!overlap(cross.normalize()))return false
    }
    return true
  }
  return test(a.root,b.root)
}

export const liftDistance=165
export function seated(o,a,turn=o.placedTurn??0){
  const m=o.pose(a).clone()
  if(turn)m.multiply(m.clone().makeRotationZ(turn*Math.PI/2))
  return m
}
export function glide(p,a){
  const dir=new Vector3(...p.axis)
  if(p.localAxis)dir.transformDirection(p.pose(a))
  return dir.multiplyScalar(liftDistance)
}
// Vector offsets are relative to the seated group origin. Check every
// attached piece and every continuous segment, including the camera leg.
export function obstruction(stage,p,a,installed,path=[zero,glide(p,a)]){
  const fixed=stage.solids.filter(o=>!o.part||installed.has(o.part)).map(o=>placed(o,seated(o,a)))
  for(const o of stage.solids.filter(o=>o.part===p.name)){
    const target=seated(o,a,o===p?p.turn:0)
    for(let i=1;i<path.length;i++){
      const m=target.clone().setPosition(new Vector3().setFromMatrixPosition(target).add(path[i-1]))
      const moving=placed(o,m),travel=path[i].clone().sub(path[i-1])
      for(const b of fixed)if(collision(moving,b,travel))return [o.name,b.o.name]
    }
  }
}

export function approach(stage,p,a,installed,from){
  const axis=glide(p,a).normalize()
  for(const h of [12,32,58,98,liftDistance]){
    const path=[from,axis.clone().multiplyScalar(h),zero]
    if(!obstruction(stage,p,a,installed,path))return path
  }
  // A rear or grazing camera can face the opposite side of the insertion
  // axis. Round the outside of the assembly before lining up with the bore.
  const side=from.clone().cross(axis)
  if(side.lengthSq()<1e-8)side.crossVectors(axis,new Vector3(1,0,0))
  for(const sign of [1,-1]){
    const path=[from,side.normalize().multiplyScalar(sign*liftDistance),glide(p,a),zero]
    if(!obstruction(stage,p,a,installed,path))return path
  }
}

