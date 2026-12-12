import {chromium} from 'playwright-core'
import {mkdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {serve} from '../../server.mjs'

const views={front_headon:[0,0],hero_34:[.61,.29],hero_34_opp:[-.61,.29],left:[-Math.PI/2,.11],
  right:[Math.PI/2,.11],rear:[Math.PI,.11],top:[0,Math.PI/2-.0001],joint_macro:[-.36,.35,true]}
const server=serve(0)
await once(server,'listening')
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-webgl',
  '--ignore-gpu-blocklist','--enable-gpu','--use-angle=d3d11','--disable-background-networking']})
try{
  for(const round of process.argv.slice(2)){
    const folder=resolve('qa/engine_bench/round'+round)
    mkdirSync(folder+'/webgl',{recursive:true})
    for(const [profile,width,height] of [['mobile',390,844],['fold',1665,2000]]){
      const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:1})
      const errors=[]
      const fail=e=>{errors.push(String(e));console.log(e)}
      page.on('pageerror',fail)
      page.on('console',m=>{if(m.type()==='error')fail(m.text())})
      page.on('response',r=>{if(r.status()>=400)fail(r.status()+' '+r.url())})
      // Exercise the installed runtime against each archived blueprint/atlas pair.
      if(round!=='3')await page.route('**/puzzles/engine_bench/*',r=>r.fulfill({path:folder+'/'+r.request().url().split('/').at(-1)}))
      await page.goto('http://127.0.0.1:'+server.address().port+'/?puzzle=engine_bench')
      await page.waitForFunction(()=>!!window.__KINETIC_TEST__,null,{timeout:15000})
      const shot=name=>page.screenshot({path:folder+'/webgl/'+profile+'_'+name+'.png'})
      const state=()=>page.evaluate(()=>window.__KINETIC_TEST__.state())
      const frames=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
      await frames()
      await shot('start')
      await page.locator('#guide').tap()
      assert.equal(await page.locator('#blueprint [data-part]').count(),3)
      assert.equal(await page.locator('svg text').count(),0)
      await page.locator('#manualClose').tap()
      await page.locator('#zoom').tap()
      await page.waitForFunction(()=>window.__KINETIC_TEST__.state().zoom>1.3)
      await page.locator('#reset').tap()
      await page.waitForFunction(()=>window.__KINETIC_TEST__.state().zoom===1)
      for(let j=0;j<3;j++){
        await page.locator('#pick').tap()
        for(let k=0;k<3;k++){
          const s=await state()
          if(s.target===s.selected)break
          await page.locator('#target').tap()
        }
        await page.locator('#seat').tap()
        await page.waitForFunction(()=>!window.__KINETIC_TEST__.state().busy)
        const s=await state()
        assert.equal(s.installed.length,j+1,JSON.stringify(s))
      }
      const motion=await page.evaluate(()=>{
        const api=window.__KINETIC_TEST__
        api.crank(0)
        const a=api.transforms()
        api.crank(Math.PI/2)
        const b=api.transforms()
        api.crank(0)
        return ['drive wheel','escape wheel','escapement'].map(k=>[k,Math.atan2(b[k][1],b[k][0]),a[k][0]])
      })
      assert.ok(Math.abs(motion[0][1]-Math.PI/2)<1e-6&&Math.abs(motion[1][1]+Math.PI/2)<1e-6)
      assert.ok(Math.abs(motion[2][1]-Math.atan2(9,48))<1e-6)
      await page.waitForTimeout(570)
      const perf=await page.evaluate(async()=>{
        const api=window.__KINETIC_TEST__
        const gl=document.querySelector('canvas').getContext('webgl2')
        const ext=gl.getExtension('WEBGL_debug_renderer_info')
        const gpu=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)
        const intervals=[]
        let last
        for(let i=0;i<45;i++){
          api.crank(i*.07)
          const now=await new Promise(resolve=>requestAnimationFrame(resolve))
          if(i>=5)intervals.push(now-last)
          last=now
        }
        intervals.sort((a,b)=>a-b)
        return {...api.metrics(),gpu,intervals,median_ms:intervals[19],p95_ms:intervals[37],
          mean_ms:intervals.reduce((a,b)=>a+b,0)/intervals.length}
      })
      console.log(round,profile,perf.gpu,perf.calls,perf.triangles,perf.median_ms,perf.p95_ms)
      for(const [view,params] of Object.entries(views)){
        await page.evaluate(args=>{window.__KINETIC_TEST__.crank(0);window.__KINETIC_TEST__.view(...args)},params)
        await frames()
        await shot(view)
      }
      assert.deepEqual(errors,[])
      writeFileSync(folder+'/webgl/'+profile+'.json',JSON.stringify({width,height,...perf,motion,errors},null,2))
      await page.close()
    }
  }
}finally{await browser.close();server.close()}
