// Native cartridge and WebGL studio. Route all asset reads in memory, no server.
import {chromium} from 'playwright-core'
import {readFile, mkdir} from 'node:fs/promises'
const dst='qa/gondola/round3/webgl'
await mkdir(dst,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl','--enable-unsafe-swiftshader']})
try{
const page=await browser.newPage({deviceScaleFactor:1.5})
page.on('pageerror',e=>console.error(e))
page.on('console',msg=>{if(msg.type()==='error')console.error(msg.text())})
await page.route('**/*',async r=>{
 const path=new URL(r.request().url()).pathname
 if(path==='/')return r.fulfill({contentType:'text/html',body:'<style>*{margin:0}main{background:linear-gradient(var(--top),var(--bottom))}canvas{display:block}</style><main></main><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>'})
 if(!/^\/(node_modules\/three|src|public\/puzzles\/gondola)\//.test(path)) return r.abort()
 await r.fulfill({contentType:path.endsWith('.png')?'image/png':path.endsWith('.json')?'application/json':'text/javascript',body:await readFile('.'+path)})
})
await page.goto('http://gondola.test/')
await page.evaluate(async()=>{
 const {cartridge}=await import('/src/cad/cartridge.js')
 const {studio}=await import('/src/game/studio.js')
 const {TextureLoader,LinearFilter,Vector3}=await import('three')
 const texture=await new TextureLoader().loadAsync('/public/puzzles/gondola/contact.png')
 texture.flipY=texture.generateMipmaps=false
 texture.minFilter=texture.magFilter=LinearFilter
 const stage=cartridge(await (await fetch('/public/puzzles/gondola/blueprint.json')).json(),texture)
 for(const part of stage.parts)stage.driveState.installed.add(part.name)
 const app=studio(document.querySelector('main'))
 app.populate(stage.solids,6,stage)
 const {renderer,camera}=app
 window.shot=([width,height,yaw,elev,name])=>{
  renderer.setSize(width,height)
  app.resizeEffects(width,height)
  const zoom=name==='joint_macro'
  const w=Math.max(zoom?87:name==='left'||name==='right'?110:265,(zoom?98:name==='top'?90:215)*width/height)
  const h=w*height/width
  Object.assign(camera,{left:-w/2,right:w/2,top:h/2,bottom:-h/2})
  const focus=new Vector3(...(zoom?stage.detail.focus:stage.focus))
  camera.up.set(-Math.sin(yaw)*Math.sin(elev),Math.cos(elev),-Math.cos(yaw)*Math.sin(elev))
  camera.position.set(Math.sin(yaw)*Math.cos(elev),Math.sin(elev),Math.cos(yaw)*Math.cos(elev)).multiplyScalar(500).add(focus)
  camera.lookAt(focus)
  camera.updateProjectionMatrix()
  for(const o of stage.solids)if(!o.batched){o.mesh.matrix.copy(o.pose(0));o.mesh.matrixWorldNeedsUpdate=true}
  app.draw(performance.now(),0)
 }
})
const views={front_headon:[0,0],hero_34:[.61,.29],hero_34_opp:[-.61,.29],left:[-Math.PI/2,.11],right:[Math.PI/2,.11],rear:[Math.PI,.11],top:[0,Math.PI/2],joint_macro:[.33,.13]}
for(const [size,wh] of Object.entries({mobile:[390,844],fold:[760,820]})){
 await page.setViewportSize({width:wh[0],height:wh[1]})
 for(const [name,angles] of Object.entries(views)){
  await page.evaluate(args=>window.shot(args),[...wh,...angles,name])
  await page.screenshot({path:dst+'/'+size+'_'+name+'.png'})
  console.log(size,name)
 }
}
}finally{await browser.close()}
