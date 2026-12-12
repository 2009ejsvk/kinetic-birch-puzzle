// Exercise the actual shared cartridge loader, extruder, motion and studio offline.
import {chromium} from 'playwright-core'
import {readFile,mkdir} from 'node:fs/promises'
const folder='qa/lighthouse/round3/webgl'
await mkdir(folder,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']})
try {
 const page=await browser.newPage()
 const errors=[]
 page.on('pageerror',e=>errors.push(String(e)))
 page.on('console',e=>{if(e.type()==='error') errors.push(e.text())})
 await page.route('**/*',async r=>{
    const url=new URL(r.request().url())
    let path=url.pathname.slice(1)
    if(!path)return r.fulfill({contentType:'text/html',body:`<!doctype html><style>body{margin:0}main{background:linear-gradient(var(--top),var(--bottom))}canvas{display:block}</style><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script><main></main>`})
    if(path.startsWith('puzzles/lighthouse/'))path='public/'+path
    if(!/^(public\/puzzles\/lighthouse|src|node_modules\/three)\//.test(path))return r.abort()
    return r.fulfill({body:await readFile(path),contentType:path.endsWith('js')?'text/javascript':path.endsWith('png')?'image/png':'application/json'})
 })
 await page.goto('https://lighthouse.invalid/')
 const cameras=await page.evaluate(async()=>{
    const {studio}=await import('/src/game/studio.js')
    const {loadCartridge}=await import('/src/cad/cartridge.js')
    const {Vector3}=await import('three')
    const s=await loadCartridge('lighthouse')
    const {camera,renderer,populate,draw,resizeEffects}=studio(document.querySelector('main'))
    for(const o of s.parts)s.driveState.installed.add(o.name)
    populate(s.solids,s.id,s)
    const d=s.detail
    const cameras={front_headon:[0,0],hero_34:[.61,.29],hero_34_opp:[-.61,.29],left:[-Math.PI/2,.11],right:[Math.PI/2,.11],rear:[Math.PI,.11],top:[0,Math.PI/2],joint_macro:[d.yaw,d.elev]}
    window.capture=(name,w,h)=>{
      renderer.setSize(w,h);resizeEffects(w,h)
      const [yaw,elev]=cameras[name]
      const z=new Vector3(Math.sin(yaw)*Math.cos(elev),Math.sin(elev),Math.cos(yaw)*Math.cos(elev))
      const x=new Vector3(Math.cos(yaw),0,-Math.sin(yaw))
      const detail=name==='joint_macro'
      const at=new Vector3(...(detail?d.focus:s.focus))
      const width=detail?Math.max(d.width,d.height*w/h)*1.16:Math.max(s.view,s.height*w/h)*1.07
      Object.assign(camera,{left:-width/2,right:width/2,top:width*h/w/2,bottom:-width*h/w/2})
      camera.position.copy(at).addScaledVector(z,550)
      camera.up.crossVectors(z,x);camera.lookAt(at);camera.updateProjectionMatrix()
      for(const o of s.solids)if(!o.batched){o.mesh.matrix.copy(o.pose(0));o.mesh.matrixWorldNeedsUpdate=true}
      draw(performance.now(),0)
      return renderer.info.render.triangles
    }
    return Object.keys(cameras)
 })
 for(const [form,width,height] of [['mobile',390,844],['fold',760,884]]){
    await page.setViewportSize({width,height})
    for(const name of cameras){
       const triangles=await page.evaluate(a=>window.capture(...a),[name,width,height])
       await page.screenshot({path:folder+'/'+form+'_'+name+'.png'})
       console.log(form,name,triangles)
    }
 }
 if(errors.length)throw Error(errors.join('\n'))
} finally {await browser.close()}
