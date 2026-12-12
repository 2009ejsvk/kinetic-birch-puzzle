import {chromium} from 'playwright-core'
import {mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {serve} from '../server.mjs'

const temp=resolve('qa','runtime')
mkdirSync(temp,{recursive:true})
process.env.TEMP=process.env.TMP=temp
const server=serve(0)
await once(server,'listening')
let browser
try{
  const options={headless:true,args:['--enable-webgl','--ignore-gpu-blocklist','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-background-networking']}
  // Let Playwright select an installed browser without scanning the user's cache.
  if(process.env.CHROMIUM_EXECUTABLE_PATH){
    browser=await chromium.launch({...options,executablePath:process.env.CHROMIUM_EXECUTABLE_PATH})
  }else{
    for(const channel of [undefined,'chromium','msedge','chrome']){
      try{browser=await chromium.launch({...options,channel});break}
      catch(err){if(channel==='chrome'||!/doesn't exist|not found/i.test(err.message))throw err}
    }
  }
  mkdirSync('qa/shots',{recursive:true})
  const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true})
  const failures=[]
  function issue(msg){console.error(msg);failures.push(msg)}
  page.on('pageerror',e=>issue(e.stack))
  page.on('console',m=>{if(m.type()==='error')issue(m.text())})
  page.on('requestfailed',r=>issue(r.url()+' '+r.failure().errorText))
  page.on('response',r=>{if(r.status()>=400)issue(r.status()+' '+r.url())})
  await page.goto('http://127.0.0.1:'+server.address().port)
  await page.waitForFunction(()=>!!window.__KINETIC_TEST__,null,{timeout:15000})
  const state=()=>page.evaluate(()=>window.__KINETIC_TEST__.state())
  const transform=()=>page.evaluate(()=>window.__KINETIC_TEST__.transforms())
  const crank=a=>page.evaluate(a=>window.__KINETIC_TEST__.crank(a),a)
  const wait=()=>page.waitForFunction(()=>!window.__KINETIC_TEST__.state().busy)
  const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))))
  async function blank(){
    assert.equal(await page.evaluate(()=>document.body.innerText.trim()),'')
    assert.equal(await page.locator('svg text').count(),0)
  }
  async function shot(name){
    await settle();await blank()
    const stats=await page.evaluate(()=>{
      const c=document.querySelector('canvas'),g=c.getContext('webgl2')
      const p=new Uint8Array(c.width*c.height*4)
      g.readPixels(0,0,c.width,c.height,g.RGBA,g.UNSIGNED_BYTE,p)
      let n=0,a=0,b=0
      for(let i=0;i<p.length;i+=16)if(p[i+3]>180){
        const l=.21*p[i]+.72*p[i+1]+.07*p[i+2]
        n++;a+=l;b+=l*l
      }
      return [n,a/n,b/n-(a/n)**2]
    })
    assert.ok(stats[0]>500&&stats[1]>25&&stats[2]>180,'Blank WebGL '+stats)
    await page.screenshot({path:'qa/shots/'+name+'.png'})
    console.log(name,...stats.map(Math.round))
  }
  async function putback(){
    const {selected}=await state()
    assert.ok(selected)
    await page.locator('#putback').tap()
    await wait()
    assert.ok(!(await state()).selected)
    assert.ok(!(await transform())[selected])
  }
  async function drag(name,{reject,mid=false,target=name,miss=0}={}){
    const before=await state(),p=before.parts.find(p=>p.name===name)
    const {socket}=before.parts.find(p=>p.name===target)
    const held=before.selected===name
    const start=held?{x:293,y:page.viewportSize().height*.82}:p.part
    const origin=held?before.tip:{x:start.x,y:start.y-52}
    // Invert the two gains independently of the application. The browser
    // receives only physical thumb coordinates, never an injected drop.
    const dy=socket.y+miss-origin.y
    const end={x:start.x+(socket.x-origin.x)/1.15,y:start.y+dy/(dy<0?2.15:1)}
    const floor=page.viewportSize().height===915?460:422
    assert.ok(start.y>=before.split&&end.y>=floor,'thumb out of reach '+JSON.stringify({name,start,end}))
    await page.mouse.move(start.x,start.y)
    await page.mouse.down()
    assert.equal((await state()).selected,name)
    if(held&&Math.hypot(start.x-end.x,start.y-end.y)<7)await page.mouse.move(start.x+12,start.y)
    await page.mouse.move(end.x,end.y,{steps:6})
    const carry=await state()
    assert.equal(carry.gesture,'lift')
    assert.ok(Math.hypot(carry.tip.x-socket.x,carry.tip.y-socket.y-miss)<1)
    assert.ok(await page.locator('#aim').isVisible())
    if(mid){
      await shot('02_stage1_dragging')
    }
    await page.mouse.up()
    await wait()
    const after=await state()
    assert.equal(after.lastDrop,reject??'fit',name+' on '+target+' '+JSON.stringify(after))
    assert.equal(after.installed.includes(name),!reject,JSON.stringify(after))
    if(reject){
      assert.equal(after.selected,name)
      assert.ok((await transform())[name])
      if(reject==='orientation')assert.ok(await page.locator('#rotate.hint').isVisible())
    }
    await blank()
  }
  async function motion(...names){
    await crank(0);await settle()
    const a=await transform()
    await crank(.91);await settle()
    const b=await transform()
    for(const name of names)assert.ok(a[name]?.some((v,i)=>Math.abs(v-b[name][i])>.06),'Static '+name)
    await crank(0)
  }
  async function next(){
    assert.equal((await state()).complete,true)
    await page.locator('#play').tap()
    await settle()
  }
  async function direct(){
    await crank(0);await settle()
    const before=await state(),initial=await transform(),{x,y}=before.grip
    await page.mouse.move(x,y)
    await page.mouse.down()
    assert.equal((await state()).gesture,'wheel','missed 3D handle')
    await page.mouse.move(x+24,y+35,{steps:5})
    await settle()
    const after=await state(),b=await transform()
    assert.ok(Math.abs(after.angle-before.angle)>.15,'crank did not turn')
    for(const k of ['crank','drive','pinion'])assert.notDeepEqual(initial[k],b[k])
    assert.deepEqual([before.yaw,before.elev],[after.yaw,after.elev])
    await page.mouse.up()
    await crank(0)
  }
  const rotate=()=>page.locator('#rotate').tap()
  async function tallPhone(){
    await page.setViewportSize({width:412,height:915})
    await settle()
    await page.evaluate(()=>{
      window.thumb=[]
      for(const type of ['pointerdown','pointermove','pointerup']){
        document.addEventListener(type,e=>window.thumb.push({type,x:e.clientX,y:e.clientY}),true)
      }
    })
    // Intentionally stop 36px shy of the joint, outside the old snap radius.
    await drag('P1',{miss:36})
    const path=await page.evaluate(()=>window.thumb)
    assert.equal(path.at(-1).type,'pointerup')
    assert.ok(path.every(q=>q.y>=460))
    const travel=path.find(q=>q.type==='pointerdown').y-path.at(-1).y
    assert.ok(travel>=180&&travel<=230)
    await next()
    const p=(await state()).parts[0]
    await page.touchscreen.tap(p.part.x,p.part.y)
    await settle()
    const held=await state()
    assert.equal(held.selected,'P1')
    assert.ok(held.parked&&held.tip.y<held.split&&(await transform()).P1)
    assert.ok(await page.locator('#fret .part').first().isHidden())
    const p2=(await state()).parts.find(p=>p.name==='P2')
    await page.touchscreen.tap(p2.part.x,p2.part.y)
    await settle()
    assert.equal((await state()).selected,'P2')
    assert.equal((await state()).parked,true)
    await page.touchscreen.tap(p.part.x,p.part.y)
    await settle()
    assert.equal((await state()).selected,'P1')
    assert.equal((await state()).parked,true)
    for(const id of ['putback','rotate','wheel']){
      const b=await page.locator('#'+id).boundingBox()
      assert.ok(b.width>=48&&b.width<=60&&b.x+b.width/2>=206&&b.y>=460&&b.y+b.height<held.split)
    }
    await drag('P1',{reject:'orientation'})
    await rotate()
    assert.equal((await state()).parts[0].turn,0)
    await page.touchscreen.tap(295,735)
    await wait()
    assert.equal((await state()).lastDrop,'fit')
    assert.deepEqual((await state()).installed,['P1'])
    for(const name of ['P2','P3','P4'])await drag(name)
    await next()
    for(const name of ['P1','P2','P6','P3','P4','P5','P7'])await drag(name)
    assert.ok((await state()).complete)
    const minY=await page.evaluate(()=>Math.min(...window.thumb.map(p=>p.y)))
    assert.ok(minY>=460,'top-half pointer at '+minY)
    console.log('412×915 · all stages · shortest pointer y',minY,'· wing travel',travel,'· tap, steer, rotate, retry')
    await page.setViewportSize({width:390,height:844})
    await page.reload()
    await page.waitForFunction(()=>!!window.__KINETIC_TEST__)
  }
  await tallPhone()
  await shot('01_stage1_initial')
  await drag('P1',{mid:true})
  await motion('drive','pinion','pushrod','P1','wing-R','reverse1','reverse-1')
  await direct()
  await shot('03_stage1_complete')
  await next()
  await shot('04_stage2_initial')
  const p1s2=(await state()).parts.find(p=>p.name==='P1')
  await page.touchscreen.tap(p1s2.part.x,p1s2.part.y)
  await settle()
  {
    const before=await state()
    assert.equal(before.selected,'P1')
    assert.equal(before.parked,true)
    await page.mouse.move(before.tip.x,before.tip.y)
    await page.mouse.down()
    assert.equal((await state()).gesture,'lift')
    await page.mouse.move(before.tip.x+18,before.tip.y-18,{steps:3})
    const mid=await state()
    assert.equal(mid.yaw,before.yaw)
    assert.equal(mid.elev,before.elev)
    await page.mouse.up()
    await wait()
    if((await state()).selected)await putback()
  }
  await drag('P3',{reject:'order'})
  await putback()
  await drag('P2')
  await drag('P3')
  await drag('P4',{target:'P3',reject:'socket'})
  await putback()
  await drag('P4')
  const disconnected=await transform()
  await crank(.83);await settle()
  const idle=await transform()
  for(const k of ['P2','P3','P4','cam-pin'])assert.deepEqual(idle[k],disconnected[k],k+' moves without P1')
  for(const k of ['crank','D-flat'])assert.notDeepEqual(idle[k],disconnected[k])
  await drag('P1',{reject:'orientation'})
  await rotate()
  await drag('P1')
  await motion('P1','P2','P3','P4')
  await shot('05_stage2_complete')
  await next()
  await shot('06_stage3_initial')
  await drag('P6',{reject:'order'})
  await putback()
  await drag('P5',{reject:'order'})
  await putback()
  for(const name of ['P1','P2','P6','P3'])await drag(name)
  await drag('P4',{target:'P3',reject:'socket'})
  await putback()
  await drag('P4')
  const free=(await transform()).P4
  await crank(.68);await settle()
  assert.deepEqual((await transform()).P4,free,'carrier moved without planet')
  await crank(0)
  const tray=(await state()).parts.find(p=>p.name==='P5').part
  await page.touchscreen.tap(tray.x,tray.y)
  await rotate()
  await drag('P5',{reject:'orientation'})
  await rotate()
  await drag('P5')
  assert.equal((await state()).parts.find(p=>p.name==='P5').placedTurn,2)
  assert.ok(Math.abs((await transform()).P5[0]+1)<1e-6,'seated half-turn was discarded')
  await drag('P7',{target:'P5',reject:'socket'})
  await putback()
  await drag('P7')
  await motion('input-wheel','crown-wheel','P3','P4','P5','P7')
  assert.ok((await state()).complete)
  await crank(3.26)
  await shot('07_stage3_complete')
  await page.setViewportSize({width:1280,height:800})
  await page.evaluate(()=>window.__KINETIC_TEST__.macro())
  await shot('08_desktop_macro')
  assert.deepEqual(failures,[])
  console.log('PASS · pointer assembly 1/4/7, direct crank, discontinuity, wrong sockets, orientation retention, crown-first order, text-free UI, WebGL, network and console')
}finally{
  await browser?.close();server.close()
}
