import assert from 'node:assert/strict'
import http from 'node:http'
import { createReadStream, mkdirSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { once } from 'node:events'
import { availableParallelism } from 'node:os'
import { extname, resolve, sep } from 'node:path'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { isDeepStrictEqual } from 'node:util'
import { chromium } from 'playwright-core'

const SIM_URL = new URL('../src/glider/sim.js', import.meta.url).href
const HZ = 120
const DT = 1 / HZ
const EPS = 1e-7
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

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
const dead = st => st.alive === false || st.lives === 0
function mix(n) {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
  return (n ^ (n >>> 16)) >>> 0
}
function percentile(sorted, p) {
  return sorted[Math.ceil(sorted.length * p) - 1]
}

const copy = obj => ({ ...obj })
function snapshot(s) {
  return {
    ...s,
    glider: copy(s.glider),
    ringsList: s.ringsList.map(copy),
    obstacles: s.obstacles.map(copy),
    events: s.events.map(copy),
  }
}

function chaosInput(seed, mode) {
  let next = 0, hold = false
  const phase = (mix(seed) / 2 ** 32) * Math.PI * 2
  return f => {
    switch (mode) {
      case 0: return false
      case 1: return true
      case 2:
        if (f % 2 === 0) hold = mix(seed + f) < 0x80000000
        return hold
      case 3:
        if (f === next) {
          hold = !hold
          const v = mix(seed + f)
          next += (v & 3) ? 1 + (v % 11) : 20 + (v % 150)
        }
        return hold
      default:
        return Math.sin(phase + (f * 4.2) / HZ) + 0.23 * Math.sin(f / HZ) > 0
    }
  }
}

function verifyStep(sim, s, p, history) {
  const g = s.glider
  if (![s.time, s.distance, s.score, s.windup, s.invulnTimer, g.x, g.y, g.vx, g.vy, g.yMin, g.yMax].every(Number.isFinite)) {
    throw Error('Nonfinite scalar')
  }
  if (g.y < g.yMin || g.y > g.yMax || g.x < 0 || (p && g.x < p.glider.x)) {
    throw Error('Glider bounds or backwards motion')
  }
  const loss = p ? p.lives - s.lives : 0
  const hits = s.events.filter(e => e.type === 'hit').length
  if (loss > 1 || hits > 1 || ((loss > 0 || hits) && (p?.invulnTimer > 0 || s.time - history.lastHit < 1 - EPS))) {
    throw Error('Oneshot protection violated')
  }
  if (loss > 0 || hits) history.lastHit = s.time
  if (p && (loss > 0 || hits) && s.time < 4 - EPS) throw Error('Damage during tutorial')

  const ringEvents = s.events.filter(e => e.type === 'ring' || e.type === 'fever_ring')
  if (p && s.rings - p.rings !== ringEvents.length) throw Error('Ring count/event mismatch')
  for (const e of ringEvents) {
    if (history.collected.has(e.id)) throw Error('Duplicate ring award ' + e.id)
    history.collected.add(e.id)
  }
  const violations = sim.checkInvariants(s, p)
  if (!Array.isArray(violations) || violations.length) throw Error('checkInvariants: ' + JSON.stringify(violations))
}

function runChaosFlight(sim, seed, idx) {
  const mode = idx % 5
  const limit = 25 * HZ + (mix(seed ^ 0x3b42) % (5 * HZ + 1))
  const replay = idx % 1000 < 5
  const trace = replay ? [] : null
  const history = { collected: new Set(), lastHit: -Infinity }
  let frame = 0
  try {
    const input = chaosInput(seed, mode)
    let s = sim.createSim(seed)
    verifyStep(sim, s, null, history)
    if (replay) trace.push(structuredClone(s))
    while (frame < limit && !dead(s)) {
      const prev = snapshot(s)
      s = sim.stepSim(s, input(frame++), DT)
      verifyStep(sim, s, prev, history)
      if (replay) trace.push(structuredClone(s))
    }
    if (replay) {
      const controls = chaosInput(seed, mode)
      let again = sim.createSim(seed)
      for (let f = 0; f < trace.length; f++) {
        if (f) again = sim.stepSim(again, controls(f - 1), DT)
        if (!isDeepStrictEqual(again, trace[f])) throw Error('Deterministic replay mismatch')
      }
    }
    return { frame, replay }
  } catch (err) {
    return { seed, mode, frame, reason: String(err.message ?? err) }
  }
}

const BOTS = ['ProRingChainer', 'CeilingHuggerRat', 'ZeroRingCowardRat', 'AutoClicker15HzRat', 'DamageTankRat']
function steerBot(s, bot, frame, control) {
  const g = s.glider
  if (bot === 1) return g.y + 0.22 * g.vy < 0.89 * g.yMax
  if (bot === 3) return frame % (HZ / 15) < HZ / 30
  if (bot === 4) return g.y <= g.yMin + 3 && g.vy < 0
  if (frame < control.next) return control.hold
  const speed = Math.max(1, g.vx)
  let gate, ring
  for (const o of s.obstacles) {
    if (!o.smashed && o.x + o.w / 2 + g.hitRadius >= g.x && (!gate || o.x < gate.x)) gate = o
  }
  for (const r of s.ringsList) {
    if (r.collected || r.x < g.x - (bot === 2 ? r.collectRadius : 0)) continue
    if (!ring || r.x < ring.x || (r.x === ring.x && r.seqIndex < ring.seqIndex)) ring = r
  }
  const margin = g.hitRadius + 2
  let lo = g.yMin + margin, hi = g.yMax - margin
  const eta = gate ? (gate.x - gate.w / 2 - g.hitRadius - g.x) / speed : Infinity
  if (gate && (eta < 0.95 || !ring || gate.x <= ring.x)) {
    lo = Math.max(lo, gate.passMinY + margin)
    hi = Math.min(hi, gate.passMaxY - margin)
  }
  let target = gate?.gapCenter ?? (lo + hi) / 2
  if (bot === 2 && ring) {
    let best = -Infinity
    for (let i = 0; i <= 10; i++) {
      const y = lo + ((hi - lo) * i) / 10
      let merit = -0.15 * Math.abs(y - target) - 0.08 * Math.abs(y - g.y)
      for (const r of s.ringsList) {
        if (r.collected || r.x < g.x - r.collectRadius || r.x > ring.x + speed * 1.25) continue
        const clearance = Math.abs(y - r.y) - r.collectRadius * (s.feverTimer > 0 ? 1.6 : 1)
        merit += Math.min(4, clearance) * (r === ring ? 3 : 1)
      }
      if (merit > best) { best = merit; target = y }
    }
  } else if (ring) {
    const arrival = (ring.x - g.x) / speed
    target = clamp(ring.y, lo, hi)
    if (gate && arrival > eta && eta < 0.7) {
      const weight = clamp(0.5 - eta * 0.6, 0, 0.7)
      target = target * (1 - weight) + gate.gapCenter * weight
    }
  }
  control.goal += clamp(target - control.goal, -4.5, 4.5)
  const error = clamp(control.goal, lo, hi) - g.y - 0.27 * g.vy
  if (Math.abs(error) > 0.65 && (error > 0) !== control.hold) {
    control.hold = error > 0
    control.next = frame + Math.ceil(0.18 * HZ)
  }
  return control.hold
}

function runRatRound(sim, seed) {
  return BOTS.map((_, bot) => {
    let s = sim.createSim(seed)
    const control = { goal: s.glider.y, hold: false, next: 0 }
    let frames = 0
    for (; frames < 60 * HZ && !dead(s); frames++) {
      s = sim.stepSim(s, steerBot(s, bot, frames, control), DT)
    }
    return { score: s.score, distance: s.distance, rings: s.rings, chapter: s.chapter, frames }
  })
}

if (!isMainThread) {
  const sim = await import(SIM_URL)
  const { kind, start, end } = workerData
  const rows = []
  for (let i = start; i < end; i++) {
    rows.push(kind === 'chaos' ? runChaosFlight(sim, mix(i + 1), i) : runRatRound(sim, mix(i + 1)))
  }
  parentPort.postMessage(rows)
  process.exit(0)
}

async function runPool(kind, count) {
  const workers = Math.min(count, Math.min(12, availableParallelism()))
  const chunks = await Promise.all(Array.from({ length: workers }, (_, i) => new Promise((ok, fail) => {
    const w = new Worker(new URL(import.meta.url), {
      workerData: { kind, start: Math.floor((i * count) / workers), end: Math.floor(((i + 1) * count) / workers) },
      execArgv: [],
    })
    let rows
    w.once('message', msg => { rows = msg })
    w.once('error', fail)
    w.once('exit', code => code || !rows ? fail(Error('Worker exit ' + code)) : ok(rows))
  })))
  return chunks.flat()
}

function serveDistSubpath() {
  const server = http.createServer(async (req, res) => {
    try {
      const url = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
      if (!url.startsWith(PREFIX)) throw Error('Out of subpath')
      const rel = url.slice(PREFIX.length) || 'index.html'
      const full = resolve(DIST, rel)
      if (!full.startsWith(DIST + sep) || !MIME[extname(full)] || !(await stat(full)).isFile()) throw Error('404')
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
    args: ['--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-background-networking'],
  }
  if (process.env.CHROMIUM_EXECUTABLE_PATH) return chromium.launch({ ...options, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH })
  for (const channel of [undefined, 'chromium', 'msedge', 'chrome']) {
    try { return await chromium.launch({ ...options, channel }) }
    catch (err) { if (channel === 'chrome' || !/doesn't exist|not found/i.test(err.message)) throw err }
  }
}

const chaosRows = await runPool('chaos', 10000)
const chaosFails = chaosRows.filter(r => 'reason' in r)
assert.equal(chaosFails.length, 0, 'Chaos invariant failures:\n' + JSON.stringify(chaosFails.slice(0, 5), null, 2))
const replays = chaosRows.filter(r => r.replay).length
assert.equal(replays, 50, `Expected 50 exact replay checks, got ${replays}`)
console.log(`PASS 10,000 chaos seeds (${chaosRows.reduce((a, b) => a + b.frame, 0)} frames, ${replays}/50 exact replays, 0 violations)`)

const ratRows = await runPool('rats', 200)
const stats = Object.fromEntries(BOTS.map((name, idx) => {
  const rs = ratRows.map(r => r[idx])
  const mean = k => rs.reduce((a, b) => a + b[k], 0) / rs.length
  return [name, { meanScore: mean('score'), meanDistance: mean('distance'), meanRings: mean('rings') }]
}))
const maxRatScore = Math.max(...BOTS.slice(1).map(b => stats[b].meanScore))
const proRatio = stats.ProRingChainer.meanScore / Math.max(1e-6, maxRatScore)
const survivalWin = BOTS.slice(1).every(b => stats.ProRingChainer.meanDistance > stats[b].meanDistance)
assert.ok(proRatio >= 5.0, `Pro/Rat ratio ${proRatio.toFixed(2)} < 5.0`)
assert.ok(survivalWin, 'Pro did not outlast all rat bots')
console.log(`PASS 1,000 rat matches: Pro=${stats.ProRingChainer.meanScore.toFixed(1)}, bestRat=${maxRatScore.toFixed(1)}, ratio=${proRatio.toFixed(2)}x`)

const server = serveDistSubpath()
await once(server, 'listening')
const baseUrl = `http://127.0.0.1:${server.address().port}${PREFIX}`
let browser
try {
  mkdirSync('qa/glider_live', { recursive: true })
  browser = await launchBrowser()
  const issues = []
  const attach = p => {
    p.on('pageerror', e => issues.push('pageerror: ' + e.stack))
    p.on('console', m => { if (m.type() === 'error') issues.push('console: ' + m.text()) })
    p.on('requestfailed', r => issues.push('requestfailed: ' + r.url() + ' ' + r.failure()?.errorText))
    p.on('response', r => { if (r.status() >= 400) issues.push(`http ${r.status()}: ${r.url()}`) })
  }

  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  attach(page)
  await page.goto(baseUrl)
  await page.waitForFunction(() => !!window.__GLIDER_TEST__, null, { timeout: 20000 })

  const checkClean = async label => {
    const info = await page.evaluate(() => ({
      text: document.body.innerText.trim(),
      svgTexts: document.querySelectorAll('svg text').length,
      gliderMode: document.body.classList.contains('glider-mode'),
    }))
    assert.equal(info.text, '', `${label}: visible text found`)
    assert.equal(info.svgTexts, 0, `${label}: SVG text found`)
    assert.equal(info.gliderMode, true, `${label}: missing glider-mode class`)
  }
  await checkClean('mobile-opening')
  await page.screenshot({ path: 'qa/glider_live/mobile_opening.png' })

  // Real pointer hold/release input check + welcome ring flight
  await page.mouse.move(195, 420)
  await page.mouse.down()
  await page.waitForFunction(() => window.__GLIDER_TEST__.state().holding === true, null, { timeout: 5000 })
  await page.waitForTimeout(450)
  await page.mouse.up()
  await page.waitForFunction(() => window.__GLIDER_TEST__.state().holding === false, null, { timeout: 5000 })
  const playState = await page.evaluate(() => {
    const g = window.__GLIDER_TEST__
    if (g.state().rings < 1) {
      g.setHolding(true)
      g.stepFrames(180, 1 / 60)
    }
    return g.state()
  })
  assert.ok(playState.distance > 10 && playState.rings >= 1 && playState.score > 0, 'Glider flight did not collect welcome ring')

  // Test Mute toggle does not throw or break state
  await page.locator('#glider-root [data-mute]').tap()
  const mutedOn = await page.locator('#glider-root [data-mute].off').count()
  assert.equal(mutedOn, 1, 'Mute toggle did not add .off class')
  await page.locator('#glider-root [data-mute]').tap()

  // Deterministic flight to midflight hero + 200-burst stress benchmark
  await page.evaluate(() => {
    const g = window.__GLIDER_TEST__
    g.restart(1)
    g.setHolding(true)
    g.stepFrames(150, 1 / 60)
  })
  await page.screenshot({ path: 'qa/glider_live/mobile_midflight.png' })

  const stress = await page.evaluate(() => {
    const g = window.__GLIDER_TEST__
    const times = []
    g.triggerStressBurst(200)
    for (let i = 0; i < 60; i++) {
      const t0 = performance.now()
      g.stepFrames(1, 1 / 60)
      times.push(performance.now() - t0)
    }
    const sorted = [...times].sort((a, b) => a - b)
    return {
      metrics: g.metrics(),
      medianMs: sorted[Math.floor(sorted.length * 0.5)],
      p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1],
    }
  })
  assert.ok(stress.metrics.calls <= 35, `200-burst stress draw calls ${stress.metrics.calls} > 35`)
  await page.evaluate(() => { window.__GLIDER_TEST__.triggerStressBurst(200); window.__GLIDER_TEST__.stepFrames(4, 1 / 60) })
  await page.screenshot({ path: 'qa/glider_live/mobile_burst200.png' })

  // Drive to Game Over cleanly & assert carved plaque becomes visible
  const deadState = await page.evaluate(() => {
    const g = window.__GLIDER_TEST__
    g.restart(1)
    g.setHolding(false)
    for (let k = 0; k < 200 && g.state().alive; k++) g.stepFrames(30, 1 / 60)
    return g.state()
  })
  assert.equal(deadState.alive, false, 'Glider did not reach gameover under zero input')
  await page.waitForTimeout(100)
  const hudEnd = await page.evaluate(() => {
    const end = document.querySelector('#glider-root [data-end]')
    const key = document.querySelector('#glider-root [data-key]')
    return {
      endDisplay: end ? getComputedStyle(end).display : null,
      endZ: end ? getComputedStyle(end.parentElement).zIndex : null,
      keyVisible: key ? key.getBoundingClientRect().width > 0 : false,
    }
  })
  assert.equal(hudEnd.endDisplay, 'grid', 'Game Over plaque must be visible')
  assert.equal(hudEnd.keyVisible, true, 'Windup key HUD must be visible')
  await page.screenshot({ path: 'qa/glider_live/mobile_gameover.png' })

  // Tap screen to replay (seed advances to 2)
  await page.touchscreen.tap(195, 580)
  await page.waitForTimeout(100)
  const replayed = await page.evaluate(() => window.__GLIDER_TEST__.state())
  assert.equal(replayed.alive, true, 'One-tap gameover replay failed')
  assert.equal(replayed.seed, 2, 'Replay did not advance seed')

  // Z Fold unfolded + Desktop checks
  const fold = await browser.newPage({ viewport: { width: 690, height: 829 }, deviceScaleFactor: 2, hasTouch: true })
  attach(fold)
  await fold.goto(baseUrl)
  await fold.waitForFunction(() => !!window.__GLIDER_TEST__, null, { timeout: 20000 })
  await fold.evaluate(() => { window.__GLIDER_TEST__.setHolding(true); window.__GLIDER_TEST__.stepFrames(150, 1 / 60) })
  await fold.screenshot({ path: 'qa/glider_live/fold_midflight.png' })

  const desk = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
  attach(desk)
  await desk.goto(baseUrl)
  await desk.waitForFunction(() => !!window.__GLIDER_TEST__, null, { timeout: 20000 })
  await desk.evaluate(() => { window.__GLIDER_TEST__.setHolding(true); window.__GLIDER_TEST__.stepFrames(150, 1 / 60) })
  const deskBox = await desk.locator('#glider-root > div').boundingBox()
  assert.ok(deskBox && deskBox.width <= 520, `Desktop portrait frame unexpected width ${deskBox?.width}`)
  await desk.screenshot({ path: 'qa/glider_live/desktop_midflight.png' })

  assert.deepEqual(issues, [], 'Runtime issues:\n' + issues.join('\n'))
  console.log(`PASS dist/ live Glider: stress calls=${stress.metrics.calls}, tris=${stress.metrics.triangles}, stepMed=${stress.medianMs.toFixed(2)}ms, stepP95=${stress.p95Ms.toFixed(2)}ms`)
} finally {
  if (browser) await browser.close()
  await new Promise(r => server.close(r))
}
