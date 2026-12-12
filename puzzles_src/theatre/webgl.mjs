// Exercise the production cartridge, UVs and bloom renderer directly without a dev server.
import {chromium} from 'playwright-core'
import {mkdir,readFile} from 'node:fs/promises'
import {resolve,extname} from 'node:path'
const dir=resolve('qa/theatre/round3/webgl')
await mkdir(dir,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--ignore-gpu-blocklist']})
try {
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',e=>{if(e.type()==='error')errors.push(e.text())})
  await page.route('**/*',async route=>{
    let url=new URL(route.request().url()).pathname
    if(url==='/')return route.fulfill({contentType:'text/html',body:`
      <script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>
      <style>body{margin:0}main{background:linear-gradient(var(--top),var(--bottom))}canvas{display:block}</style><main></main>`})
    if(url.startsWith('/puzzles/'))url='/public'+url
    if(!/^\/(node_modules\/three|src|public\/puzzles\/theatre)\//.test(url))return route.fulfill({status:204})
    return route.fulfill({contentType:{'.js':'text/javascript','.png':'image/png','.json':'application/json'}[extname(url)],body:await readFile(resolve('.'+url))})
  })
  await page.goto('https://theatre.invalid/')
  console.log(await page.evaluate(async()=>{
    const {loadCartridge}=await import('/src/cad/cartridge.js')
    const {studio}=await import('/src/game/studio.js')
    const s=await loadCartridge('theatre')
    const app=studio(document.querySelector('main'))
    app.populate(s.solids,3,s)
    for(const p of s.parts)s.driveState.installed.add(p.name)
    const drift=[]
    for(let k=0;k<72;k++){
      for(const [key,d] of Object.entries(s.blueprint.kinematics.drivers)){
        const m=s.delta(key,2*Math.PI*k/72)
        if(!m.elements.every(Number.isFinite))throw Error('Invalid pose '+key)
        if(d.frames)drift.push(Math.max(...m.clone().transpose().elements.map((x,i)=>Math.abs(x-d.frames[k].flat()[i]))))
      }
    }
    window.drawView=(width,height,yaw,pitch,size,focus)=>{
      const c=app.camera
      app.renderer.setSize(width,height)
      app.resizeEffects(width,height)
      Object.assign(c,{left:-size/2,right:size/2,top:size/2,bottom:-size/2})
      c.position.set(700*Math.sin(yaw)*Math.cos(pitch),700*Math.sin(pitch)+focus,700*Math.cos(yaw)*Math.cos(pitch))
      c.lookAt(0,focus,0)
      c.updateProjectionMatrix()
      for(const o of s.solids)if(!o.batched){
        o.mesh.matrix.copy(o.pose(0));o.mesh.matrixWorldNeedsUpdate=true
      }
      app.draw(0,0)
    }
    return {maxFrameDrift:Math.max(...drift),parts:s.solids.length}
  }))
  const views={front_headon:[0,0,316,117],hero_34:[.59,.246,304,117],hero_34_opp:[-.59,.246,304,117],
    left:[-Math.PI/2,0,276,117],right:[Math.PI/2,0,276,117],rear:[Math.PI,.12,316,117],
    top:[0,Math.PI/2-.0001,318,117],joint_macro:[.34,.145,116,160]}
  for(const [device,w] of [['mobile',430],['fold',760]]){
    await page.setViewportSize({width:w,height:w})
    for(const [name,v] of Object.entries(views)){
      await page.evaluate(([w,v])=>window.drawView(w,w,...v),[w,v])
      await page.screenshot({path:resolve(dir,device+'_'+name+'.png')})
    }
  }
  if(errors.length)throw Error(errors.join('\n'))
  console.log('Captured 16 WebGL views')
} finally {await browser.close()}

