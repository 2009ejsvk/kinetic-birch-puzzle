// Local QA with the production cartridge loader, stock atlas, geometry and shaders.
import {chromium} from 'playwright-core'
import fs from 'node:fs/promises'
import path from 'node:path'
const out='qa/orrery/round3/webgl'
await fs.mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--enable-unsafe-swiftshader']})
try {
const p=await browser.newPage({deviceScaleFactor:1})
p.on('pageerror',e=>console.error(e.message))
p.on('console',m=>{if(m.type()==='error')console.error(m.text())})
await p.route('**/*',async r=>{
  let name=new URL(r.request().url()).pathname.slice(1)
  if (!name) return r.fulfill({contentType:'text/html',body:`<!DOCTYPE html><style>*{margin:0}main{background:linear-gradient(var(--top),var(--bottom))}canvas{display:block}</style>
  <script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script><main></main>`})
  if (name.startsWith('puzzles/orrery/'))name='public/'+name
  if(!/^(src\/|public\/puzzles\/orrery\/|node_modules\/three\/)/.test(name))return r.abort()
  await r.fulfill({path:path.resolve(name)})
})
await p.goto('http://orrery.test/')
await p.evaluate(async()=>{
  const {studio}=await import('/src/game/studio.js')
  const {loadCartridge}=await import('/src/cad/cartridge.js')
  const s=await loadCartridge('orrery')
  const app=studio(document.querySelector('main'))
  for(const part of s.parts)s.driveState.installed.add(part.name)
  app.populate(s.solids,5,s)
  for(const o of s.solids)if(!o.batched){
    o.mesh.matrix.copy(o.pose(0))
    o.mesh.matrixWorldNeedsUpdate=true
  }
  window.capture=(yaw,elev,macro)=>{
    const {camera,renderer}=app
    renderer.setSize(innerWidth,innerHeight)
    app.resizeEffects(innerWidth,innerHeight)
    let w=macro?s.detail.width:410
    const h=w*innerHeight/innerWidth
    if(macro){yaw=s.detail.yaw;elev=s.detail.elev}
    const [x,y,z]=macro?s.detail.focus:s.focus
    Object.assign(camera,{left:-w/2,right:w/2,top:h/2,bottom:-h/2})
    camera.up.set(-Math.sin(yaw)*Math.sin(elev),Math.cos(elev),-Math.cos(yaw)*Math.sin(elev))
    camera.position.set(x+650*Math.sin(yaw)*Math.cos(elev),y+650*Math.sin(elev),z+650*Math.cos(yaw)*Math.cos(elev))
    camera.lookAt(x,y,z)
    camera.updateProjectionMatrix()
    app.draw(performance.now(),0)
    return renderer.info.render.triangles
  }
})
const t=Math.PI/2
for(const [device,width,height] of [['mobile',390,844],['fold',720,884]]){
  await p.setViewportSize({width,height})
  for (const [key,a,b] of [['front_headon',0,0],['hero_34',.61,.29],['hero_34_opp',-.61,.29],['left',-t,.11],['right',t,.11],['rear',2*t,.11],['top',0,t],['joint_macro',0,0]]){
    console.log(device,key,await p.evaluate(args=>window.capture(...args),[a,b,key==='joint_macro']))
    await p.screenshot({path:out+'/'+device+'_'+key+'.png'})
  }
}
}finally{await browser.close()}

