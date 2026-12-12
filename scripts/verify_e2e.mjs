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
  async function checkSheet(){
    const {width,height}=page.viewportSize()
    const sheet=await page.locator('#sheet').boundingBox()
    const fret=await page.locator('#fret').boundingBox()
    assert.ok(sheet.y+sheet.height<=height-(width===690?12:10),JSON.stringify(sheet))
    assert.deepEqual(fret,{x:sheet.x+6,y:sheet.y+6,width:sheet.width-12,height:sheet.height-12})
    assert.equal(await page.locator('#hand').isVisible(),width===690)
    await blank()
    return sheet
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
  async function drag(name,{reject,mid=false,target=name,miss=0,touch,duringBounce}={}){
    const before=await state(),p=before.parts.find(p=>p.name===name)
    const {socket}=before.parts.find(p=>p.name===target)
    const held=before.selected===name
    const {width,height}=page.viewportSize()
    const start=held?{x:width===690?530:293,y:height*.82}:p.part
    const origin=held?before.tip:{x:start.x,y:start.y-60}
    // Invert the two gains independently of the application. The browser
    // receives only physical thumb coordinates, never an injected drop.
    const dy=socket.y+miss-origin.y
    const end={x:start.x+(socket.x-origin.x)/1.65,y:start.y+dy/(dy<0?2.5:1)}
    const floor=height===915?460:height===830?420:422
    assert.ok(start.y>=before.split&&end.y>=floor,'thumb out of reach '+JSON.stringify({name,start,end}))
    if(touch)await touch('touchStart',start)
    else{
      await page.mouse.move(start.x,start.y)
      await page.mouse.down()
    }
    assert.equal((await state()).selected,name)
    if(touch){
      for(let i=1;i<=6;i++)await touch('touchMove',{x:start.x+(end.x-start.x)*i/6,y:start.y+(end.y-start.y)*i/6})
      await settle()
    }else{
      if(held&&Math.hypot(start.x-end.x,start.y-end.y)<7)await page.mouse.move(start.x+12,start.y)
      await page.mouse.move(end.x,end.y,{steps:6})
    }
    const carry=await state()
    assert.equal(carry.gesture,'lift')
    assert.ok(Math.hypot(carry.tip.x-socket.x,carry.tip.y-socket.y-miss)<1,JSON.stringify({name,start,origin,end,socket,tip:carry.tip}))
    assert.ok(await page.locator('#aim').isVisible())
    if(mid){
      await shot('02_stage1_dragging')
    }
    if(touch)await touch('touchEnd')
    else await page.mouse.up()
    if(duringBounce)await duringBounce()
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
    assert.ok(await page.locator('#pick').isHidden())
    await page.locator('#play').tap()
    await settle()
    await checkSheet()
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
  async function momentum(){
    await crank(0)
    const b=await page.locator('#wheel').boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2
    await page.mouse.click(x,y)
    const first=await state()
    assert.ok(first.speed>=4.5,'first tap speed '+first.speed)
    await page.mouse.down()
    const down=await state()
    assert.equal(down.gesture,'wheel')
    // Software WebGL can take longer than the hold interval to produce a frame.
    const {held,elapsed}=await page.evaluate(async()=>{
      const start=performance.now()
      await Promise.all([new Promise(r=>setTimeout(r,95)),new Promise(r=>requestAnimationFrame(r))])
      return {held:window.__KINETIC_TEST__.state(),elapsed:performance.now()-start}
    })
    assert.ok(held.gesture==='wheel'&&held.angle>down.angle&&held.speed>0,'wheel stalled on contact')
    await page.mouse.up()
    const stacked=await state()
    assert.ok(stacked.speed>7.5&&stacked.speed<=15,'stacked speed '+stacked.speed)
    console.log('390×844 · wheel',{first:first.speed,down:down.angle,held:held.angle,elapsed,stacked:stacked.speed})
    await crank(0)
    // Crossing the hub must not inject a half-turn.
    await page.mouse.move(x-18,y)
    await page.mouse.down()
    await page.mouse.move(x,y)
    await page.mouse.move(x+18,y)
    await page.mouse.up()
    assert.equal((await state()).angle,0)
    await crank(0)
  }
  async function boardOrbit(corner=false){
    const before=await state(),b=await checkSheet()
    const x=b.x+(corner?24:b.width/2),y=b.y+(corner?b.height-24:b.height/2)
    assert.ok(y>=before.split&&!before.selected)
    await page.mouse.move(x,y)
    await page.mouse.down()
    await page.mouse.move(x+80,y,{steps:5})
    const mid=await state()
    assert.equal(mid.gesture,'orbit')
    assert.ok(!mid.selected&&Math.abs(mid.yaw-before.yaw)>.15)
    await page.mouse.up()
    assert.ok(!(await state()).selected)
    console.log('390×844 · board orbit',{stage:before.stage,x,y,yaw:before.yaw,to:mid.yaw})
    await page.locator('#reset').tap()
    assert.equal((await state()).yaw,before.yaw)
  }
  async function rotateToSeat(name,turn){
    await rotate()
    await wait()
    const after=await state(),p=after.parts.find(p=>p.name===name)
    assert.equal(after.lastDrop,'fit')
    assert.ok(after.installed.includes(name)&&!after.selected)
    assert.equal(p.placedTurn,turn)
    console.log(page.viewportSize().width,'· auto-seat',{stage:after.stage,name,placedTurn:p.placedTurn,installed:after.installed})
    await blank()
    return after
  }
  async function rapidRotation(){
    await page.locator('#pick').tap()
    const b=await page.locator('#rotate').boundingBox()
    const tap=()=>page.touchscreen.tap(b.x+b.width/2,b.y+b.height/2)
    await tap();await tap()
    assert.equal((await state()).parts[0].turn,2)
    await drag('P1',{reject:'orientation',duringBounce:async()=>{
      const bounce=await state()
      assert.ok(bounce.busy&&bounce.lastDrop==='orientation')
      await tap()
      const first=await state()
      assert.ok(!first.busy&&first.parts[0].turn===3)
      assert.ok(await page.locator('#rotate.hint').isVisible())
    }})
    await rotateToSeat('P1',0)
  }
  async function tallPhone(){
    await page.setViewportSize({width:412,height:915})
    await settle()
    await checkSheet()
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
    assert.ok(travel>0&&travel<=195,'wing travel '+travel)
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
    for(const id of ['putback','pick','rotate','wheel']){
      const b=await page.locator('#'+id).boundingBox()
      assert.ok(b.width>=48&&b.width<=60&&b.y>=460&&b.y+b.height<held.split)
      if(id!=='putback')assert.ok(b.x+b.width/2>=206)
    }
    await drag('P1',{reject:'orientation'})
    const seated=await rotateToSeat('P1',0)
    assert.equal(seated.parts[0].turn,0)
    assert.deepEqual(seated.installed,['P1'])
    for(const name of ['P2','P3','P4'])await drag(name)
    await next()
    for(const name of ['P1','P2','P6','P3','P4','P5','P7'])await drag(name)
    assert.ok((await state()).complete)
    const minY=await page.evaluate(()=>Math.min(...window.thumb.map(p=>p.y)))
    assert.ok(minY>=460,'top-half pointer at '+minY)
    console.log('412×915 · all stages · shortest pointer y',minY,'· wing travel',travel,'· tap, steer, rotate, auto-seat')
  }
  async function resetViewport(width,height){
    await page.setViewportSize({width,height})
    await page.reload()
    await page.waitForFunction(()=>!!window.__KINETIC_TEST__)
    await settle()
    await checkSheet()
  }
  async function foldPhone(){
    await resetViewport(690,830)
    assert.equal((await page.locator('main').boundingBox()).width,690)
    const hand=page.locator('#hand'),pick=page.locator('#pick')
    const rightDock=async()=>{
      const b=await checkSheet()
      assert.ok(b.width<=425&&b.x+b.width>=660)
      assert.ok((await page.locator('#wheel').boundingBox()).x>=600)
      return b
    }
    const sheet=await rightDock()
    await pick.tap()
    const rightTip=(await state()).tip
    await hand.tap()
    assert.ok(await page.locator('main.left-hand').isVisible())
    assert.ok((await checkSheet()).x<=24)
    assert.ok((await page.locator('#wheel').boundingBox()).x<=24)
    assert.ok((await state()).tip.x>rightTip.x)
    await hand.tap()
    assert.deepEqual(await rightDock(),sheet)
    await putback()
    const cdp=await page.context().newCDPSession(page)
    const touch=(type,point)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:point?[point]:[]})
    await page.evaluate(()=>{
      window.foldThumb=[]
      for(const type of ['pointerdown','pointermove','pointerup','pointercancel']){
        document.addEventListener(type,e=>window.foldThumb.push({type,x:e.clientX,y:e.clientY,pointer:e.pointerType}),true)
      }
    })
    async function lift(name){
      await pick.tap()
      await settle()
      const s=await state()
      assert.equal(s.selected,name)
      assert.ok(s.parked)
      assert.equal(await pick.isVisible(),s.parts.length-s.installed.length>1)
      await blank()
    }
    await lift('P1')
    await drag('P1',{touch})
    await next()
    assert.equal((await state()).stage,2)
    await rightDock()
    await lift('P1')
    await shot('09_fold_stage2')
    for(const name of ['P2','P3','P4','P1'])await lift(name)
    await rotate()
    assert.equal((await state()).parts[0].turn,0)
    await drag('P1',{touch})
    for(const name of ['P2','P3','P4']){
      await lift(name)
      await drag(name,{touch})
    }
    await next()
    assert.equal((await state()).stage,3)
    await rightDock()
    for(const name of ['P1','P2','P6','P3','P4','P5','P7']){
      if(name==='P6')for(const part of ['P3','P4','P5'])await lift(part)
      await lift(name)
      await drag(name,{touch})
    }
    assert.ok((await state()).complete)
    assert.ok(await pick.isHidden())
    const path=await page.evaluate(()=>window.foldThumb)
    assert.ok(path.filter(p=>p.type==='pointermove').length>=12)
    assert.ok(path.every(p=>p.pointer==='touch'&&p.type!=='pointercancel'))
    const minX=Math.min(...path.map(p=>p.x)),minY=Math.min(...path.map(p=>p.y))
    assert.ok(minX>=345&&minY>=420,JSON.stringify({minX,minY}))
    console.log('690×830 · all stages · minX',minX,'· minY',minY,'· touch events',path.length,'· sheet',sheet)
    await cdp.detach()
  }
  await foldPhone()
  await resetViewport(412,915)
  await tallPhone()
  await resetViewport(390,844)
  await rapidRotation()
  await resetViewport(390,844)
  await shot('01_stage1_initial')
  await drag('P1',{mid:true})
  await motion('drive','pinion','pushrod','P1','wing-R','reverse1','reverse-1')
  await direct()
  await shot('03_stage1_complete')
  await momentum()
  await boardOrbit()
  await next()
  await shot('04_stage2_initial')
  await boardOrbit(true)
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
  await rotateToSeat('P1',0)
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
  const parked=await state()
  assert.ok(parked.parked&&parked.selected==='P5'&&!parked.installed.includes('P5'))
  assert.equal(parked.parts.find(p=>p.name==='P5').turn,1)
  await drag('P5',{reject:'orientation'})
  await rotateToSeat('P5',2)
  const halfTurn=(await transform()).P5[0]
  assert.ok(Math.abs(halfTurn+1)<1e-6,'seated half-turn was discarded')
  console.log('390×844 · P5 matrix[0]',halfTurn)
  await drag('P7',{target:'P5',reject:'socket'})
  await putback()
  await drag('P7')
  await motion('input-wheel','crown-wheel','P3','P4','P5','P7')
  assert.ok((await state()).complete)
  await crank(3.26)
  await shot('07_stage3_complete')
  await page.setViewportSize({width:1280,height:800})
  await settle()
  assert.equal((await page.locator('main').boundingBox()).width,480)
  await checkSheet()
  await page.evaluate(()=>window.__KINETIC_TEST__.macro())
  assert.equal((await page.locator('main').boundingBox()).width,1280)
  assert.ok(await page.locator('#hand').isHidden())
  await shot('08_desktop_macro')
  assert.deepEqual(failures,[])
  console.log('PASS · pointer assembly 1/4/7, direct crank, discontinuity, wrong sockets, orientation retention, crown-first order, text-free UI, WebGL, network and console')
}finally{
  await browser?.close();server.close()
}
