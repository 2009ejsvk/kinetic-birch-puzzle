import {Vector3,Raycaster,Plane} from 'three'
import {loadCartridge} from '../cad/cartridge.js'
import {approach,obstruction,seated,glide,liftDistance} from '../cad/clearance.js'
import {stage,allowed,sheetPath} from '../cad/stages.js'
import {pathData,bounds,PI} from '../cad/shapes.js'
import {createBirchFoley} from '../audio/birchFoley.js'
import {studio} from './studio.js'

const $=q=>document.querySelector(q),main=$('main'),bench=$('#bench'),fret=$('#fret')
const levels=[...document.querySelectorAll('#levels button')]
const CAMPAIGN=['biplane','theatre','gondola','tourbillon','lighthouse','orrery']
const params=new URLSearchParams(location.search)
const legacyMode=params.get('legacy')==='1'
const singleId=params.get('puzzle')
const cartridgeCache=new Map()
const fetchCartridge=id=>(cartridgeCache.has(id)||cartridgeCache.set(id,loadCartridge(id)),cartridgeCache.get(id))
let cartridge=singleId?await fetchCartridge(singleId):!legacyMode?await fetchCartridge(CAMPAIGN[0]):null
const foley=createBirchFoley()
const unlock=()=>foley.unlock()
const toggle=()=>{foley.setMuted(!foley.isMuted());return !foley.isMuted()}
const {renderer,camera,populate,lightJoints,url,draw,burst,dust,resizeEffects}=studio(main)
const reticle=$('#aim')
const V=(...a)=>new Vector3(...a),pos=m=>V().setFromMatrixPosition(m)
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v))
const completed=new Set(),pointers=new Map()
const manual=$('#manual'),guide=$('#guide')
let targetJoint,hoverPos,focus,zoom=1,zoomGoal=1,pinch
let s,installed,selected,gesture,animation,yaw,elev,angle,speed,width,height,split,scale,macro=false,activeStage=1,loadSeq=0
let lastDrop,tip,parked,dirty=true,last=0,tickTime=0
function sound(kind){
  if(kind==='punch')foley.popFromSheet(1)
  else if(kind==='tick')foley.slideWood(.45)
  else if(kind==='snap')foley.seatMortise(1.1,Math.max(1,installed?.size??1))
  else if(kind==='gear')foley.gearTick(Math.max(.6,Math.abs(speed??0)*.45),16)
  else if(kind==='stop')foley.popFromSheet(2.2)
  else if(kind==='complete')foley.awakenChord()
}
function resize(){
  width=main.clientWidth;height=main.clientHeight;split=bench.clientHeight
  renderer.setSize(width,height);resizeEffects(width,height)
  updateCamera()
}
function updateCamera(){
  scale=macro?Math.min(width/145,height/149):zoom*Math.min(width/s.view,(split-22)/(s.height??119))
  const center=macro?height*.5:split*.505
  Object.assign(camera,{left:-width/(2*scale),right:width/(2*scale),top:center/scale,bottom:(center-height)/scale})
  const target=focus
  camera.position.copy(target).addScaledVector(V(Math.sin(yaw)*Math.cos(elev),Math.sin(elev),Math.cos(yaw)*Math.cos(elev)),425)
  camera.lookAt(target);camera.updateProjectionMatrix();camera.updateMatrixWorld()
  if(parked)tip=socket(targetJoint)
  dirty=true
}
function project(v){
  const p=v.clone().project(camera)
  return {x:(1+p.x)*width/2,y:(1-p.y)*height/2}
}
function screen(x,y,v){
  return V(x*2/width-1,1-y*2/height,v.clone().project(camera).z).unproject(camera)
}
function trayShape(p){
  if(p.sheetAngle==null)return sheetPath(p)
  return sheetPath({...p,step:p.sheetAngle*2/PI})
}
function start(id){
  s=cartridge??stage(id);installed=new Set();s.driveState.installed=installed;lastDrop=null;angle=speed=0;selected=gesture=animation=null
  if(legacyMode)activeStage=s.id
  yaw=s.yaw;elev=s.elev;dust.visible=false
  tip=targetJoint=hoverPos=pinch=null;parked=false
  zoom=zoomGoal=1;focus=V(...s.focus);pointers.clear()
  populate(s.solids,s.id,s)
  $('#levels').hidden=!!singleId
  const [w,h]=s.sheet
  fret.setAttribute('viewBox','0 0 '+w+' '+h)
  fret.innerHTML='<defs><filter id="recess" x="-15%" y="-15%" width="130%" height="130%"><feOffset dy="1.3" dx=".5"/><feGaussianBlur stdDeviation=".42"/><feComposite in2="SourceAlpha" operator="arithmetic" k2="-1" k3="1" result="prev"/><feFlood flood-color="#341909"/><feComposite in2="prev" operator="in"/><feComposite in2="SourceGraphic" operator="over"/></filter><pattern id="wood" patternUnits="userSpaceOnUse" width="'+w+'" height="'+h+'"><image href="'+url+'" width="'+w+'" height="'+h+'" preserveAspectRatio="none"/></pattern></defs>'
  for(const p of s.parts){
    p.turn=p.turnGoal=p.visTurn=p.step
    const cut=trayShape(p)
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
  levels.forEach((b,i)=>{b.hidden=legacyMode&&i>=3;b.classList.toggle('active',i+1===activeStage);b.classList.toggle('done',completed.has(i+1))})
  const busy=animation?.ok||animation?.returning
  $('#controls').classList.toggle('holding',!!selected)
  $('#play').hidden=remaining.length!==0
  $('#wheel').hidden=!!selected
  $('#pick').hidden=!!busy||remaining.length===0|| (!!selected&&remaining.length<=1)
  $('#target').hidden=!selected||!!busy||remaining.length<=1
  $('#putback').hidden=$('#rotate').hidden=$('#seat').hidden=!selected||!!busy
  $('#rotate').classList.toggle('hint',!!selected?.hint)
  $('#zoom').classList.toggle('active',zoomGoal>1.05)
  const carrying=gesture?.kind==='lift'&&gesture.moved
  main.classList.toggle('carrying',!!carrying||!!animation?.returning)
  reticle.hidden=!selected||!!busy
  reticle.classList.toggle('joint',parked)
  if(!manual.hidden)renderManual()
  dirty=true
}
function canHandle(){
  if(gesture||pinch||animation?.ok||animation?.returning||!manual.hidden)return false
  if(animation){animation=null;dirty=true} // Interrupt a rejection bounce.
  return true
}
function rotate(){
  if(!selected||!canHandle())return
  selected.turn=(selected.turn+1)%4
  selected.turnGoal++
  sound('tick')
  if(selected.hint&&fitting(selected,tip)==='fit')attempt(selected,tip)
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
    if(installed.has(p.name)||p===selected)continue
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
function openSockets(){
  return s.parts.filter(p=>!installed.has(p.name)).sort((a,b)=>socket(a).x-socket(b).x||socket(a).y-socket(b).y)
}
function fitting(p,q){
  if((parked?targetJoint:nearest(q).joint)!==p||dist(q,socket(p))>(parked?58:clamp(scale*16,44,58)))return 'socket'
  if(!allowed(p,installed))return 'order'
  if(p.turn%(4/p.sym))return 'orientation'
  return 'fit'
}
function reach(g,q){
  const x=g.origin?g.origin.x+q.x-g.start.x:q.x
  const y=g.origin?g.origin.y+q.y-g.start.y:q.y-52
  return {x:clamp(x,24,width-24),y:clamp(y,36,height-30)}
}
function above(joint){
  return pos(joint.pose(angle)).add(glide(joint,angle).setLength(14))
}
function aim(joint){
  targetJoint=joint;parked=true;tip=socket(joint)
  selected.hint=false
  hoverPos??=above(joint)
}
function liftPart(p){
  if(selected){
    selected.hint=false
    selected.visTurn=selected.turnGoal=selected.turn
    selected.partEl.classList.add('ready')
  }
  if(cartridge){angle=0;place()}
  p.visTurn=p.turnGoal=p.turn
  selected=p;selected.partEl.classList.remove('ready')
  const open=openSockets()
  hoverPos=null
  aim(open.includes(targetJoint)?targetJoint:open.find(o=>o!==p)??open[0])
  speed=0;sound('punch');ui()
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
  const m=seated(p,angle,p.visTurn)
  if(parked)return m.setPosition(hoverPos)
  // The joinery datum stays on the pointer ray until release.
  return m.setPosition(screen(q.x,q.y,pos(m)).addScaledVector(camera.getWorldDirection(V()),-liftDistance))
}
function attempt(p,q,putback=false){
  const {joint,d}=nearest(q)
  const returning=putback||(!parked&&d>clamp(scale*16,44,58))
  const from=loose(p,q)
  const staging=parked?above(p):pos(from)
  let result=returning?'return':fitting(p,q),path
  if(!parked&&!returning){
    hoverPos=pos(from)
    aim(joint)
  }
  // With the output already installed the unladen crank can be at an
  // arbitrary phase. Seat on the nearest input tooth, keeping the driven
  // components stationary throughout the small indexing motion.
  const teeth=s.id===2&&p.name==='P1'&&installed.has('P2')?18:s.id===3&&p.name==='P5'?16:0
  const endAngle=teeth?Math.round(angle*teeth/(2*PI))*2*PI/teeth:angle
  // A quick second tap can arrive halfway between sockets. Complete the
  // free hover glide before starting the collision-checked insertion.
  if(result==='fit'){
    const fromOffset=staging.clone().sub(pos(p.pose(endAngle)))
    if(cartridge){
      const dir=glide(p,endAngle).normalize(),stroke=dir.clone().multiplyScalar(p.insert.travel)
      const high=dir.clone().multiplyScalar(Math.max(p.insert.travel,liftDistance))
      path=[[fromOffset,stroke,V()],[fromOffset,high,stroke,V()],
        [fromOffset,fromOffset.clone().addScaledVector(dir,liftDistance),high,stroke,V()]]
        .find(c=>!obstruction(s,p,endAngle,installed,c))
    }else path=approach(s,p,endAngle,installed,fromOffset)
    if(!path)result='blocked'
  }
  const ok=result==='fit'
  if(!putback)lastDrop=result
  p.hint=result==='orientation'
  const glideTime=ok&&parked&&pos(from).distanceTo(staging)>.1?120:0
  animation={ok,p,now:performance.now(),result,from,path,startAngle:angle,endAngle,teeth,returning,glideTime,staging,
    startTurn:p.visTurn,endTurn:p.turnGoal}
  gesture=null;speed=0
  if(!ok)sound(putback?'tick':'stop')
  ui()
  return result
}
function place(){
  for(const o of s.solids){
    if(o.batched)continue
    o.mesh.visible=!o.part||installed.has(o.part)
    o.mesh.matrix.copy(seated(o,angle));o.mesh.matrixWorldNeedsUpdate=true
    const mat=o.mesh.material[0]??o.mesh.material
    mat.emissive.setHex(0)
  }
  $('#wheel svg').style.transform='rotate('+(-angle)+'rad)'
  $('#wheel i').style.transform='rotate('+(-angle)+'rad)'
  lightJoints(installed,!!selected&&!animation?.returning,targetJoint?.name,.55)
}
function positionAssembly(p,rootMatrix,refAngle=angle){
  const xform=rootMatrix.clone().multiply(p.pose(refAngle).clone().invert())
  for(const o of s.solids){
    if(o.part!==p.name)continue
    o.mesh.visible=true
    o.mesh.matrix.copy(xform).multiply(o.pose(refAngle))
    o.mesh.matrixWorldNeedsUpdate=true
  }
}
function animate(now){
  const {p,ok,from,returning,result}=animation
  const elapsed=Math.max(0,now-animation.now)
  const t=clamp((elapsed-animation.glideTime)/(ok?355:returning?350:245),0,1)
  const {path,startAngle,endAngle,teeth,startTurn,endTurn}=animation
  const end=pos(p.pose(endAngle))
  p.mesh.visible=true
  if(elapsed<animation.glideTime){
    const u=clamp(elapsed/animation.glideTime,0,1)
    positionAssembly(p,from.clone().setPosition(pos(from).lerp(animation.staging,1-(1-u)**3)))
  }else if(ok){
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
    const root=seated(p,endAngle,showTurn)
    positionAssembly(p,root.setPosition(pos(root).add(offset)),endAngle)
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
    positionAssembly(p,from.clone().setPosition(lift))
    const flash=result==='return'?0:Math.max(0,1-t*1.6)
    const mat=p.mesh.material[0]??p.mesh.material
    mat.emissive.setRGB(.36*flash,.095*flash,0)
    if(!returning)lightJoints(installed,true,targetJoint.name,.55+.45*flash)
  }
  if(t>=1){
    if(ok){
      if(teeth)s.driveState.index=endAngle
      p.placedTurn=p.turn
      installed.add(p.name)
      burst(end,now);sound('snap')
      if(installed.size===s.parts.length){completed.add(activeStage);speed=2.5;sound('complete')}
    }
    if(ok||returning){p.visTurn=p.turnGoal=p.turn;selected=tip=hoverPos=null;parked=false;if(ok)targetJoint=null}
    animation=null;ui();place()
  }
}
function frame(now){
  const dt=clamp((now-last)/1000,0,.04);last=now
  const goal=V(...s.focus)
  if(gesture?.kind==='lift'&&gesture.moved)goal.copy(focus)
  else if(selected&&targetJoint&&zoom>1.05)goal.lerp(targetJoint.insert?.targetFocus?V(...targetJoint.insert.targetFocus):pos(targetJoint.pose(angle)),clamp((zoom-1.05)*2,0,1))
  if(zoom!==zoomGoal||!focus.equals(goal)){
    const blend=1-Math.exp(-dt*14)
    zoom+=(zoomGoal-zoom)*blend
    if(Math.abs(zoomGoal-zoom)<.001)zoom=zoomGoal
    focus.lerp(goal,blend)
    if(focus.distanceToSquared(goal)<.0001)focus.copy(goal)
    updateCamera()
  }
  if(parked&&!animation){
    const dest=above(targetJoint)
    if(!hoverPos.equals(dest)){
      hoverPos.lerp(dest,1-Math.exp(-dt*18))
      if(hoverPos.distanceToSquared(dest)<.0001)hoverPos.copy(dest)
      dirty=true
    }
  }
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
      positionAssembly(selected,loose(selected,tip))
      if(!reticle.hidden){
        const q=tip
        reticle.style.transform='translate('+q.x+'px,'+q.y+'px)'
      }
    }
    draw(now,angle)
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
  if(cartridge)return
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
  const meshes=s.solids.filter(o=>o.part===selected.name&&o.mesh.visible).map(o=>o.mesh)
  for(const m of meshes)m.updateMatrixWorld()
  ray(q)
  if(raycaster.intersectObjects(meshes,false).length>0)return true
  return dist(q,project(pos(selected.mesh.matrix)))<28
}
function pointerAngle(q,g){
  if(g.plane&&Math.abs(ray(q).direction.z)>.14){
    const p=raycaster.ray.intersectPlane(g.plane,V()).sub(g.pivot)
    return Math.atan2(p.y,p.x)
  }
  return wheelAngle(q,g.center)
}
function setZoom(value){
  zoomGoal=clamp(value,.8,2.3)
  $('#zoom').classList.toggle('active',zoomGoal>1.05)
  dirty=true
}
function cancelGesture(){
  if(gesture?.kind==='lift'&&gesture.moved){
    hoverPos=null
    aim(targetJoint)
  }
  gesture=null;ui()
}
main.addEventListener('pointerdown',e=>{
  unlock()
  const wheel=$('#wheel')
  if(!manual.hidden||e.target.closest('button')&&!wheel.contains(e.target))return
  const q=point(e)
  pointers.set(e.pointerId,q)
  main.setPointerCapture(e.pointerId)
  if(pointers.size>=2){
    if(pointers.size===2){
      cancelGesture()
      pinch={zoom:zoomGoal,distance:Math.max(1,dist(...pointers.values()))}
    }
    return
  }
  if(!canHandle())return
  if(wheel.contains(e.target)){
    const b=wheel.getBoundingClientRect(),center=point({clientX:b.left+b.width/2,clientY:b.top+b.height/2})
    gesture={kind:'wheel',center,theta:wheelAngle(q,center),time:e.timeStamp}
  }else if(q.y>=split){
    const part=pick(q)
    gesture=part?{kind:'lift',part}:{kind:'orbit',yaw,elev}
  }else if(heldHit(q)){
    gesture={kind:'lift',origin:tip}
  }else{
    const hit=!selected&&crankHit(q)
    if(hit){
      gesture={kind:'wheel',...hit,theta:pointerAngle(q,hit),time:e.timeStamp}
    }else gesture={kind:'orbit',yaw,elev}
  }
  Object.assign(gesture,{start:q,id:e.pointerId,moved:false})
})
main.addEventListener('pointermove',e=>{
  if(!pointers.has(e.pointerId))return
  const q=point(e)
  pointers.set(e.pointerId,q)
  if(pinch){
    if(pointers.size===2)setZoom(pinch.zoom*dist(...pointers.values())/pinch.distance)
    return
  }
  const g=gesture
  if(!g||g.id!==e.pointerId)return
  const x=q.x-g.start.x,y=q.y-g.start.y
  if(!g.moved&&Math.hypot(x,y)>6){
    g.moved=true
    if(g.kind==='lift'){
      if(g.part)liftPart(g.part)
      parked=false;selected.hint=false;ui()
    }
  }
  if(g.kind==='lift'&&g.moved){
    tip=reach(g,q)
    targetJoint=nearest(tip).joint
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
function releasePointer(e){
  pointers.delete(e.pointerId)
  if(!pointers.size)pinch=null
}
main.addEventListener('pointerup',e=>{
  releasePointer(e)
  const g=gesture
  if(!g||g.id!==e.pointerId)return
  const q=point(e)
  gesture=null
  if(g.kind==='lift'){
    if(g.moved)attempt(selected,reach(g,q))
    else if(g.part)liftPart(g.part)
    else attempt(selected,tip)
  }
  if(g.kind==='orbit'&&!g.moved&&selected&&g.start.y<split){
    const {joint,d}=nearest(q)
    if(d<=58){aim(joint);attempt(selected,q)}
  }
  if(g.kind==='wheel'&&!g.moved){
    speed=clamp(Math.max(0,speed)+4.8,4.8,15)
    sound('tick');dirty=true
  }
  ui()
})
main.addEventListener('pointercancel',e=>{
  releasePointer(e)
  if(gesture?.id===e.pointerId)cancelGesture()
})
main.addEventListener('wheel',e=>{
  e.preventDefault()
  if(manual.hidden)setZoom(zoomGoal*Math.exp(-e.deltaY*.0012))
},{passive:false})
$('#sound').onclick=e=>e.currentTarget.classList.toggle('off',!toggle())
$('#hand').onclick=()=>{
  main.classList.toggle('left-hand')
  sound('tick');dirty=true
}
$('#pick').onclick=()=>{
  if(!canHandle())return
  const remaining=s.parts.filter(p=>!installed.has(p.name))
  if(!remaining.length)return
  liftPart(selected?remaining[(remaining.indexOf(selected)+1)%remaining.length]:
    remaining.find(p=>allowed(p,installed))??remaining[0])
}
$('#target').onclick=()=>{
  if(!selected||!canHandle())return
  const open=openSockets()
  aim(open[(open.indexOf(targetJoint)+1)%open.length])
  sound('tick');ui()
}
$('#seat').onclick=()=>{if(selected&&canHandle())attempt(selected,tip)}
$('#rotate').onclick=rotate
$('#putback').onclick=()=>{if(selected&&canHandle())attempt(selected,tip,true)}
$('#zoom').onclick=()=>{setZoom(zoomGoal<1.3?1.55:zoomGoal<1.85?2.1:1);sound('tick')}
$('#reset').onclick=()=>{yaw=s.yaw;elev=s.elev;setZoom(1);updateCamera();sound('tick')}
function renderManual(){
  const blueprint=$('#blueprint')
  const group=(x,y,content)=>`<g transform="translate(${x} ${y})">${content}</g>`
  const path=d=>`<path d="${d}"/>`
  const dot=(x,y,r=3)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" stroke="none"/>`
  const arrow=(x,y)=>group(x,y,path('M-10 0H9M3-6l6 6-6 6'))
  function icon(id,x,y,size){
    const svg=$('#'+id+' svg')
    return `<svg x="${x-size/2}" y="${y-size/2}" width="${size}" height="${size}" viewBox="${svg.getAttribute('viewBox')}">${svg.innerHTML}</svg>`
  }
  function part(index,x,y,tier,w=66,h=66){
    const p=s.parts[index-1],shape=trayShape(p)
    const box=bounds(shape),k=Math.min(w/box.w,h/box.h)
    const safeName=p.name.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')
    let drawing=`<path data-part="${safeName}" transform="scale(${k}) translate(${-box.cx} ${box.cy})" d="${pathData(shape)}" fill="#edcc94" fill-rule="evenodd" stroke-width="${1.4/k}"/>`
    for(let i=0;i<tier;i++)drawing+=dot((i-(tier-1)/2)*9,-44)
    if(installed.has(p.name)){
      drawing+=group(w/2-4,28,'<g class="checked" stroke="#fff2cf"><circle r="11" fill="#925323"/>'+path('M-5 0l4 4 7-8')+'</g>')
    }else if(s.id===2&&index===1){
      drawing+=group(33,22,'<circle r="14" fill="#fff4d9"/>'+icon('rotate',0,0,25))
    }
    return group(x,y,drawing)
  }
  const rule='<path d="M10 222H350M10 300H350" stroke="#a47444" opacity=".55" stroke-dasharray="3 5" stroke-width="1.5"/>'
  let flow
  if(cartridge){
    const cols=Math.min(4,Math.max(1,Math.ceil(s.parts.length/2)))
    const rows=Math.ceil(s.parts.length/cols),dx=350/cols,dy=210/rows
    flow=s.parts.map((p,i)=>{
      const x=5+dx*(i%cols+.5),y=5+dy*(Math.floor(i/cols)+.5)
      return part(i+1,x,y,Math.min(5,p.requires.length+1),Math.min(74,dx*.64),Math.min(73,dy*.68))+
        (i%cols!==cols-1&&i+1<s.parts.length?arrow(x+dx/2,y):'')
    }).join('')
  }else if(s.id===1){
    const saddle=path('M-33 5l32-13L33 4 1 18zM-33 5v9L1 27l32-14V4M1 18v9M-18 4l7-3 7 3-7 3zM5 5l7-3 7 3-7 3zM-11-27v20m-5-5 5 5 5-5M12-27v20m-5-5 5 5 5-5')
    flow=part(1,54,110,1,92,70)+arrow(119,110)+group(179,110,saddle)+arrow(240,110)+icon('wheel',302,110,78)+group(302,110,path('M-32 12A34 34 0 1 1 31 15m-9-4 9 4 4-10'))
  }else if(s.id===2){
    // Enlarge the flat on the shaft so its orientation can be compared
    // with the bore, even on a narrow phone.
    const shaft=s.solids.find(o=>o.name==='D-flat').profile
    const detail='<circle r="30" fill="#ffefd3"/><path d="'+pathData(shaft)+'" transform="scale(6)" fill="#d4954b" stroke-width=".32"/>'
    flow=part(1,61,60,1,76,76)+part(2,61,166,1)+arrow(120,166)+part(3,180,166,2,65,78)+arrow(239,166)+part(4,300,166,3)
      +'<path d="M67 57L117 31H160" stroke-dasharray="3 5" stroke-width="1.4"/>'
      +group(180,60,'<g transform="rotate(90)">'+detail+'</g>')+icon('rotate',239,60,35)+group(300,60,detail)
  }else{
    flow=part(1,52,60,1,49,70)+part(2,121,60,1,49,70)+group(86,60,path('M-5 0H5M0-5V5'))+arrow(174,60)+part(6,262,60,2,126,76)
      +part(3,39,166,1,57)+arrow(85,166)+part(4,132,166,2,53)+arrow(180,166)+part(5,227,166,3,52)+arrow(273,166)+part(7,321,166,4,53,72)
  }
  const controls=['pick','target','rotate','seat'].map((id,i)=>{
    const x=40+i*93
    return group(x,261,'<circle r="24" fill="'+(i===3?'#e8b16d':'#ffefd3')+'"/>'+icon(id,0,0,34))+(i<3?arrow(x+46,261):'')
  }).join('')
  const drag=path('M-35-12h19m-13-6-6 6 6 6m47-6h18m-6-6 6 6-6 6M-5 16l-11-12q-2-6 4-4l6 5v-21q4-7 8 0v11l13 5v14l-4 6H-2z')
  const orbit=path('M-14-8 0-15 14-8V8L0 15-14 8zM-14-8 0 0 14-8M0 0v15M-20-3C-42 15 42 15 20-3m-1 7 1-7 7 2')
  blueprint.innerHTML=flow+rule+controls+group(47,336,drag)+arrow(99,336)+group(145,336,orbit)
    +dot(190,336,2)+icon('zoom',230,336,40)+dot(270,336,2)+icon('wheel',316,336,60)
}
function toggleManual(){
  if(gesture||pinch)return
  manual.hidden=!manual.hidden
  guide.setAttribute('aria-expanded',String(!manual.hidden))
  for(const el of document.querySelectorAll('#controls,#dock > :not(#guide)'))el.inert=!manual.hidden
  if(!manual.hidden)renderManual()
  sound('tick')
}
guide.onclick=$('#manualClose').onclick=toggleManual
async function loadStage(n){
  if(legacyMode){start(n);return}
  const idx=clamp(Math.round(n),1,CAMPAIGN.length)
  const pid=singleId??CAMPAIGN[idx-1]
  const seq=++loadSeq
  const c=await fetchCartridge(pid)
  if(seq!==loadSeq)return
  cartridge=c
  activeStage=singleId?1:idx
  start(activeStage)
}
manual.onclick=e=>{if(e.target===manual)toggleManual()}
$('#play').onclick=()=>{sound('tick');loadStage(legacyMode?s.id%3+1:singleId?1:activeStage%CAMPAIGN.length+1)}
levels.forEach((b,i)=>b.onclick=()=>{sound('tick');loadStage(i+1)})
window.addEventListener('resize',resize)
window.addEventListener('contextmenu',e=>e.preventDefault())
start(1)
requestAnimationFrame(frame)
window.__KINETIC_TEST__={
  state:()=>({stage:legacyMode?s.id:activeStage,stageId:s.id,campaign:CAMPAIGN,zoom,zoomGoal,target:targetJoint?.name??null,manualOpen:!manual.hidden,held:parked?project(hoverPos):null,lastDrop,yaw,elev,split,tip,parked,gesture:gesture?.kind,grip:cartridge?null:project(pos(s.solids.find(o=>o.name==="handle4").pose(angle))),installed:[...installed],complete:installed.size===s.parts.length,selected:selected?.name,angle,speed,busy:!!animation,
    parts:s.parts.map(p=>({name:p.name,turn:p.turn,placedTurn:p.placedTurn,sym:p.sym,part:tray(p),socket:socket(p)}))}),
  loadStage,
  drop(name,q){selected=s.parts.find(p=>p.name===name);return attempt(selected,q??socket(selected))},
  rotate,crank(a){speed=0;turn(a);place()},
  transforms:()=>Object.fromEntries(s.solids.filter(o=>o.mesh.visible).map(o=>[o.name,(o.batched?o.pose(angle):o.mesh.matrix).toArray()])),
  metrics:()=>({calls:renderer.info.render.calls,triangles:renderer.info.render.triangles}),
  view(y,e,detail=false){
    yaw=y;elev=e
    if(cartridge){
      const c=s.blueprint.camera,d=detail?c.detail:null
      s.focus=d?.focus??c.focus;s.view=d?.width??c.view;s.height=d?.height??c.height
      focus=V(...s.focus);zoomGoal=zoom=1
    }
    updateCamera()
  },
  macro(){macro=true;main.classList.add('macro');yaw=.66;elev=.49;resize()}
}
