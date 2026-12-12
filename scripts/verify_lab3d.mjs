import assert from 'node:assert/strict'
import http from 'node:http'
import { createReadStream, mkdirSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { once } from 'node:events'
import { extname, resolve, sep } from 'node:path'
import { chromium } from 'playwright-core'

const PREFIX = '/kinetic-birch-puzzle/'
const DIST = resolve('dist')
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
}

async function startDistServer() {
  const server = http.createServer(async (req, res) => {
    try {
      const pathName = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
      if (!pathName.startsWith(PREFIX)) throw Error('outside prefix')
      let rel = pathName.slice(PREFIX.length) || 'index.html'
      if (rel.endsWith('/')) rel += 'index.html'
      const file = resolve(DIST, rel)
      if (!file.startsWith(DIST + sep) || !MIME[extname(file)] || !(await stat(file)).isFile()) throw Error('missing')
      res.writeHead(200, { 'Content-Type': MIME[extname(file)], 'Cache-Control': 'no-cache' })
      createReadStream(file).pipe(res)
    } catch {
      res.writeHead(404).end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return { server, baseUrl: `http://127.0.0.1:${server.address().port}${PREFIX}` }
}

async function dragMouse(page, x0, y0, x1, y1, steps = 12, holdMs = 350) {
  await page.mouse.move(x0, y0)
  await page.mouse.down()
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    await page.mouse.move(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)
    await page.waitForTimeout(Math.max(12, Math.floor(holdMs / steps)))
  }
  await page.evaluate(() => window.__LAB3D_TEST__.stepFrames(18, 1 / 60))
  await page.mouse.up()
}

async function launchBrowser() {
  const options = {
    headless: true,
    args: ['--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-background-networking'],
  }
  if (process.env.CHROMIUM_EXECUTABLE_PATH) return chromium.launch({ ...options, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH })
  for (const channel of [undefined, 'chromium', 'msedge', 'chrome']) {
    try { return await chromium.launch({ ...options, channel }) }
    catch (err) { if (channel === 'chrome' || !/doesn't exist|not found/i.test(err.message)) throw err }
  }
}

mkdirSync('qa/lab3d', { recursive: true })
const { server, baseUrl } = await startDistServer()
let browser

try {
  browser = await launchBrowser()

  const issues = []
  const attach = p => {
    p.on('pageerror', e => issues.push('pageerror: ' + e.stack))
    p.on('console', m => { if (m.type() === 'error') issues.push('console: ' + m.text()) })
    p.on('requestfailed', r => issues.push('requestfailed: ' + r.url() + ' ' + r.failure()?.errorText))
    p.on('response', r => { if (r.status() >= 400) issues.push(`http ${r.status()}: ${r.url()}`) })
  }

  // 1. Verify ?mode=3d alias redirects cleanly into lab3d.html
  const redirPage = await browser.newPage({ viewport: { width: 390, height: 844 } })
  attach(redirPage)
  await redirPage.goto(`${baseUrl}?mode=3d`)
  await redirPage.waitForFunction(() => !!window.__LAB3D_TEST__, null, { timeout: 20000 })
  assert.ok(redirPage.url().includes('lab3d.html'), `Expected redirect to lab3d.html, got ${redirPage.url()}`)
  await redirPage.close()

  // 2. Full 4-Mode Mobile (390x844 touch) Verification
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  attach(page)
  await page.goto(`${baseUrl}lab3d.html`)
  await page.waitForFunction(() => !!window.__LAB3D_TEST__, null, { timeout: 20000 })

  // --- Mode 1: Quarter View ---
  const m1Start = await page.evaluate(() => window.__LAB3D_TEST__.state())
  assert.equal(m1Start.mode, 'quarter')

  await page.mouse.move(195, 620)
  await page.mouse.down()
  await page.mouse.move(195, 550, { steps: 6 })
  await page.evaluate(() => window.__LAB3D_TEST__.stepFrames(28, 1 / 60))
  await page.screenshot({ path: 'qa/lab3d/mode1_quarter.png' })
  await page.mouse.up()

  const m1Moved = await page.evaluate(() => window.__LAB3D_TEST__.state().sim)
  const m1Dist = Math.hypot(m1Moved.px - m1Start.sim.px, m1Moved.pz - m1Start.sim.pz)
  assert.ok(m1Dist > 1.8, `Mode 1 drag distance too small: ${m1Dist}`)

  // Quick tap -> jump!
  await page.mouse.move(195, 580)
  await page.mouse.down()
  await page.waitForTimeout(35)
  await page.mouse.up()
  await page.evaluate(() => window.__LAB3D_TEST__.stepFrames(6, 1 / 60))
  const m1Jump = await page.evaluate(() => window.__LAB3D_TEST__.state().sim)
  assert.ok(m1Jump.py > 0.2 && m1Jump.vy > 0, `Mode 1 tap did not jump: py=${m1Jump.py}, vy=${m1Jump.vy}`)

  // AutoOrbit toggle steers camera when turning east
  await page.evaluate(() => window.__LAB3D_TEST__.setParam('autoOrbit', true))
  await dragMouse(page, 180, 600, 250, 600, 8, 220)
  const m1Orbit = await page.evaluate(() => window.__LAB3D_TEST__.state().sim)
  assert.ok(Math.abs(m1Orbit.camYaw - 0.45) > 0.04, `Mode 1 autoOrbit did not turn camera: camYaw=${m1Orbit.camYaw}`)
  const m1Metrics = await page.evaluate(() => window.__LAB3D_TEST__.metrics())

  // --- Mode 2: 3rd-Person Chase 3D Flight ---
  await page.click('#lab-tabs button[data-mode="flight"]')
  await page.waitForFunction(() => window.__LAB3D_TEST__.state().mode === 'flight', null, { timeout: 5000 })
  const m2Start = await page.evaluate(() => window.__LAB3D_TEST__.state().sim)

  await page.mouse.move(195, 580)
  await page.mouse.down()
  await page.mouse.move(250, 520, { steps: 8 })
  await page.evaluate(() => window.__LAB3D_TEST__.stepFrames(28, 1 / 60))
  await page.screenshot({ path: 'qa/lab3d/mode2_flight.png' })
  await page.mouse.up()

  const m2Moved = await page.evaluate(() => window.__LAB3D_TEST__.state().sim)
  const m2Dist = Math.hypot(m2Moved.px - m2Start.px, m2Moved.py - m2Start.py, m2Moved.pz - m2Start.pz)
  assert.ok(m2Dist > 8.0, `Mode 2 distance too small: ${m2Dist}`)
  assert.ok(m2Moved.yaw < -0.1, `Mode 2 right drag did not steer right: yaw=${m2Moved.yaw}`)
  assert.ok(m2Moved.pitch > 0.03, `Mode 2 up drag did not climb: pitch=${m2Moved.pitch}`)

  // Double-tap boost check
  for (let t = 0; t < 2; t++) {
    await page.mouse.move(195, 560)
    await page.mouse.down()
    await page.waitForTimeout(30)
    await page.mouse.up()
    if (t === 0) await page.waitForTimeout(60)
  }
  const m2Boost = await page.evaluate(() => window.__LAB3D_TEST__.state().sim)
  assert.ok(m2Boost.boostTimer > 0.5, `Mode 2 double-tap boost did not trigger: ${m2Boost.boostTimer}`)
  await page.evaluate(() => window.__LAB3D_TEST__.setParam('invertY', true))
  assert.equal((await page.evaluate(() => window.__LAB3D_TEST__.state().params.invertY)), true)
  const m2Metrics = await page.evaluate(() => window.__LAB3D_TEST__.metrics())

  // --- Mode 3: 4-District BG3 Diorama + Scheme A (Pan+Dial) & Scheme B (Orbit+LongPress) ---
  await page.click('#lab-tabs button[data-mode="diorama"]')
  await page.waitForFunction(() => window.__LAB3D_TEST__.state().mode === 'diorama', null, { timeout: 5000 })
  const m3Start = await page.evaluate(() => window.__LAB3D_TEST__.state().sim)
  assert.equal(m3Start.camScheme, 'pan')

  // Scheme A-1: Drag canvas to pan camera pivot > 2.2 units & detach
  await dragMouse(page, 250, 520, 120, 420, 10, 200)
  const m3Panned = await page.evaluate(() => window.__LAB3D_TEST__.state().sim)
  const panDist = Math.hypot(m3Panned.pivotX - m3Start.pivotX, m3Panned.pivotZ - m3Start.pivotZ)
  assert.equal(m3Panned.camDetached, true, 'Scheme A drag did not detach camera')
  assert.ok(panDist > 2.2, `Scheme A pan distance too small: ${panDist}`)

  // Scheme A-2: Drag #diorama-dial horizontally to orbit azimuth > 0.35 rad
  const dialBox = await page.locator('#diorama-dial').boundingBox()
  assert.ok(dialBox && dialBox.width > 60, 'Missing #diorama-dial bounding box')
  await page.mouse.move(dialBox.x + dialBox.width * 0.3, dialBox.y + dialBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(dialBox.x + dialBox.width * 0.85, dialBox.y + dialBox.height / 2, { steps: 10 })
  await page.mouse.up()
  const m3Dial = await page.evaluate(() => window.__LAB3D_TEST__.state().sim)
  assert.ok(Math.abs(m3Dial.azimuth - m3Panned.azimuth) > 0.35, `Dial drag did not rotate azimuth: ${m3Dial.azimuth}`)

  // Scheme A-3: Click #diorama-center to re-center onto character
  await page.click('#diorama-center')
  await page.evaluate(() => window.__LAB3D_TEST__.stepFrames(45, 1 / 60))
  const m3Recentered = await page.evaluate(() => window.__LAB3D_TEST__.state().sim)
  assert.equal(m3Recentered.camDetached, false, 'Center button did not re-attach camera')

  // Scheme A-4: Reset & tap walkable courtyard ahead/left of spawn to trigger BFS pathfinding
  await page.click('#btn-reset')
  await page.waitForTimeout(50)
  const m3TapTargets = [
    [130, 390],
    [195, 320],
    [255, 390],
    [150, 350],
  ]
  let m3Walked = false
  for (const [tx, ty] of m3TapTargets) {
    await page.mouse.move(tx, ty)
    await page.mouse.down()
    await page.waitForTimeout(35)
    await page.mouse.up()
    await page.evaluate(() => window.__LAB3D_TEST__.stepFrames(15, 1 / 60))
    const st = await page.evaluate(() => window.__LAB3D_TEST__.state().sim)
    if (st.pathLen > 0 || Math.hypot(st.px - 0, st.pz - 11.5) > 0.25) {
      m3Walked = true
      break
    }
  }
  assert.ok(m3Walked, 'Mode 3 tap did not initiate pathfinding walk')
  await page.screenshot({ path: 'qa/lab3d/mode3_diorama.png' })

  // Parabolic jump test across West Stepping-Stone Ravine (node 0 -> 28)
  await page.evaluate(() => window.__LAB3D_TEST__.reset())
  await page.evaluate(() => window.__LAB3D_TEST__.tapWorldNode(28))
  let sawJump = false
  for (let stepIdx = 0; stepIdx < 45; stepIdx++) {
    await page.evaluate(() => window.__LAB3D_TEST__.stepFrames(2, 1 / 60))
    const st = await page.evaluate(() => window.__LAB3D_TEST__.state().sim)
    if (st.airborne && st.py > 0.85) {
      sawJump = true
      await page.screenshot({ path: 'qa/lab3d/mode3_jump.png' })
      break
    }
  }
  assert.ok(sawJump, 'Mode 3 did not perform parabolic auto-jump across ravine gap')

  // Scheme B (Orbit + Long-press Scout Pan)
  await page.click('#diorama-scheme')
  const m3BStart = await page.evaluate(() => window.__LAB3D_TEST__.state().sim)
  assert.equal(m3BStart.camScheme, 'orbit')
  await dragMouse(page, 100, 460, 220, 460, 10, 140)
  const m3BOrbited = await page.evaluate(() => window.__LAB3D_TEST__.state().sim)
  assert.ok(Math.abs(m3BOrbited.azimuth - m3BStart.azimuth) > 0.3, `Scheme B drag did not orbit: ${m3BOrbited.azimuth}`)

  await page.mouse.move(195, 500)
  await page.mouse.down()
  await page.waitForTimeout(290)
  await page.mouse.move(120, 430, { steps: 8 })
  await page.mouse.up()
  const m3BScout = await page.evaluate(() => window.__LAB3D_TEST__.state().sim)
  assert.equal(m3BScout.scoutTriggered, true, 'Scheme B long-press did not trigger scout mode')
  assert.equal(m3BScout.camDetached, true, 'Scheme B scout did not detach camera')
  assert.ok(Math.hypot(m3BScout.pivotX - m3BOrbited.pivotX, m3BScout.pivotZ - m3BOrbited.pivotZ) > 1.2,
    'Scheme B long-press drag did not pan camera')
  const m3Metrics = await page.evaluate(() => window.__LAB3D_TEST__.metrics())

  // --- Mode 4: Momentum Marble Run (Stick + Slingshot) ---
  await page.click('#lab-tabs button[data-mode="marble"]')
  await page.waitForFunction(() => window.__LAB3D_TEST__.state().mode === 'marble', null, { timeout: 5000 })
  const m4Start = await page.evaluate(() => window.__LAB3D_TEST__.state().sim)

  await page.mouse.move(195, 600)
  await page.mouse.down()
  await page.mouse.move(195, 520, { steps: 6 })
  await page.evaluate(() => window.__LAB3D_TEST__.stepFrames(35, 1 / 60))
  await page.screenshot({ path: 'qa/lab3d/mode4_marble.png' })
  await page.mouse.up()

  const m4Rolled = await page.evaluate(() => window.__LAB3D_TEST__.state().sim)
  const m4Dist = Math.hypot(m4Rolled.px - m4Start.px, m4Rolled.pz - m4Start.pz)
  assert.ok(m4Dist > 3.0, `Mode 4 marble roll distance too small: ${m4Dist}`)

  // Open tuner UI -> switch to Slingshot -> pull back and release!
  await page.click('#btn-tuner')
  await page.click('#lab-tuner .tuner-choices button:nth-child(2)')
  await page.click('#btn-tuner')
  await page.evaluate(() => window.__LAB3D_TEST__.reset())
  await page.mouse.move(195, 480)
  await page.mouse.down()
  await page.mouse.move(195, 560, { steps: 8 })
  await page.mouse.up()
  await page.evaluate(() => window.__LAB3D_TEST__.stepFrames(4, 1 / 60))
  const m4Sling = await page.evaluate(() => window.__LAB3D_TEST__.state().sim)
  assert.equal(m4Sling.controlStyle, 'sling')
  assert.ok(Math.hypot(m4Sling.vx, m4Sling.vz) > 6.0, `Mode 4 slingshot release velocity low: vx=${m4Sling.vx}, vz=${m4Sling.vz}`)

  // Repeated switch leak check
  for (const id of ['quarter', 'flight', 'diorama', 'marble', 'quarter']) {
    await page.evaluate(m => window.__LAB3D_TEST__.switchMode(m), id)
  }
  const finalMem = await page.evaluate(() => window.__LAB3D_TEST__.metrics())
  assert.ok(finalMem.calls <= 80 && m1Metrics.calls <= 80 && m2Metrics.calls <= 80 && m3Metrics.calls <= 80,
    `Excessive draw calls: m1=${m1Metrics.calls}, m2=${m2Metrics.calls}, m3=${m3Metrics.calls}, final=${finalMem.calls}`)
  assert.ok(finalMem.geometries <= 160, `Geometry leak after mode switches: ${finalMem.geometries}`)

  // 3. Z Fold unfolded layout screenshot
  const fold = await browser.newPage({ viewport: { width: 690, height: 829 }, deviceScaleFactor: 2, hasTouch: true })
  attach(fold)
  await fold.goto(`${baseUrl}lab3d.html?tab=1`)
  await fold.waitForFunction(() => !!window.__LAB3D_TEST__, null, { timeout: 20000 })
  await fold.mouse.move(345, 580)
  await fold.mouse.down()
  await fold.mouse.move(395, 535, { steps: 5 })
  await fold.evaluate(() => window.__LAB3D_TEST__.stepFrames(24, 1 / 60))
  await fold.screenshot({ path: 'qa/lab3d/fold_mode1.png' })
  await fold.mouse.up()

  // 4. Desktop layout screenshot (with tuner open)
  const desk = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
  attach(desk)
  await desk.goto(`${baseUrl}lab3d.html?tab=3`)
  await desk.waitForFunction(() => !!window.__LAB3D_TEST__, null, { timeout: 20000 })
  await desk.click('#btn-tuner')
  await desk.evaluate(() => window.__LAB3D_TEST__.stepFrames(20, 1 / 60))
  await desk.screenshot({ path: 'qa/lab3d/desktop_mode3.png' })

  assert.deepEqual(issues, [], 'Runtime issues:\n' + issues.join('\n'))
  console.log(`PASS lab3d 4-mode verification! drawCalls(m1=${m1Metrics.calls}, m2=${m2Metrics.calls}, m3=${m3Metrics.calls}, m4=${finalMem.calls}), memGeos=${finalMem.geometries}`)
} finally {
  if (browser) await browser.close()
  await new Promise(r => server.close(r))
}
