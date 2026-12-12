import * as THREE from 'three'
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js'
import {extrude} from '../cad/extrude.js'
import {THICKNESS} from '../cad/shapes.js'

let seed=59172
const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
function surface(kind){
  const c=document.createElement('canvas'),w=c.width=kind==='wood'?1024:256,h=c.height=kind==='wood'?768:256
  const g=c.getContext('2d'),data=g.createImageData(w,h)
  const rows=Array.from({length:h},()=>random()-.5)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=x/w*Math.PI*2,v=y/h*Math.PI*2
    let rgb
    if(kind==='linen'){
      const d=13*(random()-.5)+4*Math.sin(102*u)+4*Math.sin(102*v)+6*Math.cos(51*u)*Math.cos(51*v)
      rgb=[230+d,216+d,195+d]
    }else if(kind==='edge'){
      const d=11*(random()-.5)+6*Math.sin(u*18)+8*Math.sin(u*42)+12*Math.sin(v*3)-29*Math.pow(Math.cos(v*1.5),24)+9*Math.sin(6*v)
      rgb=[102+d,59+d*.75,36+d*.55]
    }else{
      const q=v+.035*Math.sin(u+2*v)+.014*Math.cos(3*u-v)+.005*Math.sin(7*u+5*v)
      const grain=rows[(Math.round(q*h/(2*Math.PI))+h)%h]
      const rings=25*q+3*Math.sin(q*2+u)+1.45*Math.sin(3*u+5*q)
      const latewood=Math.pow(.5+.5*Math.sin(rings),10)
      const fibers=2.6*Math.sin(83*q+5*Math.cos(2*u+q))+1.8*Math.cos(147*q-u)
      const d=grain*13+12*(random()-.5)+4*Math.sin(4*q)+fibers-11*latewood
      rgb=[230+d,210+d*1.17,179+d*1.39]
    }
    data.data.set([...rgb,255],(y*w+x)*4)
  }
  g.putImageData(data,0,0)
  if(kind==='wood')for(let i=0;i<4500;i++){
    const x=random()*w,y=random()*h
    g.fillStyle=random()>.5?'#79441c21':'#fff5ce38'
    g.fillRect(x,y,random()**3*48+1,random()*1.2)
  }
  return c
}
export function studio(main){
  const scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1,1,1,-1,1,1500)
  const renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true})
  renderer.setPixelRatio(Math.min(2,devicePixelRatio))
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=THREE.PCFSoftShadowMap
  main.append(renderer.domElement)
  const wood=surface('wood'),url=wood.toDataURL('image/jpeg',.92)
  main.style.setProperty('--grain','url('+url+')')
  main.style.setProperty('--linen','url('+surface('linen').toDataURL()+')')
  function texture(c,x,y){
    const t=new THREE.CanvasTexture(c)
    t.colorSpace=THREE.SRGBColorSpace
    t.wrapS=t.wrapT=THREE.RepeatWrapping
    t.repeat.set(x,y);t.anisotropy=4
    return t
  }
  const faceMap=texture(wood,1/110,1/73),edgeMap=texture(surface('edge'),1/16,.5)
  const face=new THREE.MeshStandardMaterial({map:faceMap,roughness:.84,bumpMap:faceMap,bumpScale:.035})
  const edge=new THREE.MeshStandardMaterial({map:edgeMap,roughness:.91})
  const burnt=new THREE.MeshStandardMaterial({color:0x3b2014,roughness:.8})
  const pm=new THREE.PMREMGenerator(renderer),room=new RoomEnvironment()
  scene.environment=pm.fromScene(room,.05).texture
  room.dispose();pm.dispose();scene.environmentIntensity=.34
  const key=new THREE.DirectionalLight(0xfffaf4,1.62)
  key.position.set(-92,183,138);key.target.position.set(0,36,0)
  key.castShadow=true;key.shadow.mapSize.set(1536,1536)
  Object.assign(key.shadow.camera,{left:-105,right:105,top:105,bottom:-105,near:1,far:420})
  key.shadow.normalBias=.052;key.shadow.bias=-.00006
  const fill=new THREE.HemisphereLight(0xfffaff,0xffdebf,.88)
  const rim=new THREE.DirectionalLight(0xffeac6,.84)
  rim.position.set(60,110,-100)
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(640,640),new THREE.ShadowMaterial({opacity:.19,color:0x4e2d18}))
  // A broader penumbra on the linen, while the fine contact shadows on
  // the plywood retain the renderer's standard soft PCF filter.
  floor.material.onBeforeCompile=shader=>{
    const chunk=THREE.ShaderChunk.shadowmap_pars_fragment.replace(
      /#elif defined\( SHADOWMAP_TYPE_PCF_SOFT \)[\s\S]*?(?=#elif|#else)/,
      `#elif defined( SHADOWMAP_TYPE_PCF_SOFT )
        vec2 disk = vec2(1.,0.);
        shadow = 0.;
        for(int j=0;j<20;j++){
          disk = mat2(-.7374,.6755,-.6755,-.7374)*disk;
          vec2 offset = disk * sqrt(float(j)) * 2.6 / shadowMapSize;
          shadow += .05 * texture2DCompare(shadowMap, shadowCoord.xy + offset, shadowCoord.z);
        }
      `)
    shader.fragmentShader=shader.fragmentShader.replace('#include <shadowmap_pars_fragment>',chunk)
  }
  floor.rotation.x=-Math.PI/2;floor.position.y=-.07;floor.receiveShadow=true
  // Low diffuse occlusion at the feet fades smoothly into the linen.
  const shade=document.createElement('canvas')
  shade.width=shade.height=256
  const ctx=shade.getContext('2d'),fade=ctx.createRadialGradient(128,128,0,128,128,128)
  fade.addColorStop(0,'#522e18aa');fade.addColorStop(.65,'#522e1866');fade.addColorStop(1,'#522e1800')
  ctx.fillStyle=fade;ctx.fillRect(0,0,256,256)
  const contact=new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({
    map:new THREE.CanvasTexture(shade),transparent:true,depthWrite:false,opacity:.55}))
  contact.rotation.x=-Math.PI/2
  scene.add(key,key.target,fill,rim,floor,contact)
  const model=new THREE.Group()
  scene.add(model)
  const outline=new THREE.LineBasicMaterial({color:0x5e321d,transparent:true,opacity:.81})
  // Trace only existing cut edges. These narrow bands stay on the wood
  // under orbit and are occluded by the pieces in front of them.
  const lips=[]
  function joinery(solids,stage){
    function mark(part,name,holes,tab=false){
      const o=solids.find(o=>o.name===name),z=(o.length??THICKNESS)/2
      const vertices=[]
      function strip(a,b,c,d){vertices.push(...a,...b,...c,...a,...c,...d)}
      if(tab){
        const top=o.profile.outer.filter(([,y])=>y===59)
        const [a,b]=top
        strip([...a,z],[...b,z],[...b,-z],[...a,-z])
        for(const h of [z,-z])strip([...a,h],[...b,h],[b[0],57,h],[a[0],57,h])
      }else for(const ring of holes?holes.map(i=>o.profile.holes[i]):[o.profile.outer]){
        const center=new THREE.Vector2()
        for(const [x,y] of ring.slice(1))center.add(new THREE.Vector2(x,y))
        center.divideScalar(ring.length-1)
        const rim=([x,y])=>{
          const v=new THREE.Vector2(x,y).sub(center)
          v.setLength(v.length()+(holes ? .56 : -.65)).add(center)
          return [v.x,v.y,z]
        }
        for(let i=1;i<ring.length;i++){
          const a=ring[i-1],b=ring[i],low=holes?-z:z-1.5
          strip([...a,z],[...b,z],[...b,low],[...a,low])
          strip([...a,z],[...b,z],rim(b),rim(a))
        }
      }
      const geometry=new THREE.BufferGeometry()
      geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3))
      const band=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({
        color:0xffad3d,side:THREE.DoubleSide,transparent:true,depthWrite:false,
        polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1
      }))
      band.visible=false
      o.mesh.add(band)
      lips.push({part,band})
    }
    if(stage===1)mark('P1','saddle-1',[0,1])
    if(stage===2){
      mark('P1','D-flat');mark('P1','bushing01',[0])
      mark('P2','journal');mark('P2','bushing11',[0])
      for(const name of ['guide52','guide64','cam-pin'])mark('P3',name)
      mark('P4','finial-socket',[0,1])
    }
    if(stage===3){
      mark('P1','base',[1,2]);mark('P2','base',[3,4])
      mark('P3','square');mark('P4','sleeve45')
      mark('P5','P4',[2])
      mark('P6','P1',null,true);mark('P6','P2',null,true)
      mark('P7','planet-socket',[0,1])
      for(const name of ['turret-pin-1','turret-pin1'])mark('P7',name)
    }
  }
  function lightJoints(installed,held,impact,flash=0){
    for(const {part,band} of lips){
      band.visible=held&&!installed.has(part)
      band.material.opacity=.6+(impact===part ? .4*flash : 0)
      band.material.color.setHex(impact===part&&flash>.1?0xffdf79:0xffa52b)
    }
  }
  function populate(solids,stage){
    for(const {band} of lips){band.geometry.dispose();band.material.dispose()}
    lips.length=0
    for(const m of model.children){m.geometry.dispose();m.children[0]?.geometry.dispose();m.material[0].dispose()}
    model.clear()
    const base=solids.find(o=>o.name==='plinth')
    contact.scale.set(140,base?65:140,1)
    contact.position.set(0,-.02,base?base.pose(0).elements[14]:0)
    for(const o of solids){
      const length=o.length??THICKNESS,mat=(o.dark?burnt:face).clone()
      if(!o.dark)mat.color.setHex([0xfff8ef,0xfffcf8,0xf3e7d7,0xffffff][model.children.length%4])
      const m=new THREE.Mesh(extrude(o.profile,length),[mat,o.stock?mat:edge])
      const uv=m.geometry.getAttribute('uv'),i=model.children.length
      const theta=.14*Math.sin(i*17)+(i%5===1?Math.PI/2:0)
      const c=Math.cos(theta),s=Math.sin(theta)
      for(let k=0;k<m.geometry.groups[0].count;k++){
        const x=uv.getX(k),y=uv.getY(k)
        uv.setXY(k,c*x-s*y+i*31.2,s*x+c*y+i*13.9)
      }
      if(o.stock)for(let k=m.geometry.groups[1].start;k<uv.count;k++){
        uv.setXY(k,uv.getY(k)+i*13,uv.getX(k)+i*5)
      }
      m.name=o.name;m.castShadow=m.receiveShadow=true
      m.matrixAutoUpdate=false
      const lines=[]
      for(const ring of [o.profile.outer,...o.profile.holes])for(const z of [-length/2-.007,length/2+.007])
        for(let i=1;i<ring.length;i++)lines.push(...ring[i-1],z,...ring[i],z)
      const g=new THREE.BufferGeometry()
      g.setAttribute('position',new THREE.Float32BufferAttribute(lines,3))
      m.add(new THREE.LineSegments(g,outline))
      o.mesh=m
      model.add(m)
    }
    joinery(solids,stage)
  }
  const dust=new THREE.InstancedMesh(new THREE.BoxGeometry(.56,1.16,.33),face,22)
  dust.frustumCulled=false;dust.visible=false;scene.add(dust)
  let from,birth=0
  function burst(p,now){from=p;birth=now;dust.visible=true}
  function draw(now){
    if(dust.visible){
      const t=(now-birth)/530
      if(t>1)dust.visible=false
      else for(let i=0;i<22;i++){
        const v=new THREE.Vector3(Math.sin(i*4)*17*t,(15+i%6*4)*t-49*t*t,Math.cos(i*4)*17*t).add(from)
        dust.setMatrixAt(i,new THREE.Matrix4().makeRotationZ(i+t*8).scale(new THREE.Vector3().setScalar(1-t)).setPosition(v))
      }
      dust.instanceMatrix.needsUpdate=true
    }
    renderer.render(scene,camera)
  }
  return {renderer,camera,populate,lightJoints,url,draw,burst,dust}
}
