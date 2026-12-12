// Local regression harness. All modules, textures and geometry are served from
// the checkout through Playwright request interception. No HTTP listener.
import {chromium} from 'playwright-core'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
const dir='qa/songbird_waffle/round3/webgl'
await mkdir(dir,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']})
try {
 const page=await browser.newPage()
 page.on('pageerror',e=>console.error(e))
 page.on('console',m=>{if(m.type()==='error')console.error(m.text())})
 await page.route('**/*',async route=>{
   const path=new URL(route.request().url()).pathname
   if(path==='/')return route.fulfill({contentType:'text/html',body:'<style>body{margin:0;background:#c8cabb}</style><script type="importmap">'+JSON.stringify({imports:{three:'/node_modules/three/build/three.module.js','three/addons/':'/node_modules/three/examples/jsm/'}})+'</script><main></main>'})
   if(!/^\/(node_modules\/three|src|puzzles\/songbird_waffle)\//.test(path))return route.abort()
   const file=resolve((path.startsWith('/puzzles/')?'public':'.')+path)
   return route.fulfill({body:await readFile(file),contentType:path.endsWith('png')?'image/png':path.endsWith('json')?'application/json':'application/javascript'})
 })
 await page.goto('http://waffle.test/')
 await page.evaluate(async()=>{
   const {loadCartridge}=await import('/src/cad/cartridge.js')
   const {studio}=await import('/src/game/studio.js')
   const s=await loadCartridge('songbird_waffle')
   const g=studio(document.querySelector('main'))
   for(const p of s.parts)s.driveState.installed.add(p.name)
   g.populate(s.solids,0,s)
   for(const o of s.solids)if(!o.batched){o.mesh.matrix.copy(o.pose(0));o.mesh.matrixWorldNeedsUpdate=true}
   window.view=(w,h,yaw,el,detail)=>{
     const c=g.camera
     g.renderer.setSize(w,h);g.resizeEffects(w,h)
     const width=detail?94:Math.max(224,244*w/h),height=width*h/w
     Object.assign(c,{left:-width/2,right:width/2,top:height/2,bottom:-height/2})
     const [x,y,z]=detail?s.detail.focus:[0,104,-13]
     c.up.set(0,el>1.56?0:1,el>1.56?-1:0)
     c.position.set(x+600*Math.sin(yaw)*Math.cos(el),y+600*Math.sin(el),z+600*Math.cos(yaw)*Math.cos(el))
     c.lookAt(x,y,z);c.updateProjectionMatrix()
     g.draw(0,0)
   }
 })
 for(const [device,width,height] of [['mobile',390,844],['fold',768,820]]){
   await page.setViewportSize({width,height})
   for(const [name,yaw,el] of [['front_headon',0,0],['hero_34',.61,.29],['hero_34_opp',-.61,.29],['left',-Math.PI/2,.11],['right',Math.PI/2,.11],['rear',Math.PI,.11],['top',0,Math.PI/2],['joint_macro',1.15,.13]]){
     await page.evaluate(args=>window.view(...args),[width,height,yaw,el,name==='joint_macro'])
     await page.screenshot({path:dir+'/'+device+'_'+name+'.png'})
     console.log(device,name)
   }
 }
}finally{await browser.close()}
