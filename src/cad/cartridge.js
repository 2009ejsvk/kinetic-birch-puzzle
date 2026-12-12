import {Box3,Matrix4,Quaternion,TextureLoader,Vector3,LinearFilter} from 'three'
import {bounds,symmetry} from './shapes.js'
import {glide,obstruction,placed} from './clearance.js'

const matrix=M=>new Matrix4().set(...M.flat())
const list=x=>x==null?[]:Array.isArray(x)?x:[x]
const tau=2*Math.PI
function boxDist(a,b){
  const dx=Math.max(0,a.min.x-b.max.x,b.min.x-a.max.x)
  const dy=Math.max(0,a.min.y-b.max.y,b.min.y-a.max.y)
  const dz=Math.max(0,a.min.z-b.max.z,b.min.z-a.max.z)
  return Math.hypot(dx,dy,dz)
}
function ringArea(ring){
  let a=0
  for(let i=1;i<ring.length;i++)a+=ring[i-1][0]*ring[i][1]-ring[i][0]*ring[i-1][1]
  return Math.abs(a)/2
}

export function driverFunction(driver){
  if(driver.type==='fixed')return ()=>new Matrix4()
  if(driver.type==='keyframes'){
    const raw=driver.frames??driver.keyframes
    const keys=raw.map((f,i)=>{
      const m=matrix(f.M??f)
      return {t:f.p??f.t??i/raw.length,pos:new Vector3().setFromMatrixPosition(m),q:new Quaternion().setFromRotationMatrix(m).normalize()}
    })
    const inv=matrix(raw[0].M??raw[0]).invert()
    if(keys.at(-1).t<1)keys.push({...keys[0],t:1})
    return angle=>{
      const t=((angle/tau)%1+1)%1
      if(!t)return new Matrix4()
      const i=keys.findIndex(k=>k.t>t),a=keys[i-1],b=keys[i],u=(t-a.t)/(b.t-a.t)
      return new Matrix4().makeRotationFromQuaternion(a.q.clone().slerp(b.q,u))
        .setPosition(a.pos.clone().lerp(b.pos,u)).multiply(inv)
    }
  }
  if(!['rotate','oscillate'].includes(driver.type))throw Error('Unknown driver '+driver.type)
  const pivot=new Vector3(...(driver.origin??[0,0,0]))
  const axis=new Vector3(...(driver.axis??[0,0,1])).normalize()
  const phase=driver.phase??0
  return angle=>{
    let a=angle*(driver.ratio??driver.frequency??1)
    if(driver.type==='oscillate')a=(driver.amplitude??driver.amp??1)*(Math.sin(a+phase)-Math.sin(phase))
    const m=new Matrix4().makeRotationAxis(axis,a)
    return m.setPosition(pivot.clone().sub(pivot.clone().applyMatrix4(m)))
  }
}

export function cartridge(bp,texture){
  if(bp.schema!=='kinetic-birch-blueprint/v1'||bp.stockMm!==2||bp.units!=='mm')throw Error('Invalid cartridge')
  const {drivers,period=1}=bp.kinematics
  const driveState={installed:new Set(),index:0}
  const players=bp.parts.filter(p=>p.role==='player').sort((a,b)=>a.playerSlot-b.playerSlot)
  const slots=new Map(players.map(p=>[p.playerSlot,p]))
  const gates={},fn={}
  for(const [k,d] of Object.entries(drivers)){
    gates[k]=new Set(list(d.requiresSlot))
    fn[k]=driverFunction(d)
  }
  for(const p of players)for(const k of list(p.insert.causesDriver))gates[k].add(p.playerSlot)
  const seated=k=>{
    const p=slots.get(k)
    return p&&driveState.installed.has(p.name)&&(p.insert.dependsOn??[]).every(seated)
  }
  const active=k=>[...gates[k]].every(seated)&&list(drivers[k].requiresDriver??drivers[k].parent).every(active)
  let stamp,cache
  function delta(k,angle){
    const key=angle+':'+[...driveState.installed].join('|')
    if(stamp!==key){stamp=key;cache=new Map()}
    if(!cache.has(k)){
      const d=drivers[k]
      const m=active(k)?fn[k](angle*period):new Matrix4()
      if(d.parent&&active(k))m.premultiply(delta(d.parent,angle))
      cache.set(k,m)
    }
    return cache.get(k)
  }
  const solids=bp.parts.map((p,i)=>{
    const loops=p.loops.map(r=>r[0][0]===r.at(-1)[0]&&r[0][1]===r.at(-1)[1]?r:[...r,r[0]])
    const profile={outer:loops[0],holes:loops.slice(1)},rest=matrix(p.M)
    const owner=p.playerSlot??p.requiresSlot
    const o={...p,profile,rest,part:slots.get(owner)?.name,seed:i,pose:a=>delta(p.driver,a).clone().multiply(rest)}
    if(p.role==='player'){
      const ins=p.insert
      const [x,y]=ins.sheetPos
      const quarter=(ins.sheetRot??0)*2/Math.PI
      const b=bounds(profile)
      const centerHoles=profile.holes.map(h=>({n:h.length-1,...bounds({outer:h})}))
        .filter(h=>Math.hypot(h.cx,h.cy)<2)
      const isRoundWheel=Math.abs(b.w-b.h)/Math.max(b.w,b.h)<0.08&&Math.hypot(b.cx,b.cy)<2
      let sym=symmetry(profile),freeSpin=false,autoIndex=false
      if(isRoundWheel){
        const bore=centerHoles[0]
        if(!bore||(bore.n>=12&&Math.abs(bore.w-bore.h)<0.6)||Math.abs(bore.w-bore.h)<0.6){
          sym=4;freeSpin=true;autoIndex=true
        }else if(bore.n===4&&Math.abs(bore.w-bore.h)>=0.6){
          sym=Math.max(2,sym);autoIndex=true
        }
      }
      Object.assign(o,{x,y,axis:ins.axis.map(n=>-n),step:Number.isInteger(quarter)?(quarter%4+4)%4:0,
        sheetAngle:ins.sheetRot??0,sym,freeSpin,autoIndex,isRoundWheel,
        requires:(ins.dependsOn??[]).map(k=>slots.get(k).name)})
    }
    return o
  })
  const parts=solids.filter(o=>o.role==='player').sort((a,b)=>a.playerSlot-b.playerSlot)
  const partBoxes=new Map(),partByName=new Map(parts.map(p=>[p.name,p])),equivGroups=new Map()
  for(const p of parts){
    const invRest=p.rest.clone().invert(),localBox=new Box3(),worldBox=new Box3()
    for(const o of solids){
      if(o.part!==p.name)continue
      worldBox.union(placed(o,o.rest).box)
      const rel=invRest.clone().multiply(o.rest)
      for(const z of [-1,1])for(const [px,py] of o.profile.outer)localBox.expandByPoint(new Vector3(px,py,z).applyMatrix4(rel))
    }
    const c=localBox.getCenter(new Vector3())
    p.localCenter=[c.x,c.y,c.z]
    partBoxes.set(p.name,worldBox)
    const b=bounds(p.profile),outerArea=ringArea(p.profile.outer)
    const holeArea=p.profile.holes.reduce((acc,h)=>acc+ringArea(h),0)
    const sig=[Math.round(Math.min(b.w,b.h)*2),Math.round(Math.max(b.w,b.h)*2),
      p.profile.holes.length,Math.round(outerArea/5),Math.round(holeArea/5)].join(':')
    p._equivSig=sig
    if(!equivGroups.has(sig))equivGroups.set(sig,[])
    equivGroups.get(sig).push(p)
  }
  for(const p of parts){
    const grp=equivGroups.get(p._equivSig)
    p.equiv=grp.length>1?p._equivSig:null
    delete p._equivSig
  }
  const staticBoxes=solids.filter(o=>!o.part).map(o=>placed(o,o.rest).box)
  const stageObj={solids,parts}
  for(const p of parts){
    p.blueprintRequires=[...p.requires]
    const pb=partBoxes.get(p.name)
    const touchesStatic=staticBoxes.some(sb=>boxDist(pb,sb)<0.8)
    const pOrigin=new Vector3().setFromMatrixPosition(p.rest)
    const req=new Set()
    for(const x of parts){
      if(x===p)continue
      const stroke=glide(x,0).normalize().multiplyScalar(x.insert.travel)
      const xb=partBoxes.get(x.name)
      const xSwept=xb.clone().union(xb.clone().translate(stroke))
      if(xSwept.intersectsBox(pb)&&obstruction(stageObj,x,0,new Set([p.name]),[stroke,new Vector3()])){
        req.add(x.name)
      }
    }
    for(const depName of p.blueprintRequires){
      const dep=partByName.get(depName),db=partBoxes.get(depName)
      if(!dep||!db)continue
      if(!touchesStatic||db.clone().expandByScalar(2.5).containsPoint(pOrigin)||(!dep.isRoundWheel&&boxDist(pb,db)<1.5)){
        req.add(depName)
      }
    }
    p.requires=[...req]
  }
  const tierCache=new Map()
  const computeTier=(name,seen=new Set())=>{
    if(tierCache.has(name))return tierCache.get(name)
    if(seen.has(name))return 1
    seen.add(name)
    const p=partByName.get(name)
    const t=p&&p.requires.length?1+Math.max(...p.requires.map(d=>computeTier(d,seen))):1
    seen.delete(name)
    tierCache.set(name,t)
    return t
  }
  for(const p of parts)p.tier=computeTier(p.name)
  return {...bp.camera,id:bp.id,solids,parts,sheet:[bp.sheet.width,bp.sheet.height],driveState,
    texture,atlas:bp.atlas,theme:bp.theme??{},blueprint:bp,delta}
}

export async function loadCartridge(id){
  if(!/^[a-zA-Z0-9_-]+$/.test(id))throw Error('Invalid cartridge id')
  const base=new URL('./puzzles/'+id+'/',document.baseURI)
  const response=await fetch(new URL('blueprint.json',base))
  if(!response.ok)throw Error('Cartridge '+id+' HTTP '+response.status)
  const bp=await response.json()
  if(bp.id!==id||bp.atlas.image!=='contact.png')throw Error('Inconsistent cartridge')
  const texture=await new TextureLoader().loadAsync(new URL(bp.atlas.image,base).href)
  bp.atlas.size=[texture.image.width,texture.image.height]
  texture.flipY=false
  texture.generateMipmaps=false
  texture.minFilter=texture.magFilter=LinearFilter
  return cartridge(bp,texture)
}
