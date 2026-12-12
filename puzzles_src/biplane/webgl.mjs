// Offline integration test using the real project renderer and cartridge loader.
import {chromium} from 'playwright-core'
import {readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
const root=fileURLToPath(new URL('../../',import.meta.url))
const out=path.join(root,'qa/biplane/round3')
const cams=JSON.parse(await readFile(path.join(out,'cameras.json')))
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader']})
try{
 const page=await browser.newPage({viewport:{width:1024,height:1024}})
 const errors=[]
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
 page.on('pageerror',e=>errors.push(String(e)))
 await page.route('**/*',async r=>{
   const file=new URL(r.request().url()).pathname.slice(1)
   if(!file)return r.fulfill({contentType:'text/html',body:'<style>*{margin:0} main{background:linear-gradient(#9d4d2c,#df9b6c)}</style><main></main><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>'})
   if(!/^(node_modules\/three|src|puzzles\/biplane)\//.test(file))return r.abort()
   return r.fulfill({path:path.join(root,file.startsWith('puzzles/')?'public':'',file)})
 })
 await page.goto('http://biplane.invalid/')
 const result=await page.evaluate(async()=>{
    const [{studio},{loadCartridge},T]=await Promise.all([import('/src/game/studio.js'),import('/src/cad/cartridge.js'),import('three')])
    const s=await loadCartridge('biplane')
    const stage=studio(document.querySelector('main'))
    stage.renderer.setSize(1024,1024);stage.populate(s.solids,0,s);stage.resizeEffects(1024,1024)
    const I=new T.Matrix4()
    const sample={}
    for(const missing of [0,1,2,3,4]){
        s.driveState.installed=new Set(s.parts.filter(p=>p.playerSlot!==missing).map(p=>p.name))
        sample[missing]=Math.max(...Array.from({length:72},(_,k)=>new T.Vector3(74,134,105).applyMatrix4(s.delta('prop',k*Math.PI/36)).distanceTo(new T.Vector3(74,134,105))))
    }
    s.driveState.installed=new Set(s.parts.map(p=>p.name))
    for(const name of Object.keys(s.blueprint.kinematics.drivers))if(!s.delta(name,0).equals(I))throw Error('non-identity rest '+name)
    for(const p of s.solids)if(!p.batched){p.mesh.matrix.copy(p.pose(0));p.mesh.matrixWorldNeedsUpdate=true}
    window.renderProof=(name,cam)=>{
       const q=stage.camera, h=cam.scale/2
       Object.assign(q,{left:-h,right:h,bottom:-h,top:h,near:1,far:1800})
       const [x,y,z]=cam.axis
       const target=name==='joint_macro'?new T.Vector3(-66,111,58):new T.Vector3(0,99,-10)
       if(name==='top'){target.z=-36;q.up.set(0,0,1)}else q.up.set(0,1,0)
       if(name==='left'||name==='right')target.z=-34
       q.position.copy(target).addScaledVector(new T.Vector3(x,z,-y),800)
       q.lookAt(target);q.updateProjectionMatrix()
       stage.draw(0,0)
       const err=stage.renderer.getContext().getError()
       if(err)throw Error('WebGL '+err)
       return stage.renderer.info.render.triangles
    }
    return {runtime_tip_displacement_mm:sample,part_count:s.solids.length}
 })
 result.views={}
 for(const [name,cam] of Object.entries(cams)){
    const tris=await page.evaluate(([name,cam])=>window.renderProof(name,cam),[name,cam])
    result.views[name]=tris
    await page.screenshot({path:path.join(out,'webgl_'+name+'.png')})
 }
 result.errors=errors
 console.log(result)
 await writeFile(path.join(out,'webgl.json'),JSON.stringify(result,null,2))
 if(errors.length)process.exitCode=1
}finally{await browser.close()}
