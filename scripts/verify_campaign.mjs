import http from 'node:http'
import { createReadStream, mkdirSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
import { once } from 'node:events'
import assert from 'node:assert/strict'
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

function serveDistSubpath() {
  const server = http.createServer(async (req, res) => {
    try {
      const url = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
      if (!url.startsWith(PREFIX)) throw Error('Out of subpath: ' + url)
      const rel = url.slice(PREFIX.length) || 'index.html'
      const full = resolve(DIST, rel)
      if (!full.startsWith(DIST + sep) || !MIME[extname(full)] || !(await stat(full)).isFile()) {
        throw Error('Not found: ' + rel)
      }
      res.writeHead(200, { 'Content-Type': MIME[extname(full)], 'Cache-Control': 'no-cache' })
      createReadStream(full).pipe(res)
    } catch {
      res.writeHead(404).end()
    }
  })
  return server.listen(0, '127.0.0.1')
}

async function launchBrowser() {
  const options = {
    headless: true,
    args: [
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--enable-unsafe-swiftshader',
      '--use-angle=swiftshader',
      '--disable-background-networking',
    ],
  }
  if (process.env.CHROMIUM_EXECUTABLE_PATH) {
    return chromium.launch({ ...options, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH })
  }
  for (const channel of [undefined, 'chromium', 'msedge', 'chrome']) {
    try {
      return await chromium.launch({ ...options, channel })
    } catch (err) {
      if (channel === 'chrome' || !/doesn't exist|not found/i.test(err.message)) throw err
    }
  }
}

const EXPECTED = [
  { stage: 1, id: 'biplane', players: 4, shot: 'live_01_biplane.png' },
  { stage: 2, id: 'theatre', players: 7, shot: 'live_02_theatre.png' },
  { stage: 3, id: 'gondola', players: 8, shot: 'live_03_gondola.png' },
  { stage: 4, id: 'tourbillon', players: 9, shot: 'live_04_tourbillon.png' },
  { stage: 5, id: 'lighthouse', players: 10, shot: 'live_05_lighthouse.png' },
  { stage: 6, id: 'orrery', players: 12, shot: 'live_06_orrery.png' },
]

function maxMatrixDelta(a, b) {
  let d = 0
  for (let i = 0; i < 16; i++) d = Math.max(d, Math.abs(a[i] - b[i]))
  return d
}

const server = serveDistSubpath()
await once(server, 'listening')
const baseUrl = `http://127.0.0.1:${server.address().port}${PREFIX}`
const puzzleUrl = `${baseUrl}?mode=puzzle`
let browser
try {
  mkdirSync('qa/campaign', { recursive: true })
  browser = await launchBrowser()
  const issues = []
  const attachListeners = (page) => {
    page.on('pageerror', (e) => issues.push('pageerror: ' + e.stack))
    page.on('console', (m) => { if (m.type() === 'error') issues.push('console: ' + m.text()) })
    page.on('requestfailed', (r) => issues.push('requestfailed: ' + r.url() + ' ' + r.failure()?.errorText))
    page.on('response', (r) => { if (r.status() >= 400) issues.push(`http ${r.status()}: ${r.url()}`) })
  }

  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  })
  attachListeners(page)
  await page.goto(puzzleUrl)
  await page.waitForFunction(() => !!window.__KINETIC_TEST__, null, { timeout: 20000 })

  const waitFree = () => page.waitForFunction(() => !window.__KINETIC_TEST__.state().busy, null, { timeout: 20000 })
  const settle = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))

  async function assertLayout(label) {
    const info = await page.evaluate(() => {
      const dock = document.querySelector('#dock')
      const main = document.querySelector('main')
      const levels = [...document.querySelectorAll('#levels button')].filter((b) => !b.hidden)
      const dockRect = dock.getBoundingClientRect()
      const mainRect = main.getBoundingClientRect()
      return {
        text: document.body.innerText.trim(),
        svgTextCount: document.querySelectorAll('svg text').length,
        levelCount: levels.length,
        dockScrollW: dock.scrollWidth,
        dockClientW: dock.clientWidth,
        dockRight: dockRect.x + dockRect.width,
        mainRight: mainRect.x + mainRect.width,
        bottomClearance: window.innerHeight - (dockRect.y + dockRect.height),
      }
    })
    assert.equal(info.text, '', `${label}: visible text detected`)
    assert.equal(info.svgTextCount, 0, `${label}: SVG text detected`)
    assert.equal(info.levelCount, 6, `${label}: expected 6 level dots`)
    assert.ok(info.dockScrollW <= info.dockClientW + 1, `${label}: dock overflow ${info.dockScrollW}>${info.dockClientW}`)
    assert.ok(info.dockRight <= info.mainRight + 1, `${label}: dock exceeds main right`)
    assert.ok(info.bottomClearance >= 64, `${label}: bottom clearance ${info.bottomClearance} < 64`)
  }

  async function installAllParts(expectedCount) {
    const init = await page.evaluate(() => window.__KINETIC_TEST__.state())
    assert.equal(init.parts.length, expectedCount)
    for (const part of init.parts) {
      const curState = await page.evaluate(() => window.__KINETIC_TEST__.state())
      if (curState.installed.includes(part.name)) continue
      const needTurn = (4 - (part.turn % (4 / part.sym))) % (4 / part.sym)
      await page.evaluate(async ({ name }) => {
        const api = window.__KINETIC_TEST__
        api.crank(0)
        const st = api.state()
        const p = st.parts.find((x) => x.name === name)
        if (!p) throw Error('Missing part ' + name)
      }, { name: part.name })
      if (needTurn > 0) {
        await page.locator('#pick').tap().catch(() => {})
        await waitFree()
        for (let k = 0; k < needTurn; k++) {
          const cur = await page.evaluate(() => window.__KINETIC_TEST__.state().selected)
          if (cur === part.name) await page.locator('#rotate').tap()
        }
      }
      const res = await page.evaluate(({ name }) => {
        return window.__KINETIC_TEST__.drop(name)
      }, { name: part.name })
      if (res === 'orientation') {
        for (let t = 0; t < 4; t++) {
          await page.evaluate(() => window.__KINETIC_TEST__.rotate())
          await waitFree()
          const stNow = await page.evaluate(() => window.__KINETIC_TEST__.state())
          if (stNow.installed.includes(part.name)) break
        }
      }
      await waitFree()
      const after = await page.evaluate(() => window.__KINETIC_TEST__.state())
      assert.ok(after.installed.includes(part.name), `Failed to install ${part.name}: lastDrop=${after.lastDrop}`)
    }
    const finalState = await page.evaluate(() => window.__KINETIC_TEST__.state())
    assert.equal(finalState.complete, true, `Stage ${finalState.stageId} not complete`)
  }

  async function verifyManualShot(expectedParts, expectedChecked, shotPath) {
    await page.locator('#guide').tap()
    const info = await page.evaluate(() => ({
      open: window.__KINETIC_TEST__.state().manualOpen,
      parts: document.querySelectorAll('#blueprint [data-part]').length,
      checked: document.querySelectorAll('#blueprint .checked').length,
      txt: document.querySelector('#blueprint').textContent,
      svgTexts: document.querySelectorAll('svg text').length,
    }))
    assert.equal(info.open, true)
    assert.equal(info.parts, expectedParts)
    assert.equal(info.checked, expectedChecked)
    assert.equal(info.txt, '')
    assert.equal(info.svgTexts, 0)
    if (shotPath) await page.screenshot({ path: shotPath })
  }

  for (const entry of EXPECTED) {
    if (entry.stage > 1) {
      await page.locator(`#levels button:nth-child(${entry.stage})`).tap()
      await page.waitForFunction(
        (id) => window.__KINETIC_TEST__.state().stageId === id,
        entry.id,
        { timeout: 20000 }
      )
    }
    await settle()
    await assertLayout(`mobile-${entry.id}`)

    // Floorless check on every cartridge stage
    const s0 = await page.evaluate(() => window.__KINETIC_TEST__.state())
    assert.equal(s0.floorVisible, false, `${entry.id}: floor should be hidden in cartridge mode`)
    assert.equal(s0.contactVisible, false, `${entry.id}: contact blob should be hidden in cartridge mode`)

    // Per-stage UX checks before completing
    if (entry.id === 'biplane') {
      // Install upper-locking-deck first, open manual mid-assembly, screenshot, test interactive pick from manual
      const r0 = await page.evaluate(() => window.__KINETIC_TEST__.drop('upper-locking-deck'))
      assert.equal(r0, 'fit')
      await waitFree()
      await verifyManualShot(4, 1, 'qa/campaign/manual_01_biplane.png')
      await page.locator('#blueprint [data-pick="drive"]').click()
      await waitFree()
      const afterManualPick = await page.evaluate(() => window.__KINETIC_TEST__.state())
      assert.equal(afterManualPick.manualOpen, false, 'clicking manual part should close manual')
      assert.equal(afterManualPick.selected, 'drive', 'clicking drive in manual should lift drive')
      assert.equal(afterManualPick.parked, true)
      await page.locator('#putback').tap()
      await waitFree()
    } else if (entry.id === 'theatre') {
      const p1 = s0.parts.find((p) => p.name === 'P1-orrery-24')
      const p2 = s0.parts.find((p) => p.name === 'P2-orrery-24')
      assert.equal(p1.sym, 4, 'round 24T gear should have sym=4')
      assert.ok(p1.equiv && p1.equiv === p2.equiv, 'P1 and P2 24T gears must share equiv group')
      // Tap P1 on tray, rotate once, capture ghost guide shot, then tap directly on P2's 3D socket!
      await page.touchscreen.tap(p1.part.x, p1.part.y)
      await waitFree()
      await page.locator('#rotate').tap()
      await settle()
      await page.screenshot({ path: 'qa/campaign/ghost_02_theatre.png' })
      await page.touchscreen.tap(p2.socket.x, p2.socket.y)
      await waitFree()
      const afterSwap = await page.evaluate(() => window.__KINETIC_TEST__.state())
      assert.equal(afterSwap.lastDrop, 'fit', 'rotated twin gear tapped onto matching twin socket should fit')
      assert.ok(afterSwap.installed.includes('P2-orrery-24'), 'P2 socket should be filled by swapped twin gear')
      // Verify P3-orrery-20 can be installed immediately BEFORE P1-orrery-24 (no artificial gear order lock)
      const p3Res = await page.evaluate(() => window.__KINETIC_TEST__.drop('P3-orrery-20'))
      assert.equal(p3Res, 'fit', 'P3-orrery-20 should install freely without non-physical order lock')
      await waitFree()
      await verifyManualShot(7, 2, 'qa/campaign/manual_02_theatre.png')
      await page.locator('#manualClose').tap()
    } else if (entry.id === 'lighthouse') {
      // Verify sail-1..4 screen sockets are well separated (not piled on [0,134,39])
      const sails = s0.parts.filter((p) => p.name.startsWith('sail-'))
      assert.equal(sails.length, 4)
      for (let i = 0; i < sails.length; i++) {
        for (let j = i + 1; j < sails.length; j++) {
          const d = Math.hypot(sails[i].socket.x - sails[j].socket.x, sails[i].socket.y - sails[j].socket.y)
          assert.ok(d >= 25, `lighthouse sails ${sails[i].name} & ${sails[j].name} overlapped at dist=${d.toFixed(1)}px`)
        }
      }
      for (const nm of ['capstan-and-key', 'wind-flange', 'dovetail-rotor']) {
        assert.equal(await page.evaluate((n) => window.__KINETIC_TEST__.drop(n), nm), 'fit')
        await waitFree()
      }
      await verifyManualShot(10, 3, 'qa/campaign/manual_05_lighthouse.png')
      await page.locator('#manualClose').tap()
    } else if (entry.id === 'orrery') {
      // Verify planet rings sit in upper celestial frame rather than Y=23 plinth floor
      const selene = s0.parts.find((p) => p.name === 'selene-latitude')
      const gaia = s0.parts.find((p) => p.name === 'gaia-latitude')
      assert.ok(selene.socket.y < s0.split * 0.65, `selene-latitude socket too low (${selene.socket.y} vs split ${s0.split})`)
      assert.ok(gaia.socket.y < s0.split * 0.65, `gaia-latitude socket too low (${gaia.socket.y} vs split ${s0.split})`)
      for (const nm of ['input-40', 'input-30', 'winding-lever', 'lunar-pinion-12']) {
        assert.equal(await page.evaluate((n) => window.__KINETIC_TEST__.drop(n), nm), 'fit')
        await waitFree()
      }
      await verifyManualShot(12, 4, 'qa/campaign/manual_06_orrery.png')
      await page.locator('#manualClose').tap()

      // True unrestricted 360-degree vertical rotation (underside + over the pole flip!)
      const startDragY = 210
      await page.mouse.move(195, startDragY)
      await page.mouse.down()
      await page.mouse.move(195, startDragY - 170, { steps: 8 })
      await settle()
      const underState = await page.evaluate(() => window.__KINETIC_TEST__.state())
      assert.ok(underState.elev < -0.5, `Expected unrestricted underside pitch < -0.5, got ${underState.elev}`)
      await page.screenshot({ path: 'qa/campaign/underside_06_orrery.png' })
      await page.mouse.move(195, startDragY - 390, { steps: 10 })
      await page.mouse.up()
      await settle()
      const flippedState = await page.evaluate(() => window.__KINETIC_TEST__.state())
      assert.ok(flippedState.camUpY < 0, `Expected full 360 tumbling past south pole (camUpY < 0), got ${flippedState.camUpY}`)
      await page.locator('#reset').tap()
      await settle()
      const resetState = await page.evaluate(() => window.__KINETIC_TEST__.state())
      assert.ok(resetState.camUpY > 0.9, `Reset did not restore upright camera: camUpY=${resetState.camUpY}`)
    }

    await installAllParts(entry.players)

    if (entry.id === 'theatre') {
      await verifyManualShot(7, 7, null)
      await page.locator('#manualClose').tap()
    }

    const before = await page.evaluate(() => ({
      t: window.__KINETIC_TEST__.transforms(),
      m: window.__KINETIC_TEST__.metrics(),
    }))
    await page.evaluate(() => window.__KINETIC_TEST__.crank(1.25))
    await settle()
    const after = await page.evaluate(() => ({
      t: window.__KINETIC_TEST__.transforms(),
      m: window.__KINETIC_TEST__.metrics(),
    }))
    let moved = 0
    for (const [k, v] of Object.entries(after.t)) {
      if (before.t[k] && maxMatrixDelta(before.t[k], v) > 1e-3) moved++
    }
    assert.ok(moved > 0, `${entry.id}: crank did not move any solids`)
    await page.screenshot({ path: `qa/campaign/${entry.shot}` })
    console.log(`PASS mobile ${entry.id}: players=${entry.players}, moved=${moved}, calls=${after.m.calls}, tris=${after.m.triangles}`)
  }

  // Test Galaxy Z Fold unfolded viewport + Stage 2 Theatre indigo compass inlay
  const fold = await browser.newPage({
    viewport: { width: 690, height: 829 },
    deviceScaleFactor: 2,
    hasTouch: true,
  })
  attachListeners(fold)
  await fold.goto(puzzleUrl)
  await fold.waitForFunction(() => !!window.__KINETIC_TEST__, null, { timeout: 20000 })
  await fold.locator('#levels button:nth-child(2)').tap()
  await fold.waitForFunction(() => window.__KINETIC_TEST__.state().stageId === 'theatre', null, { timeout: 20000 })
  await fold.evaluate(async () => {
    const api = window.__KINETIC_TEST__
    for (const p of api.state().parts) {
      let res = api.drop(p.name)
      if (res === 'orientation') {
        for (let k = 0; k < 4; k++) {
          api.rotate()
          await new Promise((r) => setTimeout(r, 40))
          if (api.state().installed.includes(p.name)) break
        }
      }
      await new Promise((r) => {
        const poll = () => (api.state().busy ? setTimeout(poll, 20) : r())
        poll()
      })
    }
    api.crank(0.8)
  })
  await fold.waitForTimeout(200)
  const dockFold = await fold.evaluate(() => {
    const dock = document.querySelector('#dock')
    return { sw: dock.scrollWidth, cw: dock.clientWidth, count: document.querySelectorAll('#levels button:not([hidden])').length }
  })
  assert.equal(dockFold.count, 6)
  assert.ok(dockFold.sw <= dockFold.cw + 1, `Z Fold dock overflow ${dockFold.sw}>${dockFold.cw}`)
  await fold.screenshot({ path: 'qa/campaign/fold_02_theatre.png' })
  console.log(`PASS Z-Fold theatre: dock=${dockFold.cw}px, levels=${dockFold.count}`)

  assert.deepEqual(issues, [], 'Runtime issues detected:\n' + issues.join('\n'))
  console.log('ALL 6 CAMPAIGN STAGES + Z-FOLD SUBPATH VERIFICATION PASSED')
} finally {
  if (browser) await browser.close()
  await new Promise((r) => server.close(r))
}
