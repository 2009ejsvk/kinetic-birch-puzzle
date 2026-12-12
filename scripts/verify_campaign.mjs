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
  await page.goto(baseUrl)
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
      const needTurn = (4 - (part.turn % (4 / part.sym))) % (4 / part.sym)
      await page.evaluate(async ({ name, turns }) => {
        const api = window.__KINETIC_TEST__
        api.crank(0)
        // Seat directly via test harness drop after aligning orientation if needed.
        const st = api.state()
        const p = st.parts.find((x) => x.name === name)
        if (!p) throw Error('Missing part ' + name)
      }, { name: part.name, turns: needTurn })
      // Use UI #pick/rotate only if turn mismatches, else drop cleanly
      if (needTurn > 0) {
        await page.evaluate((name) => {
          const idx = window.__KINETIC_TEST__.state().parts.findIndex((x) => x.name === name)
          return idx
        }, part.name)
        await page.locator('#pick').tap().catch(() => {})
        await waitFree()
        // If another part got picked, select via drop path directly after testing turn
        for (let k = 0; k < needTurn; k++) {
          const cur = await page.evaluate(() => window.__KINETIC_TEST__.state().selected)
          if (cur === part.name) await page.locator('#rotate').tap()
        }
      }
      const res = await page.evaluate(({ name, turns }) => {
        const api = window.__KINETIC_TEST__
        const st = api.state()
        if (st.selected !== name) {
          // Put back previous selection if held, or align directly
          if (turns > 0) {
            // drop once after selecting via click isn't guaranteed; drop directly handles fit check
          }
        }
        return api.drop(name)
      }, { name: part.name, turns: needTurn })
      // If orientation rejected because pick didn't select that exact part, cycle #rotate while holding and seat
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
    await installAllParts(entry.players)

    if (entry.id === 'theatre') {
      await page.locator('#guide').tap()
      const manualInfo = await page.evaluate(() => ({
        open: window.__KINETIC_TEST__.state().manualOpen,
        parts: document.querySelectorAll('#blueprint [data-part]').length,
        checked: document.querySelectorAll('#blueprint .checked').length,
        txt: document.querySelector('#blueprint').textContent,
      }))
      assert.equal(manualInfo.open, true)
      assert.equal(manualInfo.parts, 7)
      assert.equal(manualInfo.checked, 7)
      assert.equal(manualInfo.txt, '')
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
  await fold.goto(baseUrl)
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
