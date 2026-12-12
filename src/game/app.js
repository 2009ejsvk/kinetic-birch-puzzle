import {Vector3,Matrix4,Raycaster,Plane} from 'three'
import {approach,seated,liftDistance} from '../cad/clearance.js'
import {stage,allowed,sheetPath} from '../cad/stages.js'
import {pathData,bounds,PI} from '../cad/shapes.js'
import {unlock,toggle,sound} from '../audio/woodAudio.js'
import {studio} from './studio.js'

const $=q=>document.querySelector(q),main=$('main'),bench=$('#bench'),fret=$('#fret')
const levels=[...document.querySelectorAll('#levels button')]
const {renderer,camera,populate,url,draw,burst,dust}=studio(main)
const V=(...a)=>new Vector3(...a),pos=m=>V().setFromMatrixPosition(m)
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v))
const completed=new Set()
let s,installed,selected,gesture,animation,yaw,elev,angle,speed,width,height,split,scale,macro=false
let lastDrop,dirty=true,last=0,tickTime=0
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
  populate(s.solids)
  const [w,h]=s.sheet
  fret.setAttribute('viewBox','0 0 '+w+' '+h)
  fret.innerHTML='<defs><filter id="recess" x="-15%" y="-15%" width="130%" height="130%"><feOffset dy="1.3" dx=".5"/><feGaussianBlur stdDeviation=".42"/><feComposite in2="SourceAlpha" operator="arithmetic" k2="-1" k3="1" result="prev"/><feFlood flood-color="#341909"/><feComposite in2="prev" operator="in"/><feComposite in2="SourceGraphic" operator="over"/></filter><pattern id="wood" patternUnits="userSpaceOnUse" width="'+w+'" height="'+h+'"><image href="'+url+'" width="'+w+'" height="'+h+'" preserveAspectRatio="none"/></pattern></defs>'
  for(const p of s.parts){
    p.turn=p.step
    for(const k of ['void','part']){
      const el=document.createElementNS(fret.namespaceURI,'path')
      el.setAttribute('d',pathData(sheetPath(p)));el.setAttribute('class',k)
      el.setAttribute('fill-rule','evenodd')
      el.style.pointerEvents='none'
      fret.append(el);p[k+'El']=el
    }
  }
  ui();resize();place()
}
function ui(){
  for(const p of s.parts){
    const held=p===selected&&(gesture?.kind==='lift'||animation)
    p.partEl.style.display=installed.has(p.name)||held?'none':''
    p.partEl.classList.toggle('selected',p===selected)
    const angle=(p.turn-p.step)*-90
    // Only spin a loose part. Its fixed cut line stays at the punched orientation.
    p.partEl.setAttribute('transform',p===selected&&angle?'translate('+p.x+' '+p.y+') scale(.88) rotate('+angle+') translate('+(-p.x)+' '+(-p.y)+')':'')
  }
  levels.forEach((b,i)=>{b.classList.toggle('active',i+1===s.id);b.classList.toggle('done',completed.has(i+1))})
  $('#play').hidden=installed.size!==s.parts.length
  $('#rotate').hidden=!selected||!!animation
  dirty=true
}
function rotate(){
  if(!selected||animation)return
  selected.turn=(selected.turn+1)%4
  sound('tick');ui()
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
function pick(q){
  const pts=s.parts.filter(p=>!installed.has(p.name))
  const factor=fret.getScreenCTM().a
  let best=Infinity,choice=null
  for(const p of pts){
    const t=tray(p),{w,h}=bounds(sheetPath(p))
    const dx=Math.abs(t.x-q.x),dy=Math.abs(t.y-q.y)
    const score=Math.hypot(dx/Math.max(23,w*factor/2),dy/Math.max(23,h*factor/2))
    if(dx<=Math.max(21,w*factor/2+3)&&dy<=Math.max(21,h*factor/2+3)&&score<best){best=score;choice=p}
  }
  return choice
}
function fitting(p,q){
  const d=dist(q,socket(p))
  if(d>clamp(scale*7,16,24)||s.parts.some(other=>other!==p&&dist(q,socket(other))<d))return 'socket'
  if(!allowed(p,installed))return 'order'
  if(p.turn%(4/p.sym))return 'orientation'
  return 'fit'
}
function loose(p,q){
  const pose=p.pose(angle),anchor=pos(pose)
  const d=dist(q,socket(p)),t=clamp((d-16)/110,0,1)
  const {cx,cy}=bounds(p.profile)
  const m=pose.clone().multiply(new Matrix4().makeRotationZ(p.turn*PI/2))
  const offset=V(cx,cy,0).applyMatrix4(m).sub(anchor).multiplyScalar(t)
  const location=screen(q.x,q.y,anchor).sub(offset)
  // An orthographic lift clears the entire assembly along the viewing ray.
  m.setPosition(location.addScaledVector(camera.getWorldDirection(V()),-liftDistance))
  return m
}
function attempt(p,q){
  let result=fitting(p,q),path
  const from=loose(p,q)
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
  lastDrop=result
  animation={ok,p,q,now:performance.now(),result,from,path,startAngle:angle,endAngle,teeth}
  gesture=null;speed=0
  if(!ok)sound('stop')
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
  $('#wheel i').style.transformOrigin='-9px 26.6px'
  $('#wheel i').style.transform='rotate('+(-angle)+'rad)'
}
function animate(now){
  const {p,ok,from,q,result}=animation
  const t=clamp((now-animation.now)/(ok?355:405),0,1)
  const {path,startAngle,endAngle,teeth}=animation
  const end=pos(p.pose(endAngle))
  const m=p.mesh.matrix
  p.mesh.visible=true
  if(ok){
    const a=Math.min(1,t/.5),travel=clamp((t-.5)*2,0,1)
    if(teeth){
      angle=startAngle+(endAngle-startAngle)*a
      place()
    }
    const u=(path.length-2)*(1-(1-a)**3),i=Math.floor(u)
    const offset=a===1?path.at(-2).clone().multiplyScalar((1-travel)**2):
      path[i].clone().lerp(path[i+1],u-i)
    for(const o of s.solids)if(o.part===p.name){
      const target=seated(o,endAngle,o===p?p.turn:0)
      o.mesh.visible=true
      o.mesh.matrix.copy(target).setPosition(pos(target).add(offset))
      o.mesh.matrixWorldNeedsUpdate=true
    }
  }else{
    const lift=pos(from)
    const bounce=Math.sin(Math.min(1,t*1.7)*PI)
    lift.y+=4.8*bounce
    if(t>.44){
      const r=(t-.44)/.56,dest=tray(p),{cx,cy}=bounds(p.profile)
      const offset=V(cx,cy,0).applyMatrix4(from).sub(pos(from))
      lift.lerp(screen(dest.x,dest.y,lift).sub(offset),r*r*(3-2*r))
    }
    m.copy(from).setPosition(lift)
    const flash=Math.max(0,1-t*2.15)
    p.mesh.material[0].emissive.setRGB(.36*flash,.095*flash,0)
    if(result!=='socket'){
      const lip=s.solids.find(o=>o.name===({1:'saddle-1',2:p.name==='P4'?'finial-socket':'bushing01',3:p.name==='P6'?'P1':'base'})[s.id])
      lip?.mesh.material[0].emissive.setRGB(.5*flash,.15*flash,0)
    }
  }
  if(t>=1){
    if(ok){
      if(teeth)s.driveState.index=endAngle
      p.placedTurn=p.turn
      installed.add(p.name);selected=null
      burst(end,now);sound('snap')
      if(installed.size===s.parts.length){completed.add(s.id);speed=2.5;sound('complete')}
    }
    animation=null;ui();place()
  }
}
function frame(now){
  const dt=clamp((now-last)/1000,0,.04);last=now
  if(Math.abs(speed)>.015&&!animation&&gesture?.kind!=='wheel'&&gesture?.kind!=='lift'){
    turn(angle+speed*dt);speed*=Math.exp(-dt*.83)
  }
  if(dirty||animation||dust.visible){
    dirty=false
    place()
    if(animation)animate(now)
    else if(gesture?.kind==='lift'){
      const p=selected;p.mesh.visible=true
      p.mesh.matrix.copy(loose(p,gesture.tip))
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
function wheelAngle(q,c){return Math.atan2(c.y-q.y,q.x-c.x)}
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
    speed=0
  }else if(e.target.closest('button'))return
  else if(q.y>=split){
    const p=pick(q)
    if(!p){selected=null;ui();return}
    selected=p;speed=0;gesture={kind:'lift',tip:{x:q.x,y:q.y-55}}
    sound('punch')
  }else{
    const hit=crankHit(q)
    if(hit){
      gesture={kind:'wheel',...hit,theta:pointerAngle(q,hit),time:e.timeStamp}
      speed=0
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
  if(g.kind==='lift'){
    const r=$('#rotate').getBoundingClientRect(),over=Math.hypot(e.clientX-r.x-r.width/2,e.clientY-r.y-r.height/2)<29
    if(over&&!g.over)sound('tick')
    g.over=over;g.tip={x:q.x,y:q.y-55}
  }else if(g.kind==='orbit'&&g.moved){
    yaw=g.yaw-x*.009;elev=clamp(g.elev+y*.007,.06,1.3)
    updateCamera()
  }else if(g.kind==='wheel'){
    const theta=pointerAngle(q,g),delta=theta-g.theta
    const da=Math.atan2(Math.sin(delta),Math.cos(delta))
    turn(angle+da);speed=clamp(da*1000/Math.max(12,e.timeStamp-g.time),-9,9)
    g.theta=theta;g.time=e.timeStamp
  }
  dirty=true
})
main.addEventListener('pointerup',e=>{
  const g=gesture
  if(!g||g.id!==e.pointerId)return
  const q=point(e)
  gesture=null
  if(g.kind==='lift'&&g.over)rotate()
  if(g.kind==='lift'&&g.moved&&!g.over)attempt(selected,{x:q.x,y:q.y-55})
  if(g.kind==='orbit'&&!g.moved&&selected)attempt(selected,q)
  if(g.kind==='wheel'&&!g.moved)speed=4.5
  ui()
})
main.addEventListener('pointercancel',()=>{gesture=null;ui()})
$('#sound').onclick=e=>e.currentTarget.classList.toggle('off',!toggle())
$('#rotate').onclick=rotate
$('#reset').onclick=()=>{yaw=s.yaw;elev=s.elev;updateCamera();sound('tick')}
$('#play').onclick=()=>{sound('tick');start(s.id%3+1)}
levels.forEach((b,i)=>b.onclick=()=>{sound('tick');start(i+1)})
window.addEventListener('resize',resize)
window.addEventListener('contextmenu',e=>e.preventDefault())
start(1)
requestAnimationFrame(frame)
window.__KINETIC_TEST__={
  state:()=>({stage:s.id,lastDrop,yaw,elev,gesture:gesture?.kind,grip:project(pos(s.solids.find(o=>o.name==="handle4").pose(angle))),installed:[...installed],complete:installed.size===s.parts.length,selected:selected?.name,angle,busy:!!animation,
    parts:s.parts.map(p=>({name:p.name,turn:p.turn,placedTurn:p.placedTurn,sym:p.sym,part:tray(p),socket:socket(p)}))}),
  drop(name,q){selected=s.parts.find(p=>p.name===name);return attempt(selected,q??socket(selected))},
  rotate,crank(a){speed=0;turn(a);place()},
  transforms:()=>Object.fromEntries(s.solids.filter(o=>o.mesh.visible).map(o=>[o.name,o.mesh.matrix.toArray()])),
  macro(){macro=true;main.classList.add('macro');yaw=.66;elev=.49;resize()}
}
