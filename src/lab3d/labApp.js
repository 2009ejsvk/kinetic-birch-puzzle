import * as THREE from 'three'
import { createBirchFoley } from '../audio/birchFoley.js'
import { createParticlePool, createStickOverlay, clamp } from './common.js'
import { createQuarterMode } from './mode1_quarter.js'
import { createFlightMode } from './mode2_flight.js'
import { createDioramaMode } from './mode3_diorama.js'
import { createMarbleMode } from './mode4_marble.js'

const MODE_FACTORIES = {
  quarter: createQuarterMode,
  flight: createFlightMode,
  diorama: createDioramaMode,
  marble: createMarbleMode,
}
const TAB_ALIASES = {
  '1': 'quarter',
  quarter: 'quarter',
  '2': 'flight',
  flight: 'flight',
  '3': 'diorama',
  diorama: 'diorama',
  '4': 'marble',
  marble: 'marble',
}

const canvas = document.getElementById('lab-canvas')
const svgStick = document.getElementById('lab-stick')
const tabBtns = [...document.querySelectorAll('#lab-tabs button[data-mode]')]
const statEl = document.getElementById('lab-stat')
const resetBtn = document.getElementById('btn-reset')
const tunerBtn = document.getElementById('btn-tuner')
const muteBtn = document.getElementById('btn-mute')
const tunerEl = document.getElementById('lab-tuner')
const dockEl = document.getElementById('lab-dock')
const hintEl = document.getElementById('lab-hint')

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.05

const camera = new THREE.PerspectiveCamera(45, 1, 0.25, 320)
const foley = createBirchFoley()
const stick = createStickOverlay(svgStick)

let scene = null
let particles = null
let activeMode = null
let activeId = null
let activePointerId = null
let muted = false

function resize() {
  const w = canvas.clientWidth || window.innerWidth
  const h = canvas.clientHeight || window.innerHeight
  renderer.setSize(w, h, false)
  camera.aspect = w / Math.max(1, h)
  camera.updateProjectionMatrix()
}
window.addEventListener('resize', resize)
resize()

function renderTuner() {
  if (!activeMode) return
  const params = activeMode.getParams()
  tunerEl.innerHTML = ''
  for (const item of activeMode.tunerSchema) {
    const row = document.createElement('div')
    row.className = 'tuner-row'
    if (item.type === 'toggle') {
      const head = document.createElement('div')
      head.className = 'tuner-head'
      const lbl = document.createElement('span')
      lbl.textContent = item.label
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = `tuner-toggle ${params[item.key] ? 'on' : ''}`
      btn.textContent = params[item.key] ? 'ON' : 'OFF'
      btn.addEventListener('click', () => {
        const next = !activeMode.getParams()[item.key]
        activeMode.setParam(item.key, next)
        btn.className = `tuner-toggle ${next ? 'on' : ''}`
        btn.textContent = next ? 'ON' : 'OFF'
        hintEl.textContent = activeMode.hint
      })
      head.append(lbl, btn)
      row.append(head)
    } else if (item.type === 'choice') {
      const head = document.createElement('div')
      head.className = 'tuner-head'
      head.textContent = item.label
      const box = document.createElement('div')
      box.className = 'tuner-choices'
      for (const opt of item.options) {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.textContent = opt.label
        if (params[item.key] === opt.value) btn.classList.add('active')
        btn.addEventListener('click', () => {
          activeMode.setParam(item.key, opt.value)
          for (const sib of box.querySelectorAll('button')) sib.classList.remove('active')
          btn.classList.add('active')
          hintEl.textContent = activeMode.hint
        })
        box.append(btn)
      }
      row.append(head, box)
    } else if (item.type === 'range') {
      const head = document.createElement('div')
      head.className = 'tuner-head'
      const lbl = document.createElement('span')
      lbl.textContent = item.label
      const valEl = document.createElement('span')
      valEl.textContent = Number(params[item.key]).toFixed(2)
      head.append(lbl, valEl)

      const inp = document.createElement('input')
      inp.type = 'range'
      inp.min = String(item.min)
      inp.max = String(item.max)
      inp.step = String(item.step)
      inp.value = String(params[item.key])
      inp.addEventListener('input', () => {
        const v = Number(inp.value)
        activeMode.setParam(item.key, v)
        valEl.textContent = v.toFixed(2)
      })
      row.append(head, inp)
    }
    tunerEl.append(row)
  }
}

function clearPointer() {
  if (activePointerId !== null) {
    try {
      canvas.releasePointerCapture(activePointerId)
    } catch {
      // Ignore already released captures
    }
    activePointerId = null
  }
  stick.hide()
}

function switchMode(id) {
  const norm = TAB_ALIASES[id] || 'quarter'
  clearPointer()
  if (activeMode) {
    activeMode.dispose()
    activeMode = null
  }
  if (particles) {
    particles.dispose()
    particles = null
  }

  if (dockEl) {
    dockEl.innerHTML = ''
    dockEl.hidden = true
  }

  scene = new THREE.Scene()
  particles = createParticlePool(scene, 160)
  activeId = norm
  activeMode = MODE_FACTORIES[norm]({
    scene,
    camera,
    foley,
    particles,
    stick,
    dock: dockEl,
    onParamSync: () => {
      renderTuner()
      if (activeMode) hintEl.textContent = activeMode.hint
    },
  })

  for (const btn of tabBtns) {
    btn.classList.toggle('active', btn.dataset.mode === norm)
  }
  hintEl.textContent = activeMode.hint
  renderTuner()

  const url = new URL(location.href)
  const tabIndex = { quarter: '1', flight: '2', diorama: '3', marble: '4' }[norm]
  url.searchParams.set('tab', tabIndex)
  history.replaceState(null, '', url)
}

for (const btn of tabBtns) {
  btn.addEventListener('click', () => {
    foley.unlock()
    foley.popFromSheet(0.45)
    switchMode(btn.dataset.mode)
  })
}

resetBtn.addEventListener('click', () => {
  foley.unlock()
  activeMode?.reset()
  foley.popFromSheet(0.55)
})

tunerBtn.addEventListener('click', () => {
  const nextHidden = !tunerEl.hidden
  tunerEl.hidden = nextHidden
  tunerBtn.classList.toggle('active', !nextHidden)
})

muteBtn.addEventListener('click', () => {
  muted = !muted
  foley.setMuted(muted)
  muteBtn.textContent = muted ? '🔇' : '🔊'
  muteBtn.classList.toggle('active', muted)
  if (!muted) foley.unlock()
})

canvas.addEventListener('pointerdown', e => {
  if (activePointerId !== null) return
  if (e.button && e.button !== 0) return
  foley.unlock()
  activePointerId = e.pointerId
  try {
    canvas.setPointerCapture(e.pointerId)
  } catch {
    // Headless synthetic events may not require pointer capture
  }
  const r = canvas.getBoundingClientRect()
  activeMode?.onPointerDown(e.clientX - r.left, e.clientY - r.top, r)
})

canvas.addEventListener('pointermove', e => {
  if (e.pointerId !== activePointerId) return
  const r = canvas.getBoundingClientRect()
  activeMode?.onPointerMove(e.clientX - r.left, e.clientY - r.top, r)
})

function finishPointer(e) {
  if (e.pointerId !== activePointerId) return
  const r = canvas.getBoundingClientRect()
  activePointerId = null
  try {
    canvas.releasePointerCapture(e.pointerId)
  } catch {
    // Ignore
  }
  activeMode?.onPointerUp(e.clientX - r.left, e.clientY - r.top, r)
}
canvas.addEventListener('pointerup', finishPointer)
canvas.addEventListener('pointercancel', finishPointer)
window.addEventListener('blur', () => clearPointer())

let lastTime = performance.now()
let fpsAvg = 60
let hudClock = 0

function tick(now) {
  const rawDt = (now - lastTime) * 0.001
  lastTime = now
  const dt = clamp(rawDt, 0.001, 0.05)

  if (rawDt > 0.001 && rawDt < 0.25) {
    fpsAvg = fpsAvg * 0.92 + (1 / rawDt) * 0.08
  }

  activeMode?.step(dt)
  particles?.update(dt)
  if (scene) renderer.render(scene, camera)

  hudClock += dt
  if (hudClock >= 0.12 && activeMode) {
    hudClock = 0
    const hs = activeMode.getHudState()
    statEl.textContent = `${hs.collected}/${hs.total} · ${hs.extra} · ${Math.round(fpsAvg)}fps`
  }

  requestAnimationFrame(tick)
}

const initParam = new URLSearchParams(location.search).get('tab') || '1'
switchMode(initParam)
requestAnimationFrame(tick)

window.__LAB3D_TEST__ = {
  switchMode(id) {
    switchMode(id)
    renderer.render(scene, camera)
  },
  reset() {
    activeMode?.reset()
    if (scene) renderer.render(scene, camera)
  },
  setParam(k, v) {
    activeMode?.setParam(k, v)
    renderTuner()
    hintEl.textContent = activeMode?.hint || ''
  },
  tapWorldNode(nodeId) {
    return activeMode?.walkToNode?.(nodeId) ?? false
  },
  stepFrames(n = 30, dt = 1 / 60) {
    for (let i = 0; i < n; i++) {
      activeMode?.step(dt)
      particles?.update(dt)
    }
    if (scene) renderer.render(scene, camera)
  },
  state() {
    return {
      mode: activeId,
      params: activeMode?.getParams(),
      hud: activeMode?.getHudState(),
      sim: activeMode?.getState(),
    }
  },
  metrics() {
    return {
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
    }
  },
}
