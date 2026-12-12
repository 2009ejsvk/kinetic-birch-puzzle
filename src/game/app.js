import {Vector3,Raycaster,Plane,Quaternion,Euler,Matrix4} from 'three'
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
const {renderer,camera,populate,lightJoints,setGhosts,sceneFlags,url,draw,burst,dust,resizeEffects}=studio(main)
const reticle=$('#aim')
const V=(...a)=>new Vector3(...a),pos=m=>V().setFromMatrixPosition(m)
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v))
const completed=new Set(),pointers=new Map()
const manual=$('#manual'),guide=$('#guide'),blueprintEl=$('#blueprint')
let targetJoint,hoverPos,focus,zoom=1,zoomGoal=1,pinch,camQ=new Quaternion()
let s,installed,selected,gesture,animation,yaw,elev,angle,speed,width,height,split,scale,macro=false,activeStage=1,loadSeq=0
let lastDrop,tip,parked,dirty=true,last=0,tickTime=0,prereqTimer
const quatFromYawElev=(y,e)=>new Quaternion().setFromEuler(new Euler(-e,y,0,'YXZ'))
function syncYawElevFromQuat(){
  const dir=V(0,0,1).applyQuaternion(camQ)
  elev=Math.asin(clamp(dir.y,-1,1))
  yaw=Math.atan2(dir.x,dir.z)
}
const worldCenter=(p,a=angle)=>cartridge&&p?.localCenter?V(...p.localCenter).applyMatrix4(p.pose(a)):pos(p.pose(a))
const worldCenterFromMatrix=(p,m)=>cartridge&&p?.localCenter?V(...p.localCenter).applyMatrix4(m):pos(m)
function originForCenter(p,rotMat,centerWorld){
  if(!cartridge||!p?.localCenter)return centerWorld.clone()
  const r=new Matrix4().extractRotation(rotMat)
  return centerWorld.clone().sub(V(...p.localCenter).applyMatrix4(r))
}
const matchesPart=(p,joint)=>!!p&&!!joint&&(joint===p||(!!cartridge&&!!p.equiv&&joint.equiv===p.equiv))
const snapRadius=isParked=>cartridge?(isParked?72:clamp(scale*26,56,84)):(isParked?58:clamp(scale*16,44,58))
const hoverLift=joint=>cartridge?Math.min(28,Math.max(16,(joint.insert?.travel??40)*.42)):14
const isPartReady=p=>allowed(p,installed)||(!!cartridge&&!!p.equiv&&s.parts.some(o=>!installed.has(o.name)&&o.equiv===p.equiv&&allowed(o,installed)))
function swapTraySlot(a,b){
  for(const k of ['x','y','contour','sheetAngle','partEl','voidEl']){
    const tmp=a[k];a[k]=b[k];b[k]=tmp
  }
}
function flashPrereqs(joint){
  clearTimeout(prereqTimer)
  const missing=(joint.requires??[]).filter(r=>!installed.has(r))
  for(const p of s.parts)p.partEl.classList.remove('prereq-flash')
  if(!missing.length)return
  void fret.getBoundingClientRect()
  for(const name of missing){
    const req=s.parts.find(x=>x.name===name)
    if(req&&!installed.has(req.name))req.partEl.classList.add('prereq-flash')
  }
  prereqTimer=setTimeout(()=>{for(const p of s?.parts??[])p.partEl.classList.remove('prereq-flash')},1250)
}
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
  if(cartridge){
    camera.position.copy(target).add(V(0,0,425).applyQuaternion(camQ))
    camera.quaternion.copy(camQ)
  }else{
    camera.position.copy(target).addScaledVector(V(Math.sin(yaw)*Math.cos(elev),Math.sin(elev),Math.cos(yaw)*Math.cos(elev)),425)
    camera.lookAt(target)
  }
  camera.updateProjectionMatrix();camera.updateMatrixWorld()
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
  yaw=s.yaw;elev=s.elev;camQ=quatFromYawElev(yaw,elev);dust.visible=false
  clearTimeout(prereqTimer)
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
    const open=!installed.has(p.name)&&p!==selected
    p.partEl.style.display=open?'':'none'
    const ready=!cartridge||isPartReady(p)
    p.partEl.classList.toggle('ready',open&&ready)
    p.partEl.classList.toggle('locked',open&&!ready)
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
const socket=p=>project(worldCenter(p,angle))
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
  const cand=parked?targetJoint:nearestFor(p,q).joint
  if(!cand||!matchesPart(p,cand)||dist(q,socket(cand))>snapRadius(parked))return 'socket'
  if(!allowed(cand,installed))return 'order'
  if(p.turn%(4/cand.sym))return 'orientation'
  return 'fit'
}
function reach(g,q){
  const x=g.origin?g.origin.x+q.x-g.start.x:q.x
  const y=g.origin?g.origin.y+q.y-g.start.y:q.y-52
  return {x:clamp(x,24,width-24),y:clamp(y,36,height-30)}
}
function above(joint){
  return worldCenter(joint,angle).add(glide(joint,angle).setLength(hoverLift(joint)))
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
  if(cartridge){
    const match=open.find(o=>matchesPart(p,o)&&allowed(o,installed))??open.find(o=>matchesPart(p,o))??open[0]
    aim(match)
  }else{
    aim(open.includes(targetJoint)?targetJoint:open.find(o=>o!==p)??open[0])
  }
  speed=0;sound('punch');ui()
}
function nearestFor(p,q){
  let anyJoint,anyD=Infinity,matchJoint,matchD=Infinity,matchReady=false
  const rSnap=snapRadius(false)
  for(const other of s.parts){
    if(installed.has(other.name))continue
    const r=dist(q,socket(other))
    if(r<anyD){anyJoint=other;anyD=r}
    if(cartridge&&p&&matchesPart(p,other)){
      const ready=allowed(other,installed)
      const better=r<=rSnap&&(matchD>rSnap||(ready&&!matchReady)||(ready===matchReady&&r<matchD))
      if(better||(matchD>rSnap&&r<matchD)){matchJoint=other;matchD=r;matchReady=ready}
    }
  }
  if(cartridge&&matchJoint&&matchD<=rSnap)return {joint:matchJoint,d:matchD}
  return {joint:anyJoint,d:anyD}
}
const nearest=q=>cartridge&&selected?nearestFor(selected,q):nearestFor(null,q)
function loose(p,q){
  let orientPart=p
  if(cartridge&&targetJoint&&matchesPart(p,targetJoint)&&(parked||dist(q,socket(targetJoint))<=snapRadius(false))){
    orientPart=targetJoint
  }
  const m=seated(orientPart,angle,p.visTurn)
  const ctr=parked?hoverPos:screen(q.x,q.y,worldCenter(orientPart,angle)).addScaledVector(camera.getWorldDirection(V()),-liftDistance)
  return m.setPosition(originForCenter(orientPart,m,ctr))
}
function attempt(p,q,putback=false){
  const {joint,d}=nearestFor(p,q)
  const returning=putback||(!parked&&d>snapRadius(false))
  const fromBefore=loose(p,q)
  let activePart=p,result=returning?'return':fitting(p,q),path
  if(!returning&&cartridge&&joint&&joint!==p&&matchesPart(p,joint)&&!installed.has(joint.name)){
    if(result==='fit'||parked){
      swapTraySlot(p,joint)
      joint.turn=p.turn;joint.visTurn=p.visTurn;joint.turnGoal=p.turnGoal
      p.turn=p.visTurn=p.turnGoal=p.step
      activePart=selected=joint
      targetJoint=joint
    }
  }
  const from=activePart===p?fromBefore:loose(activePart,q)
  let cadTurn=activePart.turn,endTurn=activePart.turnGoal
  if(result==='fit'&&cartridge&&activePart.autoIndex){
    cadTurn=activePart.freeSpin?0:activePart.turn
    if(cadTurn===0)endTurn=Math.round(activePart.visTurn/4)*4
  }
  const teeth=s.id===2&&activePart.name==='P1'&&installed.has('P2')?18:s.id===3&&activePart.name==='P5'?16:0
  const endAngle=teeth?Math.round(angle*teeth/(2*PI))*2*PI/teeth:angle
  const staging=parked?(cartridge
    ?originForCenter(activePart,seated(activePart,endAngle,cadTurn),worldCenter(activePart,endAngle).addScaledVector(glide(activePart,endAngle).normalize(),hoverLift(activePart)))
    :above(activePart)):pos(from)
  if(!parked&&!returning){
    hoverPos=worldCenterFromMatrix(activePart,from)
    aim(targetJoint&&matchesPart(activePart,targetJoint)&&!installed.has(targetJoint.name)?targetJoint:(joint??activePart))
  }
  if(cartridge&&result==='order'){
    const cand=parked?targetJoint:joint
    if(cand)flashPrereqs(cand)
  }
  // A quick second tap can arrive halfway between sockets. Complete the
  // free hover glide before starting the collision-checked insertion.
  if(result==='fit'){
    const fromOffset=staging.clone().sub(pos(activePart.pose(endAngle)))
    if(cartridge){
      const savedTurn=activePart.turn;activePart.turn=cadTurn
      const dir=glide(activePart,endAngle).normalize(),stroke=dir.clone().multiplyScalar(activePart.insert.travel)
      const high=dir.clone().multiplyScalar(Math.max(activePart.insert.travel,liftDistance))
      path=[[fromOffset,stroke,V()],[fromOffset,high,stroke,V()],
        [fromOffset,fromOffset.clone().addScaledVector(dir,liftDistance),high,stroke,V()]]
        .find(c=>!obstruction(s,activePart,endAngle,installed,c))
      activePart.turn=savedTurn
    }else path=approach(s,activePart,endAngle,installed,fromOffset)
    if(!path)result='blocked'
  }
  const ok=result==='fit'
  if(!putback)lastDrop=result
  activePart.hint=result==='orientation'
  const glideTime=ok&&parked&&pos(from).distanceTo(staging)>.1?120:0
  animation={ok,p:activePart,now:performance.now(),result,from,path,startAngle:angle,endAngle,teeth,returning,glideTime,staging,
    startTurn:activePart.visTurn,endTurn,cadTurn}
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
  if(cartridge){
    if(selected&&!animation?.returning){
      const flash=animation&&!animation.ok?1:0
      const specs=s.parts.filter(o=>!installed.has(o.name)&&matchesPart(selected,o)).map(o=>({
        part:o,
        active:targetJoint===o||(!parked&&tip&&dist(tip,socket(o))<=snapRadius(false)),
        locked:!allowed(o,installed),
        flash
      }))
      setGhosts(specs,angle)
    }else setGhosts([],angle)
  }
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
  const {path,startAngle,endAngle,teeth,startTurn,endTurn,cadTurn}=animation
  const end=worldCenter(p,endAngle)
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
    const ease=1-(1-a)**3,showTurn=a<1?startTurn+(endTurn-startTurn)*ease:(cadTurn??p.turn)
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
      const cLocal=cartridge&&p.localCenter?V(...p.localCenter):V(cx,cy,0)
      const offset=cLocal.applyMatrix4(from).sub(pos(from))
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
      p.placedTurn=p.turn=cadTurn??p.turn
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
  else if(selected&&targetJoint&&zoom>1.05)goal.lerp(targetJoint.insert?.targetFocus?V(...targetJoint.insert.targetFocus):worldCenter(targetJoint,angle),clamp((zoom-1.05)*2,0,1))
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
  const ctr=cartridge&&selected.localCenter?V(...selected.localCenter).applyMatrix4(selected.mesh.matrix):pos(selected.mesh.matrix)
  return dist(q,project(ctr))<(cartridge?36:28)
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
    gesture=part?{kind:'lift',part}:{kind:'orbit',yaw,elev,prev:q}
  }else if(heldHit(q)){
    gesture={kind:'lift',origin:tip}
  }else{
    const hit=!selected&&crankHit(q)
    if(hit){
      gesture={kind:'wheel',...hit,theta:pointerAngle(q,hit),time:e.timeStamp}
    }else gesture={kind:'orbit',yaw,elev,prev:q}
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
    if(cartridge){
      const dx=q.x-g.prev.x,dy=q.y-g.prev.y
      g.prev=q
      const up=V(0,1,0).applyQuaternion(camQ),right=V(1,0,0).applyQuaternion(camQ)
      camQ.premultiply(new Quaternion().setFromAxisAngle(up,-dx*.0085))
        .premultiply(new Quaternion().setFromAxisAngle(right,-dy*.0085)).normalize()
      syncYawElevFromQuat()
    }else{
      yaw=g.yaw-x*.009;elev=clamp(g.elev+y*.007,.06,1.3)
    }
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
    if(d<=snapRadius(false)){aim(joint);attempt(selected,q)}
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
    remaining.find(p=>isPartReady(p))??remaining[0])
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
$('#reset').onclick=()=>{yaw=s.yaw;elev=s.elev;camQ=quatFromYawElev(yaw,elev);setZoom(1);updateCamera();sound('tick')}
function renderManual(){
  const blueprint=$('#blueprint')
  const group=(x,y,content)=>`<g transform="translate(${x} ${y})">${content}</g>`
  const path=d=>`<path d="${d}"/>`
  const dot=(x,y,r=3)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" stroke="none"/>`
  const arrow=(x,y)=>group(x,y,path('M-10 0H9M3-6l6 6-6 6'))
  const esc=str=>str.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')
  function icon(id,x,y,size){
    const svg=$('#'+id+' svg')
    return `<svg x="${x-size/2}" y="${y-size/2}" width="${size}" height="${size}" viewBox="${svg.getAttribute('viewBox')}">${svg.innerHTML}</svg>`
  }
  function decimate(ring,maxN=22){
    const pts=ring.slice(0,-1)
    if(pts.length<=maxN)return pts
    const step=Math.ceil(pts.length/maxN)
    return pts.filter((_,i)=>i%step===0)
  }
  if(cartridge){
    blueprint.setAttribute('viewBox','0 0 360 460')
    const sy=Math.sin(s.yaw),cy=Math.cos(s.yaw),se=Math.sin(s.elev),ce=Math.cos(s.elev)
    const fwd=V(sy*ce,se,cy*ce),right=V(cy,0,-sy),up=fwd.clone().cross(right).normalize()
    const proj=v=>[v.dot(right),-v.dot(up),v.dot(fwd)]
    const partByName=new Map(s.parts.map(p=>[p.name,p]))
    let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity
    const expand=(px,py)=>{if(px<minX)minX=px;if(px>maxX)maxX=px;if(py<minY)minY=py;if(py>maxY)maxY=py}
    const items=[],readyMarkers=[]
    for(const o of s.solids){
      const owner=o.part?partByName.get(o.part):null
      const status=!owner?'static':installed.has(owner.name)?'done':(allowed(owner,installed)||owner===selected)?'ready':'future'
      const explodeOff=status==='ready'?glide(owner,0).normalize().multiplyScalar(Math.min(24,Math.max(15,(owner.insert?.travel??40)*.4))):V()
      const rings=status==='ready'&&o===owner?[o.profile.outer,...o.profile.holes.slice(0,3)]:[o.profile.outer]
      const projectedRings=rings.map(r=>decimate(r,20).map(([rx,ry])=>{
        const w=V(rx,ry,0).applyMatrix4(o.rest).add(explodeOff)
        const [px,py,pz]=proj(w)
        expand(px,py)
        return [px,py,pz]
      }))
      const pts0=projectedRings[0]
      const depth=pts0.reduce((sum,pt)=>sum+pt[2],0)/(pts0.length||1)
      items.push({status,owner,projectedRings,depth})
    }
    for(const p of s.parts){
      if(installed.has(p.name)||!(allowed(p,installed)||p===selected))continue
      const sc=worldCenter(p,0),dir=glide(p,0).normalize()
      const ec=sc.clone().addScaledVector(dir,Math.min(24,Math.max(15,(p.insert?.travel??40)*.4)))
      const sPt=proj(sc),ePt=proj(ec)
      expand(sPt[0],sPt[1]);expand(ePt[0],ePt[1])
      readyMarkers.push({p,sPt,ePt})
    }
    const spanX=Math.max(1,maxX-minX),spanY=Math.max(1,maxY-minY)
    const k3=Math.min(324/spanX,178/spanY),cx3=(minX+maxX)/2,cy3=(minY+maxY)/2
    const tx=px=>180+(px-cx3)*k3,ty=py=>108+(py-cy3)*k3
    items.sort((a,b)=>a.depth-b.depth)
    let isoSvg=`<rect x="6" y="6" width="348" height="202" rx="12" fill="#f7ebd5" stroke="#9e6d42" stroke-width="1.2" stroke-opacity=".58"/>`
    isoSvg+=`<path d="M18 18h10M18 18v10M342 18h-10M342 18v10M18 196h10M18 196v-10M342 196h-10M342 196v-10" stroke="#b8895b" stroke-width="1" opacity=".55"/>`
    for(const it of items){
      const d=it.projectedRings.map(r=>'M'+r.map(([px,py])=>tx(px).toFixed(1)+','+ty(py).toFixed(1)).join('L')+'Z').join('')
      if(it.status==='static'){
        isoSvg+=`<path d="${d}" fill="#c6a076" fill-opacity=".22" stroke="#7a4e2c" stroke-opacity=".55" stroke-width=".65"/>`
      }else if(it.status==='done'){
        isoSvg+=`<path d="${d}" fill="#e9c487" stroke="#5c3318" stroke-width=".9"/>`
      }else if(it.status==='future'){
        isoSvg+=`<path d="${d}" fill="none" stroke="#996e46" stroke-opacity=".26" stroke-dasharray="2.5 2.5" stroke-width=".55"/>`
      }else{
        const fill=it.owner===selected?'#ffd166':'#ffba49'
        isoSvg+=`<path d="${d}" fill="${fill}" fill-opacity=".88" fill-rule="evenodd" stroke="#853506" stroke-width="1.2"/>`
      }
    }
    for(const {sPt,ePt} of readyMarkers){
      const sx=tx(sPt[0]),sy=ty(sPt[1]),ex=tx(ePt[0]),ey=ty(ePt[1])
      const dx=sx-ex,dy=sy-ey,len=Math.hypot(dx,dy)
      isoSvg+=`<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="3.6" fill="#ffe19e" stroke="#a64506" stroke-width="1.35"/>`
      if(len>6){
        const ux=dx/len,uy=dy/len,hx=sx-ux*4,hy=sy-uy*4,nx=-uy,ny=ux
        const b1x=hx-ux*5.5+nx*3.4,b1y=hy-uy*5.5+ny*3.4
        const b2x=hx-ux*5.5-nx*3.4,b2y=hy-uy*5.5-ny*3.4
        isoSvg+=`<path d="M${ex.toFixed(1)},${ey.toFixed(1)}L${hx.toFixed(1)},${hy.toFixed(1)}" stroke="#b84e08" stroke-width="1.45" stroke-dasharray="3 2.5"/>`
        isoSvg+=`<path d="M${hx.toFixed(1)},${hy.toFixed(1)}L${b1x.toFixed(1)},${b1y.toFixed(1)}L${b2x.toFixed(1)},${b2y.toFixed(1)}Z" fill="#b84e08" stroke="none"/>`
      }
    }
    const maxTier=Math.max(1,...s.parts.map(p=>p.tier??1))
    const tierRows=[]
    for(let t=1;t<=maxTier;t++){
      const g=s.parts.filter(p=>(p.tier??1)===t)
      if(g.length)tierRows.push([t,g])
    }
    const T=tierRows.length,gap=6,y0=216,totalH=238,rowH=(totalH-gap*(T-1))/T
    let boardSvg=''
    tierRows.forEach(([tierVal,rowParts],ti)=>{
      const ry=y0+ti*(rowH+gap),cy=ry+rowH/2
      const rowReady=rowParts.some(p=>!installed.has(p.name)&&isPartReady(p))
      const pipCol=rowReady?'#b84e08':'#8a5b34'
      for(let d=0;d<tierVal;d++){
        boardSvg+=`<circle cx="15" cy="${(cy+(d-(tierVal-1)/2)*5.4).toFixed(1)}" r="2" fill="${pipCol}" stroke="none"/>`
      }
      if(ti<T-1){
        const ay=(ry+rowH+gap/2).toFixed(1)
        boardSvg+=`<path d="M12 ${ay}l3 3.2 3-3.2" stroke="#a47444" stroke-width="1.35" fill="none"/>`
      }
      const n=rowParts.length,cGap=5,availW=324
      const cardW=Math.min(82,(availW-cGap*(n-1))/n),cardH=rowH
      rowParts.forEach((p,pi)=>{
        const cx=28+pi*(cardW+cGap)+cardW/2
        const done=installed.has(p.name),isSel=p===selected,ready=!done&&isPartReady(p)
        const safeName=esc(p.name)
        const bg=isSel?'fill="#ffe29c" stroke="#c75908" stroke-width="1.8"':
          ready?'fill="#fff6df" stroke="#c87a24" stroke-width="1.35"':
          done?'fill="#edd6b0" fill-opacity=".62" stroke="#8b623f" stroke-opacity=".55" stroke-width="1"':
          'fill="#efe2cb" fill-opacity=".42" stroke="#99704a" stroke-opacity=".45" stroke-dasharray="2.5 2.5" stroke-width="1"'
        const shape=trayShape(p),box=bounds(shape)
        const k=Math.min((cardW-10)/box.w,(cardH-10)/box.h)
        const fillShape=done?'#d2b07d':(ready||isSel)?'#ffcb6d':'#dec193'
        let inner=`<rect x="${(-cardW/2).toFixed(1)}" y="${(-cardH/2).toFixed(1)}" width="${cardW.toFixed(1)}" height="${cardH.toFixed(1)}" rx="7" ${bg}/>`
        inner+=`<path class="m-shape" data-part="${safeName}" transform="scale(${k.toFixed(4)}) translate(${(-box.cx).toFixed(2)} ${box.cy.toFixed(2)})" d="${pathData(shape)}" fill="${fillShape}" fill-rule="evenodd" stroke-width="1.2"/>`
        if(done){
          inner+=group((cardW/2-8).toFixed(1),(cardH/2-8).toFixed(1),'<g class="checked" stroke="#fff2cf"><circle r="7" fill="#925323" stroke="none"/><path d="M-3.5 0l2.6 2.6 4.8-5.2" stroke-width="1.6"/></g>')
        }else if(ready){
          inner+=`<circle cx="${(cardW/2-6).toFixed(1)}" cy="${(-cardH/2+6).toFixed(1)}" r="2.7" fill="#d9670a" stroke="none"/>`
        }
        boardSvg+=`<g class="m-part" data-pick="${safeName}" transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)})">${inner}</g>`
      })
    })
    blueprint.innerHTML=isoSvg+boardSvg
    return
  }
  blueprint.setAttribute('viewBox','0 0 360 370')
  function part(index,x,y,tier,w=66,h=66){
    const p=s.parts[index-1],shape=trayShape(p)
    const box=bounds(shape),k=Math.min(w/box.w,h/box.h)
    const safeName=esc(p.name)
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
  if(s.id===1){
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
blueprintEl.onclick=e=>{
  if(!cartridge)return
  const card=e.target.closest('[data-pick]')
  if(!card)return
  const p=s.parts.find(x=>x.name===card.dataset.pick)
  if(!p||installed.has(p.name))return
  toggleManual()
  liftPart(p)
  const dir=glide(p,0).normalize(),viewDir=V(0,0,1).applyQuaternion(camQ)
  if(dir.dot(viewDir)<-0.15){
    yaw=Math.atan2(dir.x,dir.z)
    elev=clamp(Math.asin(clamp(dir.y,-.9,.9)),-.45,.55)
    camQ=quatFromYawElev(yaw,elev)
    updateCamera()
  }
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
  state:()=>({stage:legacyMode?s.id:activeStage,stageId:s.id,campaign:CAMPAIGN,zoom,zoomGoal,target:targetJoint?.name??null,manualOpen:!manual.hidden,held:parked?project(hoverPos):null,lastDrop,yaw,elev,
    camUpY:cartridge?V(0,1,0).applyQuaternion(camQ).y:1,...sceneFlags(),
    split,tip,parked,gesture:gesture?.kind,grip:cartridge?null:project(pos(s.solids.find(o=>o.name==="handle4").pose(angle))),installed:[...installed],complete:installed.size===s.parts.length,selected:selected?.name,angle,speed,busy:!!animation,
    parts:s.parts.map(p=>({name:p.name,turn:p.turn,placedTurn:p.placedTurn,sym:p.sym,tier:p.tier??1,equiv:p.equiv??null,part:tray(p),socket:socket(p)}))}),
  loadStage,
  drop(name,q){selected=s.parts.find(p=>p.name===name);if(q)parked=false;return attempt(selected,q??socket(selected))},
  rotate,crank(a){speed=0;turn(a);place()},
  transforms:()=>Object.fromEntries(s.solids.filter(o=>o.mesh.visible).map(o=>[o.name,(o.batched?o.pose(angle):o.mesh.matrix).toArray()])),
  metrics:()=>({calls:renderer.info.render.calls,triangles:renderer.info.render.triangles}),
  view(y,e,detail=false){
    yaw=y;elev=e;camQ=quatFromYawElev(yaw,elev)
    if(cartridge){
      const c=s.blueprint.camera,d=detail?c.detail:null
      s.focus=d?.focus??c.focus;s.view=d?.width??c.view;s.height=d?.height??c.height
      focus=V(...s.focus);zoomGoal=zoom=1
    }
    updateCamera()
  },
  macro(){macro=true;main.classList.add('macro');yaw=.66;elev=.49;resize()}
}
