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
  await page.goto('http://127.0.0.1:'+server.address().port+'/?legacy=1')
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
    // The manual hides the primary buttons but reserves their grid row.
    const controls=await page.locator('#controls').evaluate(el=>el.getBoundingClientRect().toJSON())
    const dock=await page.locator('#dock').boundingBox()
    assert.ok(Math.abs(sheet.y-height*.52-6)<.02)
    assert.equal(controls.y,sheet.y+sheet.height+14)
    assert.deepEqual([controls.x,controls.width,controls.height],[sheet.x,sheet.width,64])
    assert.deepEqual(dock,{x:sheet.x,y:controls.y+controls.height+14,width:sheet.width,height:44})
    assert.ok(height-dock.y-dock.height>=64)
    assert.deepEqual(fret,{x:sheet.x+6,y:sheet.y+6,width:sheet.width-12,height:sheet.height-12})
    if(width===690)assert.equal(sheet.width,380)
    assert.ok(await page.locator('#hand').isVisible())
    await blank()
    return sheet
  }
  async function checkAllButtonsReachable(){
    const {width,height}=page.viewportSize()
    const sheet=await checkSheet()
    const left=await page.locator('main.left-hand').count()>0
    const pivot={x:left?0:width,y:height}
    const buttons=await page.locator('button:visible').evaluateAll(list=>list.map(b=>{
      const {x,y,width,height}=b.getBoundingClientRect()
      return {id:b.id||b.getAttribute('aria-label'),x,y,width,height,dock:!!b.closest('#dock')}
    }))
    const s=await state()
    assert.equal(buttons.filter(b=>b.dock).length,8)
    const controls=s.manualOpen?['manualClose']:s.complete?['play','wheel']:!s.selected?['pick','wheel']:
      s.parts.length-s.installed.length===1?['putback','rotate','seat']:['putback','pick','target','rotate','seat']
    assert.deepEqual(buttons.filter(b=>!b.dock).map(b=>b.id),controls)
    const radii=[],primaryR={}
    for(const [i,b] of buttons.entries()){
      const r=Math.hypot(b.x+b.width/2-pivot.x,b.y+b.height/2-pivot.y)
      radii.push(r)
      const detail=JSON.stringify({width,height,left,b,r})
      assert.ok(b.y>=sheet.y+sheet.height&&b.y+b.height<=height-60,detail)
      assert.ok(b.x>=sheet.x&&b.x+b.width<=sheet.x+sheet.width,detail)
      if(width<=690){
        assert.ok(r>=100&&r<=350,detail)
        if(['seat','wheel','rotate','target'].includes(b.id)){
          assert.ok(r>=145&&r<=285,detail)
          primaryR[b.id]=r
        }
      }
      for(const a of buttons.slice(0,i)){
        assert.ok(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y,
          'Overlapping '+a.id+' and '+detail)
      }
    }
    const bottomClearance=height-Math.max(...buttons.map(b=>b.y+b.height))
    const dock=buttons.filter(b=>b.dock)
    assert.equal(Math.max(...dock.map(b=>b.x+b.width))-Math.min(...dock.map(b=>b.x)),293)
    for(const b of buttons.filter(b=>!b.dock))assert.ok(b.y+b.height+6<=Math.min(...dock.map(d=>d.y)))
    return {rMin:Math.min(...radii),rMax:Math.max(...radii),seatOrWheelR:primaryR.seat??primaryR.wheel??null,primaryR,bottomClearance}
  }
  async function checkManual(){
    const s=await state()
    assert.ok(s.manualOpen&&await page.locator('#manual').isVisible())
    assert.equal(await page.locator('#blueprint [data-part]').count(),s.parts.length)
    assert.equal(await page.locator('#blueprint .checked').count(),s.installed.length)
    const paths=await page.locator('#blueprint path').count()
    assert.ok(paths>=10)
    assert.equal(await page.locator('#blueprint').textContent(),'')
    return {paths,reach:await checkAllButtonsReachable()}
  }
  async function auditHands(){
    const {width,height}=page.viewportSize()
    await page.locator('#levels button').nth(1).tap()
    for(const hand of ['right','left']){
      const sheet=await checkSheet()
      const edge=width===690?42:width===412?26:22
      assert.equal(sheet.x,hand==='right'?width-edge-sheet.width:edge)
      assert.equal(sheet.width,Math.min(width-2*edge,380))
      assert.equal(await page.locator('main.left-hand').count(),Number(hand==='left'))
      const idle=await checkAllButtonsReachable()
      await page.locator('#guide').tap()
      const idleManual=await checkManual()
      await page.locator('#guide').tap()
      assert.ok(!(await state()).manualOpen)
      await page.locator('#pick').tap()
      const held=await checkAllButtonsReachable()
      await page.locator('#guide').tap()
      const heldManual=await checkManual()
      assert.deepEqual(heldManual.reach,idleManual.reach)
      await page.locator('#manualClose').tap()
      assert.ok(await page.locator('#manual').isHidden())
      await putback()
      console.log(width+'×'+height,hand,JSON.stringify({idle,held,manual:heldManual.reach}))
      await page.locator('#hand').tap()
    }
    await page.locator('#levels button').first().tap()
    await settle()
  }
  async function zoomTest(){
    assert.equal((await state()).zoomGoal,1)
    for(const goal of [1.55,2.1,1]){
      await page.locator('#zoom').tap()
      assert.equal((await state()).zoomGoal,goal)
      assert.equal(await page.locator('#zoom.active').isVisible(),goal>1.05)
      if(goal===1.55){
        await page.waitForFunction(()=>window.__KINETIC_TEST__.state().zoom>1.4)
        console.log('zoom at 1.55',(await state()).zoom)
      }
    }
    await page.locator('main').dispatchEvent('wheel',{deltaY:-300})
    const wheel=(await state()).zoomGoal
    assert.ok(Math.abs(wheel-Math.exp(.36))<1e-6)
    await page.locator('#reset').tap()
    assert.equal((await state()).zoomGoal,1)
    const cdp=await page.context().newCDPSession(page)
    const send=(type,...xs)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:xs.map((x,id)=>({x,y:135,id}))})
    const before=await state()
    await send('touchStart',120,220)
    await send('touchMove',90,250)
    await send('touchEnd')
    const pinch=await state()
    assert.ok(Math.abs(pinch.zoomGoal-1.6)<.001)
    assert.equal(pinch.yaw,before.yaw)
    assert.equal(pinch.gesture,undefined)
    await cdp.detach()
    await page.locator('#reset').tap()
    await page.waitForFunction(()=>window.__KINETIC_TEST__.state().zoom===1)
    console.log('wheel',wheel,'pinch',pinch.zoomGoal,'reset',(await state()).zoomGoal)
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
  async function drag(name,{reject,mid=false,target=name,miss=0,duringBounce}={}){
    const before=await state(),p=before.parts.find(p=>p.name===name)
    const {socket}=before.parts.find(p=>p.name===target)
    const held=before.selected===name
    const start=held?before.held:p.part
    const origin=held?before.tip:{x:start.x,y:start.y-52}
    const end={x:start.x+(socket.x-origin.x),y:start.y+(socket.y+miss-origin.y)}
    await page.mouse.move(start.x,start.y)
    await page.mouse.down()
    if(held&&Math.hypot(start.x-end.x,start.y-end.y)<7)await page.mouse.move(start.x+12,start.y)
    await page.mouse.move(end.x,end.y,{steps:6})
    const carry=await state()
    assert.equal(carry.selected,name)
    assert.equal(carry.gesture,'lift')
    assert.ok(Math.hypot(carry.tip.x-socket.x,carry.tip.y-socket.y-miss)<1,JSON.stringify({name,start,origin,end,socket,tip:carry.tip}))
    assert.ok(await page.locator('#aim').isVisible())
    if(mid){
      await shot('02_stage1_dragging')
    }
    await page.mouse.up()
    if(duringBounce)await duringBounce()
    await wait()
    const after=await state()
    assert.equal(after.lastDrop,reject??'fit',name+' on '+target+' '+JSON.stringify(after))
    assert.equal(after.installed.includes(name),!reject,JSON.stringify(after))
    if(reject==='return'){
      assert.ok(!after.selected&&!(await transform())[name])
    }else if(reject){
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
    await page.evaluate(()=>{
      window.peaks=[]
      const record=()=>{
        window.peaks.push(window.__KINETIC_TEST__.state().speed)
        if(window.peaks.length===3)document.removeEventListener('pointerup',record)
      }
      document.addEventListener('pointerup',record)
    })
    await page.mouse.click(x,y,{clickCount:3})
    const peaks=await page.evaluate(()=>window.peaks)
    assert.equal(peaks.at(-1),15)
    console.log('390×844 · wheel',{first:first.speed,down:down.angle,held:held.angle,elapsed,stacked:stacked.speed,peaks})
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
    assert.ok(y>=before.split)
    await page.mouse.move(x,y)
    await page.mouse.down()
    await page.mouse.move(x+80,y,{steps:5})
    const mid=await state()
    assert.equal(mid.gesture,'orbit')
    assert.ok(mid.selected===before.selected&&Math.abs(mid.yaw-before.yaw)>.15)
    await page.mouse.up()
    assert.equal((await state()).selected,before.selected)
    console.log(page.viewportSize().width,'· board orbit',{stage:before.stage,x,y,yaw:before.yaw,to:mid.yaw})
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
    await auditHands()
    await zoomTest()
    await page.locator('#pick').tap()
    await settle()
    const wing=await state()
    assert.equal(wing.target,'P1')
    await boardOrbit(true)
    await page.locator('#guide').tap()
    await checkManual()
    await page.touchscreen.tap(90,98)
    assert.ok(!(await state()).manualOpen)
    await page.touchscreen.tap(wing.held.x,wing.held.y)
    await wait()
    assert.ok((await state()).complete,'tap on floating part failed')
    await next()
    const [p,p2]=(await state()).parts
    for(const other of [p,p2,p]){
      await page.touchscreen.tap(other.part.x,other.part.y)
      await settle()
      const held=await state()
      assert.equal(held.selected,other.name)
      assert.ok(held.parked&&held.tip.y<held.split&&(await transform())[other.name])
    }
    await page.touchscreen.tap(p.socket.x,p.socket.y)
    await wait()
    assert.equal((await state()).lastDrop,'orientation')
    await rotateToSeat('P1',0)
    for(const name of ['P2','P3','P4'])await drag(name)
    await next()
    for(const name of ['P1','P2','P6','P3','P4','P5','P7'])await drag(name)
    assert.ok((await state()).complete)
    console.log('412×915 · floating tap, sheet switch, socket tap, direct assembly')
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
    await auditHands()
    const sheet=await checkSheet()
    const cdp=await page.context().newCDPSession(page)
    async function tap(id){
      const b=await page.locator('#'+id).boundingBox()
      assert.ok(b,'missing '+id)
      const point={x:b.x+b.width/2,y:b.y+b.height/2}
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]})
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
      await blank()
    }
    await page.evaluate(()=>{
      window.foldThumb=[]
      for(const type of ['pointerdown','pointermove','pointerup','pointercancel']){
        document.addEventListener(type,e=>window.foldThumb.push({type,x:e.clientX,y:e.clientY,pointer:e.pointerType,id:e.target.closest('button')?.id}),true)
      }
    })
    async function select(name){
      const before=await state()
      for(let i=0;i<before.parts.length;i++){
        await tap('pick')
        const s=await state()
        assert.ok(s.parked)
        if(s.selected===name){
          await checkAllButtonsReachable()
          return
        }
      }
      assert.fail('could not select '+name)
    }
    async function aim(name){
      const s=await state()
      const open=s.parts.filter(p=>!s.installed.includes(p.name)).sort((a,b)=>a.socket.x-b.socket.x||a.socket.y-b.socket.y)
      let index=open.findIndex(o=>o.name===s.target)
      assert.ok(index>=0)
      while(open[index].name!==name){
        await tap('target')
        index=(index+1)%open.length
        const current=await state()
        assert.equal(current.target,open[index].name)
        assert.deepEqual(current.tip,open[index].socket)
      }
    }
    async function seat(name,reject){
      await tap('seat')
      await wait()
      const s=await state()
      assert.equal(s.lastDrop,reject??'fit',JSON.stringify(s))
      assert.equal(s.installed.includes(name),!reject)
      if(reject)assert.ok(s.selected===name&&s.parked)
      else await checkAllButtonsReachable()
    }
    async function autoSeat(name,turn){
      await seat(name,'orientation')
      assert.ok(await page.locator('#rotate.hint').isVisible())
      await tap('rotate')
      await wait()
      const s=await state()
      assert.equal(s.lastDrop,'fit')
      assert.equal(s.parts.find(p=>p.name===name).placedTurn,turn)
      assert.ok(s.installed.includes(name)&&!s.selected)
    }
    await select('P1')
    await seat('P1')
    await tap('play')
    assert.equal((await state()).stage,2)
    await select('P1')
    assert.notEqual((await state()).target,'P1')
    await shot('09_fold_stage2')
    await tap('guide')
    console.log('manual paths',(await checkManual()).paths,'· zero text')
    await shot('10_manual_stage2')
    await tap('manualClose')
    assert.ok(await page.locator('#manual').isHidden())
    await seat('P1','socket')
    await aim('P1')
    await autoSeat('P1',0)
    await tap('guide')
    await checkManual()
    await tap('manualClose')
    for(const name of ['P2','P3','P4']){
      await select(name)
      if(name==='P2')await seat(name,'socket')
      await aim(name)
      await seat(name)
    }
    await tap('play')
    assert.equal((await state()).stage,3)
    await tap('guide')
    await checkManual()
    await tap('manualClose')
    for(const name of ['P1','P2','P6','P3','P4','P5','P7']){
      await select(name)
      await aim(name)
      if(name==='P5'){
        await tap('rotate')
        assert.equal((await state()).parts[4].turn,1)
        await autoSeat(name,2)
        assert.ok(Math.abs((await transform()).P5[0]+1)<1e-6)
      }else await seat(name)
    }
    assert.ok((await state()).complete)
    const path=await page.evaluate(()=>window.foldThumb)
    assert.ok(path.length>=48&&path.every(p=>p.pointer==='touch'&&p.id&&p.type!=='pointercancel'))
    const minX=Math.min(...path.map(p=>p.x)),minY=Math.min(...path.map(p=>p.y))
    const radii=path.map(p=>Math.hypot(690-p.x,830-p.y))
    const reach={minX,minY,rMin:Math.min(...radii),rMax:Math.max(...radii)}
    assert.ok(minX>=258&&minY>=415&&reach.rMin>=100&&reach.rMax<=350,JSON.stringify(reach))
    console.log('690×830 · all stages',reach,'· touch events',path.length,'· sheet',sheet)
    await cdp.detach()
  }
  await foldPhone()
  await resetViewport(412,915)
  await tallPhone()
  await resetViewport(390,844)
  await auditHands()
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
    await page.mouse.move(before.held.x,before.held.y)
    await page.mouse.down()
    assert.equal((await state()).gesture,'lift')
    await page.mouse.move(before.held.x+18,before.held.y-18,{steps:3})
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
  // Occupied joinery is no longer a target. A distant drop returns to the
  // sheet, while the wrong open joint keeps the piece in hand.
  await drag('P4',{target:'P3',reject:'return'})
  await drag('P4',{target:'P1',reject:'socket'})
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
  await drag('P4',{target:'P5',reject:'socket'})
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
  await drag('P7')
  await motion('input-wheel','crown-wheel','P3','P4','P5','P7')
  assert.ok((await state()).complete)
  await crank(3.26)
  await shot('07_stage3_complete')
  await page.setViewportSize({width:1280,height:800})
  await settle()
  assert.equal((await page.locator('main').boundingBox()).width,480)
  await checkSheet()
  await page.locator('#guide').tap()
  await checkManual()
  await page.locator('#manualClose').tap()
  await page.evaluate(()=>window.__KINETIC_TEST__.macro())
  assert.equal((await page.locator('main').boundingBox()).width,1280)
  assert.ok(await page.locator('#hand').isHidden())
  await shot('08_desktop_macro')
  assert.deepEqual(failures,[])
  console.log('PASS · pointer assembly 1/4/7, direct crank, discontinuity, wrong sockets, orientation retention, crown-first order, text-free UI, WebGL, network and console')
}finally{
  await browser?.close();server.close()
}
