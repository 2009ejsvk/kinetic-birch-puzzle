import * as THREE from 'three'
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js'
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js'
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js'
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js'
import {extrude} from '../cad/extrude.js'
import {THICKNESS} from '../cad/shapes.js'
import {glide} from '../cad/clearance.js'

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
  const ghostGroup=new THREE.Group()
  scene.add(ghostGroup)
  const ghosts=new Map()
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
  let composer,passes=[],batches=[],lamps=[]
  function resizeEffects(width,height){
    composer?.setSize(width,height)
  }
  function cartridgeModel(s){
    const {theme,atlas,texture}=s
    main.classList.add('cartridge')
    main.style.setProperty('--top',theme.bgTop??'#f3e2cb')
    main.style.setProperty('--bottom',theme.bgBottom??'#c79a76')
    floor.visible=false;contact.visible=false
    const span=Math.max(s.view,s.height??0,140)
    key.target.position.fromArray(s.focus)
    key.position.copy(key.target.position).add(new THREE.Vector3(-.7,1.1,1).multiplyScalar(span))
    Object.assign(key.shadow.camera,{left:-span,right:span,top:span,bottom:-span,far:span*4})
    key.shadow.camera.updateProjectionMatrix()
    const under=new THREE.DirectionalLight(0xffe6cc,.45)
    under.position.copy(key.target.position).add(new THREE.Vector3(.4,-1.2,-.6).multiplyScalar(span))
    lamps.push(under);scene.add(under)
    contact.scale.set(s.view*.97,s.view*.54,1)
    contact.position.set(s.focus[0],-.02,s.focus[2])
    for(const l of theme.lanternLights??[]){
      const light=new THREE.PointLight(l.color??0xff9933,(l.intensity??1)*28,l.distance??100,2)
      light.position.fromArray(l.pos)
      lamps.push(light)
      scene.add(light)
    }
    renderer.info.autoReset=false
    renderer.toneMapping=THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure=.82
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.65))
    const target=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,samples:4})
    composer=new EffectComposer(renderer,target)
    const bloom=new UnrealBloomPass(new THREE.Vector2(1,1),.53,.45,1.14)
    // Keep the canvas transparent over the linen and tray.
    Object.assign(bloom.blendMaterial,{blending:THREE.CustomBlending,blendSrc:THREE.OneFactor,
      blendDst:THREE.OneFactor,blendSrcAlpha:THREE.ZeroFactor,blendDstAlpha:THREE.OneFactor})
    passes=[new RenderPass(scene,camera),bloom,new OutputPass()]
    for(const pass of passes)composer.addPass(pass)
    function veneer(){
      const mat=new THREE.MeshStandardMaterial({map:faceMap,roughness:.64})
      mat.onBeforeCompile=shader=>{
        shader.uniforms.contactMap={value:texture}
        shader.vertexShader='attribute vec2 stockAtlas; attribute vec4 ply; varying vec2 chart; varying vec4 stock;\n'+
          shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nchart=stockAtlas;stock=ply;')
        shader.fragmentShader='uniform sampler2D contactMap; varying vec2 chart; varying vec4 stock;\n'+
          shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
            vec3 baked=texture2D(contactMap,chart).rgb;
            vec3 wood=stock.z>1.5?vec3(.095,.15,.34):mix(vec3(.93,.77,.62),vec3(.34,.165,.088),stock.z);
            wood*=mix(vec3(.48,.28,.13),vec3(1.),baked.g);
            float band=.87+.21*cos(9.424778*stock.x);
            wood=mix(wood,vec3(.295,.131,.055)*band,stock.y);
            diffuseColor.rgb*=wood*mix(mix(.2,1.,baked.r),.89,stock.y);`)
          .replace('#include <opaque_fragment>',`
            // Only amber emission crosses the HDR bright-pass threshold.
            outgoingLight=min(outgoingLight,vec3(1.03));
            float bounce=baked.b*(1.-stock.y);
            outgoingLight+=vec3(1.,.37,.043)*(.44*bounce+2.1*smoothstep(.74,1.,bounce)+stock.w*2.9);
            #include <opaque_fragment>`)
      }
      mat.customProgramCacheKey=()=>'ply-v1'
      return mat
    }
    // Bake rest transforms once per driver. Interactive parts remain individual
    // meshes for ray picking, continuous insertion and rejection feedback.
    const grouped=new Map()
    for(const o of s.solids){
      const id=o.part?o:o.driver
      if(!grouped.has(id))grouped.set(id,[])
      grouped.get(id).push(o)
    }
    for(const [id,items] of grouped){
      const fixedGroup=typeof id==='string'
      const geos=[],lines=[]
      for(const o of items){
        const geo=extrude(o.profile,2,o,atlas)
        if(fixedGroup)geo.applyMatrix4(o.rest)
        geos.push(geo)
        for(const path of o.engrave??[])for(let i=1;i<path.length;i++){
          for(const pt of [path[i-1],path[i]]){
            const v=new THREE.Vector3(...pt,1.012)
            if(fixedGroup)v.applyMatrix4(o.rest)
            lines.push(...v.toArray())
          }
        }
      }
      const geometry=geos.length===1?geos[0]:mergeGeometries(geos)
      if(geos.length>1)for(const g of geos)g.dispose()
      const mesh=new THREE.Mesh(geometry,veneer())
      if(lines.length){
        const g=new THREE.BufferGeometry()
        g.setAttribute('position',new THREE.Float32BufferAttribute(lines,3))
        mesh.add(new THREE.LineSegments(g,outline))
      }
      mesh.name=fixedGroup?id:items[0].name
      mesh.castShadow=mesh.receiveShadow=true
      mesh.matrixAutoUpdate=false
      model.add(mesh)
      if(fixedGroup){
        batches.push({mesh,id,delta:s.delta})
        for(const o of items){o.batched=true;o.mesh=mesh}
      }else items[0].mesh=mesh
    }
    for(const p of s.parts){
      const g=new THREE.Group()
      g.matrixAutoUpdate=false;g.visible=false
      const invRest=p.rest.clone().invert()
      const gGeos=[],edgeVerts=[]
      for(const o of s.solids){
        if(o.part!==p.name)continue
        const rel=invRest.clone().multiply(o.rest)
        const geo=extrude(o.profile,2)
        geo.applyMatrix4(rel)
        geo.clearGroups()
        gGeos.push(geo)
        for(const ring of [o.profile.outer,...o.profile.holes]){
          for(const z of [-1.04,1.04])for(let i=1;i<ring.length;i++){
            const a=new THREE.Vector3(...ring[i-1],z).applyMatrix4(rel)
            const b=new THREE.Vector3(...ring[i],z).applyMatrix4(rel)
            edgeVerts.push(a.x,a.y,a.z,b.x,b.y,b.z)
          }
        }
      }
      const fillGeo=gGeos.length===1?gGeos[0]:mergeGeometries(gGeos)
      if(gGeos.length>1)for(const gg of gGeos)gg.dispose()
      const fillMat=new THREE.MeshBasicMaterial({color:0xffb84d,transparent:true,opacity:.24,depthWrite:false,side:THREE.DoubleSide,
        polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1})
      const edgeMat=new THREE.LineBasicMaterial({color:0xffe28a,transparent:true,opacity:.85,depthWrite:false})
      const edgeGeo=new THREE.BufferGeometry()
      edgeGeo.setAttribute('position',new THREE.Float32BufferAttribute(edgeVerts,3))
      const localDir=glide(p,0).normalize().transformDirection(invRest).normalize()
      const ctr=new THREE.Vector3(...(p.localCenter??[0,0,0]))
      const tip=ctr.clone().addScaledVector(localDir,4),tail=ctr.clone().addScaledVector(localDir,24)
      let ortho=new THREE.Vector3(1,0,0).cross(localDir)
      if(ortho.lengthSq()<1e-5)ortho=new THREE.Vector3(0,1,0).cross(localDir)
      ortho.normalize()
      const headBase=tip.clone().addScaledVector(localDir,5.2)
      const w1=headBase.clone().addScaledVector(ortho,3.2),w2=headBase.clone().addScaledVector(ortho,-3.2)
      const arrowGeo=new THREE.BufferGeometry()
      arrowGeo.setAttribute('position',new THREE.Float32BufferAttribute([
        tail.x,tail.y,tail.z,tip.x,tip.y,tip.z,
        tip.x,tip.y,tip.z,w1.x,w1.y,w1.z,
        tip.x,tip.y,tip.z,w2.x,w2.y,w2.z
      ],3))
      const arrowMat=new THREE.LineBasicMaterial({color:0xffcf70,transparent:true,opacity:.75,depthWrite:false})
      g.add(new THREE.Mesh(fillGeo,fillMat),new THREE.LineSegments(edgeGeo,edgeMat),new THREE.LineSegments(arrowGeo,arrowMat))
      ghostGroup.add(g)
      ghosts.set(p.name,{group:g,fillMat,edgeMat,arrowMat,part:p})
    }
  }
  function setGhosts(visibleSpecs=[],angle=0){
    for(const {group} of ghosts.values())group.visible=false
    for(const {part,active,locked,flash=0} of visibleSpecs){
      const entry=ghosts.get(part.name)
      if(!entry)continue
      entry.group.visible=true
      entry.group.matrix.copy(part.pose(angle))
      entry.group.matrixWorldNeedsUpdate=true
      if(locked){
        entry.fillMat.color.setHex(0xd48a6a);entry.fillMat.opacity=.12
        entry.edgeMat.color.setHex(0xefb49a);entry.edgeMat.opacity=.48
        entry.arrowMat.color.setHex(0xefb49a);entry.arrowMat.opacity=.25
      }else if(active){
        entry.fillMat.color.setHex(0xffc95c);entry.fillMat.opacity=.38+.14*flash
        entry.edgeMat.color.setHex(0xfff1b8);entry.edgeMat.opacity=.96
        entry.arrowMat.color.setHex(0xfff1b8);entry.arrowMat.opacity=.92
      }else{
        entry.fillMat.color.setHex(0xffb444);entry.fillMat.opacity=.22
        entry.edgeMat.color.setHex(0xffe08a);entry.edgeMat.opacity=.78
        entry.arrowMat.color.setHex(0xffcf70);entry.arrowMat.opacity=.65
      }
    }
  }
  function populate(solids,stage,s){
    for(const {group} of ghosts.values())for(const child of group.children){child.geometry.dispose();child.material.dispose()}
    ghosts.clear();ghostGroup.clear()
    for(const {band} of lips){band.geometry.dispose();band.material.dispose()}
    lips.length=0
    for(const m of model.children){
      m.geometry.dispose()
      m.children[0]?.geometry.dispose()
      ;(m.material[0]??m.material).dispose()
    }
    for(const p of passes)p.dispose()
    composer?.dispose()
    for(const l of lamps)scene.remove(l)
    composer=null;lamps=[];batches=[];passes=[]
    model.clear()
    if(s?.blueprint)return cartridgeModel(s)
    main.classList.remove('cartridge')
    floor.visible=true;contact.visible=true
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
  function draw(now,angle){
    if(dust.visible){
      const t=(now-birth)/530
      if(t>1)dust.visible=false
      else for(let i=0;i<22;i++){
        const v=new THREE.Vector3(Math.sin(i*4)*17*t,(15+i%6*4)*t-49*t*t,Math.cos(i*4)*17*t).add(from)
        dust.setMatrixAt(i,new THREE.Matrix4().makeRotationZ(i+t*8).scale(new THREE.Vector3().setScalar(1-t)).setPosition(v))
      }
      dust.instanceMatrix.needsUpdate=true
    }
    if(composer){
      for(const {mesh,id,delta} of batches){
        mesh.matrix.copy(delta(id,angle))
        mesh.matrixWorldNeedsUpdate=true
      }
      renderer.info.reset()
      composer.render()
    }else renderer.render(scene,camera)
  }
  return {renderer,camera,populate,lightJoints,setGhosts,sceneFlags:()=>({floorVisible:floor.visible,contactVisible:contact.visible}),url,draw,burst,dust,resizeEffects}
}
