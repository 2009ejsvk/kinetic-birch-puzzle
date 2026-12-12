import {Vector3,Raycaster,Plane} from 'three'
import {approach,seated,glide,liftDistance} from '../cad/clearance.js'
import {stage,allowed,sheetPath} from '../cad/stages.js'
import {pathData,bounds,PI} from '../cad/shapes.js'
import {unlock,toggle,sound} from '../audio/woodAudio.js'
import {studio} from './studio.js'

const $=q=>document.querySelector(q),main=$('main'),bench=$('#bench'),fret=$('#fret')
const levels=[...document.querySelectorAll('#levels button')]
const {renderer,camera,populate,lightJoints,url,draw,burst,dust}=studio(main)
const reticle=$('#aim')
const V=(...a)=>new Vector3(...a),pos=m=>V().setFromMatrixPosition(m)
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v))
const completed=new Set()
let s,installed,selected,gesture,animation,yaw,elev,angle,speed,width,height,split,scale,macro=false
let lastDrop,tip,parked,dirty=true,last=0,tickTime=0
function resize(){
  width=main.clientWidth;height=main.clientHeight;split=bench.clientHeight
  renderer.setSize(width,height)
  updateCamera()
}
function updateCamera(){
  scale=macro?Math.min(width/145,height/149):Math.min(width/s.view,(split-114)/119)
  const center=macro?height*.5:split*.494
  Object.assign(camera,{left:-width/(2*scale),right:width/(2*scale),top:center/scale,bottom:(center-height)/scale})
  const target=V(...s.focus)
  camera.position.copy(target).addScaledVector(V(Math.sin(yaw)*Math.cos(elev),Math.sin(elev),Math.cos(yaw)*Math.cos(elev)),425)
  camera.lookAt(target);camera.updateProjectionMatrix();camera.updateMatrixWorld()
  if(parked)park()
  dirty=true
}
function project(v){
  const p=v.clone().project(camera)
  return {x:(1+p.x)*width/2,y:(1-p.y)*height/2}
}
function screen(x,y,v){
  return V(x*2/width-1,1-y*2/height,v.clone().project(camera).z).unproject(camera)
}
function start(id){
  s=stage(id);installed=new Set();s.driveState.installed=installed;lastDrop=null;angle=speed=0;selected=gesture=animation=null
  yaw=s.yaw;elev=s.elev;dust.visible=false
  tip=null;parked=false
  populate(s.solids,s.id)
  const [w,h]=s.sheet
  fret.setAttribute('viewBox','0 0 '+w+' '+h)
  fret.innerHTML='<defs><filter id="recess" x="-15%" y="-15%" width="130%" height="130%"><feOffset dy="1.3" dx=".5"/><feGaussianBlur stdDeviation=".42"/><feComposite in2="SourceAlpha" operator="arithmetic" k2="-1" k3="1" result="prev"/><feFlood flood-color="#341909"/><feComposite in2="prev" operator="in"/><feComposite in2="SourceGraphic" operator="over"/></filter><pattern id="wood" patternUnits="userSpaceOnUse" width="'+w+'" height="'+h+'"><image href="'+url+'" width="'+w+'" height="'+h+'" preserveAspectRatio="none"/></pattern></defs>'
  for(const p of s.parts){
    p.turn=p.turnGoal=p.visTurn=p.step
    const cut=sheetPath(p)
    p.contour=cut.outer
    for(const k of ['void','part']){
      const el=document.createElementNS(fret.namespaceURI,'path')
      el.setAttribute('d',pathData(cut));el.setAttribute('class',k)
      el.setAttribute('fill-rule','evenodd')
      el.style.pointerEvents='none'
      fret.append(el);p[k+'El']=el
    }
    p.partEl.classList.add('ready')
    if(id===1)p.partEl.classList.add('wing')
  }
  ui();resize();place()
}
function ui(){
  const remaining=s.parts.filter(p=>!installed.has(p.name))
  for(const p of s.parts){
    p.partEl.style.display=installed.has(p.name)||p===selected?'none':''
  }
  levels.forEach((b,i)=>{b.classList.toggle('active',i+1===s.id);b.classList.toggle('done',completed.has(i+1))})
  $('#play').hidden=installed.size!==s.parts.length
  $('#pick').hidden=!!animation?.ok||!!animation?.returning||remaining.length===0|| (!!selected&&remaining.length<=1)
  $('#putback').hidden=$('#rotate').hidden=!selected||!!animation?.ok||!!animation?.returning
  $('#rotate').classList.toggle('hint',!!selected?.hint)
  reticle.hidden=gesture?.kind!=='lift'
  dirty=true
}
function rotate(){
  if(!selected||gesture||animation?.ok||animation?.returning)return
  animation=null // A rejection bounce can be interrupted by the next turn.
  selected.turn=(selected.turn+1)%4
  selected.turnGoal++
  const fit=parked?null:fitting(selected,tip)
  selected.hint=fit==='orientation'
  if(parked)park()
  sound('tick')
  if(fit==='fit')attempt(selected,tip)
  else ui()
}
function point(e){
  const b=main.getBoundingClientRect()
  return {x:e.clientX-b.left,y:e.clientY-b.top}
}
function tray(p){
  const pt=new DOMPoint(p.x,p.y).matrixTransform(fret.getScreenCTM())
  return point({clientX:pt.x,clientY:pt.y})
}
const socket=p=>project(pos(p.pose(angle)))
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
function hitContour(q,ring,margin=18,hit={}){
  let inside=false,nearest=Infinity
  for(let i=1;i<ring.length;i++){
    const a=ring[i-1],b=ring[i],dx=b.x-a.x,dy=b.y-a.y
    const x=q.x-a.x,y=q.y-a.y
    if((a.y>q.y)!==(b.y>q.y)&&x<dx*y/dy)inside=!inside
    const t=clamp((x*dx+y*dy)/(dx*dx+dy*dy||1),0,1)
    nearest=Math.min(nearest,(x-dx*t)**2+(y-dy*t)**2)
  }
  hit.distance=inside?0:Math.sqrt(nearest)
  return hit.distance<=margin
}
function pick(q){
  const m=fret.getScreenCTM(),box=main.getBoundingClientRect()
  m.e-=box.left;m.f-=box.top
  const local=(x,y)=>({x:m.a*x+m.c*y+m.e,y:m.b*x+m.d*y+m.f})
  let best=Infinity,center=Infinity,choice=null
  for(const p of s.parts){
    if(installed.has(p.name))continue
    // Mirror pathData's CAD-to-SVG Y flip. Bores and slots stay tappable.
    const ring=p.contour.map(([x,y])=>local(x,-y)),hit={}
    if(!hitContour(q,ring,18,hit))continue
    const d=dist(q,local(p.x,p.y))
    if(hit.distance<best||(hit.distance===best&&d<center)){
      best=hit.distance;center=d;choice=p
    }
  }
  return choice
}
function fitting(p,q){
  const d=dist(q,socket(p))
  if(d>clamp(scale*16,44,58)||s.parts.some(other=>other!==p&&dist(q,socket(other))<d))return 'socket'
  if(!allowed(p,installed))return 'order'
  if(p.turn%(4/p.sym))return 'orientation'
  return 'fit'
}
function reach(start,q,origin){
  const dx=q.x-start.x,dy=q.y-start.y
  return {x:clamp((origin?.x??start.x)+dx*1.65,24,width-24),
    y:clamp((origin?origin.y+dy:q.y-60)+Math.min(0,dy)*1.5,36,height-30)}
}
function liftPart(p){
  if(selected){
    selected.hint=false
    selected.visTurn=selected.turnGoal=selected.turn
  }
  p.visTurn=p.turnGoal=p.turn
  selected=p;selected.partEl.classList.remove('ready')
  speed=0;park();sound('punch')
}
function park(){
  // Keep the whole silhouette clear of the buttons, even for an asymmetric wing.
  const m=seated(selected,angle,selected.turn),anchor=project(pos(m))
  const points=selected.profile.outer.map(([x,y])=>project(V(x,y,0).applyMatrix4(m)))
  const xs=points.map(v=>v.x-anchor.x),ys=points.map(v=>v.y-anchor.y)
  const left=main.classList.contains('left-hand')
  const ratio=width>=520?(left?.56:.44):(left?.65:.35)
  tip={x:clamp(width*ratio,18-Math.min(...xs),width-18-Math.max(...xs)),
    y:split-86-Math.max(...ys)}
  parked=true
}
function nearest(q){
  let joint,d=Infinity
  for(const other of s.parts){
    if(installed.has(other.name))continue
    const r=dist(q,socket(other))
    if(r<d){joint=other;d=r}
  }
  return {joint,d}
}
function loose(p,q){
  // Every CAD part's local origin is its joinery datum. Keep that origin on
  // the pointer ray in free space, then ease onto the nearest approach axis.
  const m=seated(p,angle,p.visTurn)
  const location=screen(q.x,q.y,pos(m)).addScaledVector(camera.getWorldDirection(V()),-liftDistance)
  const {joint,d}=nearest(q)
  if(!parked&&d<58){
    const u=clamp((58-d)/30,0,1)
    const above=pos(joint.pose(angle)).add(glide(joint,angle).setLength(9))
    location.lerp(above,u*u*(3-2*u))
  }
  return m.setPosition(location)
}
function attempt(p,q,putback=false){
  let result=putback?'return':fitting(p,q),path
  const from=loose(p,q)
  tip=q;parked=false
  // With the output already installed the unladen crank can be at an
  // arbitrary phase. Seat on the nearest input tooth, keeping the driven
  // components stationary throughout the small indexing motion.
  const teeth=s.id===2&&p.name==='P1'&&installed.has('P2')?18:s.id===3&&p.name==='P5'?16:0
  const endAngle=teeth?Math.round(angle*teeth/(2*PI))*2*PI/teeth:angle
  if(result==='fit'){
    path=approach(s,p,endAngle,installed,pos(from).sub(pos(p.pose(endAngle))))
    if(!path)result='blocked'
  }
  const ok=result==='fit'
  const returning=putback||(result==='socket'&&s.parts.every(other=>dist(q,socket(other))>58))
  if(!putback)lastDrop=result
  p.hint=result==='orientation'
  animation={ok,p,now:performance.now(),result,from,path,startAngle:angle,endAngle,teeth,returning,
    startTurn:p.visTurn,endTurn:p.turnGoal}
  gesture=null;speed=0
  if(!ok)sound(putback?'tick':'stop')
  ui()
  return result
}
function place(){
  for(const o of s.solids){
    o.mesh.visible=!o.part||installed.has(o.part)
    o.mesh.matrix.copy(seated(o,angle));o.mesh.matrixWorldNeedsUpdate=true
    o.mesh.material[0].emissive.setHex(0)
  }
  $('#wheel svg').style.transform='rotate('+(-angle)+'rad)'
  $('#wheel i').style.transform='rotate('+(-angle)+'rad)'
  lightJoints(installed,!!selected&&!animation?.returning)
}
function animate(now){
  const {p,ok,from,returning,result}=animation
  const t=clamp((now-animation.now)/(ok?355:returning?350:245),0,1)
  const {path,startAngle,endAngle,teeth,startTurn,endTurn}=animation
  const end=pos(p.pose(endAngle))
  const m=p.mesh.matrix
  p.mesh.visible=true
  if(ok){
    const a=Math.min(1,t/.5),travel=clamp((t-.5)*2,0,1)
    if(teeth){
      angle=startAngle+(endAngle-startAngle)*a
      place()
    }
    // Finish the visual turn before the exact, CAD-checked insertion leg.
    const ease=1-(1-a)**3,showTurn=a<1?startTurn+(endTurn-startTurn)*ease:p.turn
    const u=(path.length-2)*ease,i=Math.floor(u)
    const offset=a===1?path.at(-2).clone().multiplyScalar((1-travel)**2):
      path[i].clone().lerp(path[i+1],u-i)
    for(const o of s.solids)if(o.part===p.name){
      const target=seated(o,endAngle,o===p?showTurn:0)
      o.mesh.visible=true
      o.mesh.matrix.copy(target).setPosition(pos(target).add(offset))
      o.mesh.matrixWorldNeedsUpdate=true
    }
  }else{
    const lift=pos(from)
    const bounce=result==='return'?0:Math.sin(Math.min(1,t*1.45)*PI)
    lift.addScaledVector(glide(p,angle).normalize(),6*bounce)
    lift.y+=2.8*bounce
    if(returning){
      const r=result==='return'?t:clamp((t-.38)/.62,0,1),dest=tray(p),{cx,cy}=bounds(p.profile)
      const offset=V(cx,cy,0).applyMatrix4(from).sub(pos(from))
      lift.lerp(screen(dest.x,dest.y,lift).sub(offset),r*r*(3-2*r))
    }
    m.copy(from).setPosition(lift)
    const flash=result==='return'?0:Math.max(0,1-t*1.6)
    p.mesh.material[0].emissive.setRGB(.36*flash,.095*flash,0)
    if(!returning)lightJoints(installed,true,nearest(tip).joint?.name,flash)
  }
  if(t>=1){
    if(ok){
      if(teeth)s.driveState.index=endAngle
      p.placedTurn=p.turn
      installed.add(p.name)
      burst(end,now);sound('snap')
      if(installed.size===s.parts.length){completed.add(s.id);speed=2.5;sound('complete')}
    }
    if(ok||returning){p.visTurn=p.turnGoal=p.turn;selected=null;tip=null}
    animation=null;ui();place()
  }
}
function frame(now){
  const dt=clamp((now-last)/1000,0,.04);last=now
  if(Math.abs(speed)>.015&&!animation&&gesture?.kind!=='lift'&&!(gesture?.kind==='wheel'&&gesture.moved)){
    turn(angle+speed*dt);speed*=Math.exp(-dt*.72)
  }
  if(selected&&!animation&&selected.visTurn!==selected.turnGoal){
    selected.visTurn+=(selected.turnGoal-selected.visTurn)*(1-Math.exp(-dt*26))
    if(Math.abs(selected.turnGoal-selected.visTurn)<.003)selected.visTurn=selected.turnGoal
    dirty=true
  }
  if(dirty||animation||dust.visible){
    dirty=false
    place()
    if(animation)animate(now)
    if(!animation&&selected){
      const m=loose(selected,tip)
      selected.mesh.visible=true
      selected.mesh.matrix.copy(m)
      if(!reticle.hidden){
        const q=project(pos(m))
        reticle.style.transform='translate('+q.x+'px,'+q.y+'px)'
      }
    }
    draw(now)
  }
  requestAnimationFrame(frame)
}
function turn(a){
  const now=performance.now()
  if(Math.floor(angle*4)!==Math.floor(a*4)&&now-tickTime>39){sound('gear');tickTime=now}
  angle=a;dirty=true
}
function wheelAngle(q,c){return dist(q,c)>=8?Math.atan2(c.y-q.y,q.x-c.x):null}
const raycaster=new Raycaster()
function ray(q){
  raycaster.setFromCamera({x:2*q.x/width-1,y:1-2*q.y/height},camera)
  return raycaster.ray
}
function crankHit(q){
  ray(q)
  const meshes=s.solids.filter(o=>o.mesh.visible).map(o=>o.mesh)
  for(const mesh of meshes)mesh.updateMatrixWorld()
  const hit=raycaster.intersectObjects(meshes,false)[0]
  if(!hit||!(/^(crank|grip|handle\d+)$/.test(hit.object.name)))return
  const pivot=pos(s.solids.find(o=>o.name==='crank').pose(angle))
  const plane=new Plane(V(0,0,1),-hit.point.z)
  const center=project(pivot.setZ(hit.point.z))
  return {plane,pivot,center}
}
function heldHit(q){
  if(!selected||!selected.mesh.visible)return false
  selected.mesh.updateMatrixWorld()
  ray(q)
  if(raycaster.intersectObject(selected.mesh,false).length>0)return true
  return dist(q,project(pos(selected.mesh.matrix)))<28
}
function pointerAngle(q,g){
  if(g.plane&&Math.abs(ray(q).direction.z)>.14){
    const p=raycaster.ray.intersectPlane(g.plane,V()).sub(g.pivot)
    return Math.atan2(p.y,p.x)
  }
  return wheelAngle(q,g.center)
}
main.addEventListener('pointerdown',e=>{
  unlock()
  if(animation||gesture)return
  const q=point(e),wheel=$('#wheel')
  if(wheel.contains(e.target)){
    const b=wheel.getBoundingClientRect(),center=point({clientX:b.left+b.width/2,clientY:b.top+b.height/2})
    gesture={kind:'wheel',center,theta:wheelAngle(q,center),time:e.timeStamp}
  }else if(e.target.closest('button'))return
  else if(q.y>=split){
    const origin=tip
    if(!selected)selected=pick(q)
    if(!selected)gesture={kind:'orbit',yaw,elev}
    else{
      if(!origin){
        selected.partEl.classList.remove('ready')
        tip=reach(q,q)
        sound('punch')
      }
      speed=0;gesture={kind:'lift',origin}
    }
  }else if(heldHit(q)){
    speed=0;gesture={kind:'lift',origin:tip,direct:true}
  }else{
    const hit=!selected&&crankHit(q)
    if(hit){
      gesture={kind:'wheel',...hit,theta:pointerAngle(q,hit),time:e.timeStamp}
    }else gesture={kind:'orbit',yaw,elev}
  }
  Object.assign(gesture,{start:q,id:e.pointerId,moved:false})
  main.setPointerCapture(e.pointerId);ui()
})
main.addEventListener('pointermove',e=>{
  const g=gesture
  if(!g||g.id!==e.pointerId)return
  const q=point(e),x=q.x-g.start.x,y=q.y-g.start.y
  if(Math.hypot(x,y)>6)g.moved=true
  if(g.kind==='lift'&&g.moved){
    parked=false
    tip=reach(g.start,q,g.origin)
  }else if(g.kind==='orbit'&&g.moved){
    yaw=g.yaw-x*.009;elev=clamp(g.elev+y*.007,.06,1.3)
    updateCamera()
  }else if(g.kind==='wheel'&&g.moved){
    const theta=pointerAngle(q,g)
    if(theta!==null&&g.theta!==null){
      const delta=theta-g.theta,da=Math.atan2(Math.sin(delta),Math.cos(delta))
      turn(angle+da);speed=clamp(da*1000/Math.max(12,e.timeStamp-g.time),-14,14)
    }
    g.theta=theta;g.time=e.timeStamp
  }
  dirty=true
})
main.addEventListener('pointerup',e=>{
  const g=gesture
  if(!g||g.id!==e.pointerId)return
  const q=point(e)
  gesture=null
  if(g.kind==='lift'){
    if(g.moved)attempt(selected,reach(g.start,q,g.origin))
    else if(!g.origin)park()
    else if(!parked)attempt(selected,tip)
    else if(!g.direct){
      const other=pick(q)
      if(other&&other!==selected)liftPart(other)
    }
  }
  if(g.kind==='orbit'&&!g.moved&&selected){parked=false;attempt(selected,q)}
  if(g.kind==='wheel'&&!g.moved){
    speed=clamp(Math.max(0,speed)+4.8,4.8,15)
    sound('tick');dirty=true
  }
  ui()
})
main.addEventListener('pointercancel',e=>{
  if(gesture?.id!==e.pointerId)return
  if(gesture.kind==='lift')park()
  gesture=null;ui()
})
$('#sound').onclick=e=>e.currentTarget.classList.toggle('off',!toggle())
$('#hand').onclick=()=>{
  main.classList.toggle('left-hand')
  if(parked)park()
  sound('tick');dirty=true
}
$('#pick').onclick=()=>{
  if(animation||gesture)return
  const remaining=s.parts.filter(p=>!installed.has(p.name))
  if(!remaining.length)return
  liftPart(selected?remaining[(remaining.indexOf(selected)+1)%remaining.length]:
    remaining.find(p=>allowed(p,installed))??remaining[0])
  ui()
}
$('#rotate').onclick=rotate
$('#putback').onclick=()=>{if(selected&&!animation&&!gesture)attempt(selected,tip,true)}
$('#reset').onclick=()=>{yaw=s.yaw;elev=s.elev;updateCamera();sound('tick')}
$('#play').onclick=()=>{sound('tick');start(s.id%3+1)}
levels.forEach((b,i)=>b.onclick=()=>{sound('tick');start(i+1)})
window.addEventListener('resize',resize)
window.addEventListener('contextmenu',e=>e.preventDefault())
start(1)
requestAnimationFrame(frame)
window.__KINETIC_TEST__={
  state:()=>({stage:s.id,lastDrop,yaw,elev,split,tip,parked,gesture:gesture?.kind,grip:project(pos(s.solids.find(o=>o.name==="handle4").pose(angle))),installed:[...installed],complete:installed.size===s.parts.length,selected:selected?.name,angle,speed,busy:!!animation,
    parts:s.parts.map(p=>({name:p.name,turn:p.turn,placedTurn:p.placedTurn,sym:p.sym,part:tray(p),socket:socket(p)}))}),
  drop(name,q){selected=s.parts.find(p=>p.name===name);return attempt(selected,q??socket(selected))},
  rotate,crank(a){speed=0;turn(a);place()},
  transforms:()=>Object.fromEntries(s.solids.filter(o=>o.mesh.visible).map(o=>[o.name,o.mesh.matrix.toArray()])),
  macro(){macro=true;main.classList.add('macro');yaw=.66;elev=.49;resize()}
}
