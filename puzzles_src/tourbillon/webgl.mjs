// Offline test of the shipped loader, UV shader and stock meshes in headless Chromium.
import {chromium} from 'playwright-core'
import {mkdir} from 'node:fs/promises'
import {resolve} from 'node:path'
const out='qa/tourbillon/round3/webgl'
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']})
try{
const page=await browser.newPage({viewport:{width:768,height:844},deviceScaleFactor:1.5})
const errors=[]
page.on('pageerror',e=>{console.error(e);errors.push(e)})
page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error(m.text())}})
await page.route('**/*',route=>{
  const target=new URL(route.request().url()).pathname
  if(target==='/')return route.fulfill({contentType:'text/html',body:
    '<style>body{margin:0}main{background:linear-gradient(var(--top),var(--bottom))}canvas{display:block}</style><main></main><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>'})
  if(!/^\/(src\/|node_modules\/three\/|puzzles\/tourbillon\/)/.test(target))return route.abort()
  return route.fulfill({path:resolve((target.startsWith('/puzzles/')?'public':'.')+target)})
})
await page.goto('https://tourbillon.invalid/')
await page.evaluate(async()=>{
  const {studio}=await import('/src/game/studio.js')
  const {loadCartridge}=await import('/src/cad/cartridge.js')
  const s=await loadCartridge('tourbillon')
  const ui=studio(document.querySelector('main'))
  s.driveState.installed=new Set(s.parts.map(p=>p.name))
  ui.populate(s.solids,7,s)
  for(const o of s.solids)if(!o.batched){
    o.mesh.matrix.copy(o.pose(0))
    o.mesh.matrixWorldNeedsUpdate=true
  }
  window.renderProof=(w,h,angle)=>{
    const {camera,renderer}=ui
    renderer.setSize(w,h);ui.resizeEffects(w,h)
    const views={front_headon:[0,0],hero_34:[.61,.29],hero_34_opp:[-.61,.29],
      left:[-Math.PI/2,.11],right:[Math.PI/2,.11],top:[0,Math.PI/2],rear:[Math.PI,.11],
      joint_macro:[s.detail.yaw,s.detail.elev]}
    const [a,b]=views[angle]
    const detail=angle==='joint_macro'
    const focus=detail?s.detail.focus:s.focus
    const W=detail?112:355,H=W*h/w
    Object.assign(camera,{left:-W/2,right:W/2,top:H/2,bottom:-H/2})
    camera.position.set(focus[0]+650*Math.sin(a)*Math.cos(b),focus[1]+650*Math.sin(b),focus[2]+650*Math.cos(a)*Math.cos(b))
    camera.lookAt(...focus);camera.updateProjectionMatrix()
    ui.draw(0,0)
    return renderer.info.render.triangles
  }
})
for(const [device,w,h] of [['mobile',390,844],['fold',768,844]]){
  await page.setViewportSize({width:w,height:h})
  for(const view of 'front_headon hero_34 hero_34_opp left right rear top joint_macro'.split(' ')){
    const tris=await page.evaluate(data=>window.renderProof(...data),[w,h,view])
    if(!(tris>1000))throw Error('Missing geometry')
    await page.screenshot({path:out+'/'+device+'_'+view+'.png'})
    console.log(device,view,tris)
  }
}
if(errors.length)throw Error(errors.join('\n'))
}finally{await browser.close()}

