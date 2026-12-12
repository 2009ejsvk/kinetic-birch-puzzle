// Headless rendering test with the project's actual WebGL materials and driver adapter.
// All requests are local fixtures. No HTTP listener or page deployment.
import { chromium } from 'playwright-core'
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve, extname } from 'node:path'
const dir=resolve('qa/songbird_v3/webgl')
mkdirSync(dir,{recursive:true})
process.env.TEMP=process.env.TMP=dir
let browser
for(const channel of ['msedge','chrome',undefined]){
  try {browser=await chromium.launch({channel,headless:true,args:['--disable-background-networking','--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-swiftshader']});break}
  catch(e){if(!channel)throw e}
}
const files={'/puzzles/songbird_v3/blueprint.json':'qa/songbird_v3/round3/blueprint.json','/puzzles/songbird_v3/contact.png':'qa/songbird_v3/round3/contact.png'}
try {
 const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1.5})
 page.on('pageerror',e=>console.error(e));page.on('console',e=>{if(e.type()==='error')console.error(e.text())})
 await page.route('**/*',r=>{
    const path=new URL(r.request().url()).pathname
    if(path==='/')return r.fulfill({contentType:'text/html',body:'<style>*{margin:0}main{background:linear-gradient(var(--top),var(--bottom))}</style><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script><main></main>'})
    const file=files[path]??(path.startsWith('/src/')||path.startsWith('/node_modules/three/')?path.slice(1):null)
    if(!file)return r.abort()
    return r.fulfill({body:readFileSync(file),contentType:({'.js':'application/javascript','.json':'application/json','.png':'image/png'})[extname(file)]})
 })
 await page.goto('https://songbird.invalid/')
 await page.evaluate(async()=>{
    const {studio}=await import('/src/game/studio.js')
    const {loadCartridge}=await import('/src/cad/cartridge.js')
    const s=await loadCartridge('songbird_v3')
    const st=studio(document.querySelector('main'))
    st.populate(s.solids,1,s)
    for(const p of s.parts)s.driveState.installed.add(p.name)
    for(const k of Object.keys(s.blueprint.kinematics.drivers)){
      if(!s.delta(k,0).equals(s.delta('fixed',0)))throw Error('Datum displaced '+k)
    }
    for(const o of s.solids)if(!o.batched){o.mesh.matrix.copy(o.pose(0));o.mesh.matrixWorldNeedsUpdate=true}
    window.renderBird=name=>{
      const [yaw,el]=({front_headon:[0,0],hero_34:[.89,.21],hero_34_opp:[-.89,.21],left:[-Math.PI/2,0],right:[Math.PI/2,0],rear:[Math.PI,.13],top:[0,Math.PI/2],joint_macro:[1.11,.27]})[name]
      const w=innerWidth,h=innerHeight
      const c=st.camera,macro=name==='joint_macro'
      const span=macro?70:Math.max(220,240*w/h)
      const [x,y,z]=macro?[39,136,1]:[0,100,-16]
      Object.assign(c,{left:-span/2,right:span/2,top:span*h/(2*w),bottom:-span*h/(2*w)})
      c.up.set(-Math.sin(yaw)*Math.sin(el),Math.cos(el),-Math.cos(yaw)*Math.sin(el))
      c.position.set(x+500*Math.sin(yaw)*Math.cos(el),y+500*Math.sin(el),z+500*Math.cos(yaw)*Math.cos(el))
      c.lookAt(x,y,z);c.updateProjectionMatrix()
      st.renderer.setSize(w,h);st.resizeEffects(w,h);st.draw(0,0)
      if(!st.renderer.info.render.calls)throw Error('Missing draw')
    }
 })
 for(const [id,width,height] of [['mobile',390,844],['fold',768,884]]){
    await page.setViewportSize({width,height})
    for (const name of 'front_headon hero_34 hero_34_opp left right rear top joint_macro'.split(' ')){
      await page.evaluate(n=>window.renderBird(n),name)
      await page.screenshot({path:resolve(dir,id+'_'+name+'.png')})
      console.log(id,name)
    }
 }
}finally{await browser.close()}
