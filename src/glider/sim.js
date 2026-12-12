export const VERSION_ID = 'v5'
export const FIXED_DT = 1 / 120

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
const unit = x => clamp(x, 0, 1)
const mix = (a, b, t) => a + (b - a) * t
const TAU = Math.PI * 2
function random(s) {
  s.rng = (Math.imul(s.rng, 1664525) + 1013904223) >>> 0
  return s.rng / 4294967296
}

export function createSim(seed = 1) {
  const s = {
    seed, rng: Math.imul(seed, 2654435761) >>> 0, timeError: 0, time: 0, distance: 0, alive: true,
    lives: 3, maxLives: 3, rings: 0, score: 0, streak: 0, multiplier: 1,
    chapter: 0, windup: .75, invulnTimer: 0, hitstopTimer: 0, slowTimer: 0,
    feverTimer: 0, vxBoost: 1, bufferTimer: 0, holding: false, chatter: 0,
    lastInput: -1, pressure: 0, reserve: 0, recovery: 0, calmUntil: 0,
    glider: { x: 0, y: -6, vx: 10, vy: 2, pitch: .1, roll: 0, propAngle: 0,
      radius: 3.4, hitRadius: 2.21, yMin: -42, yMax: 42 },
    events: [], ringsList: [], obstacles: [], nextRing: 0, nextGate: 70,
    gateCount: 0, seq: 0, nextFever: 0, phase: 0
  }
  s.phase = random(s) * TAU
  s.nextFever = 6 + Math.floor(random(s) * 4)
  for (const [x, y] of [[10, -3], [22, 1.5], [34, 3]]) addRing(s, x, y, 3.95)
  s.nextRing = 45
  return s
}

function emit(s, type, value, object = s.glider) {
  s.events.push({ type, value, x: object.x, y: object.y, id: object.id })
}

function addRing(s, x, y, r) {
  const seqIndex = ++s.seq
  const fever = seqIndex === s.nextFever
  if (fever) s.nextFever += 6 + Math.floor(random(s) * 4)
  s.ringsList.push({ id: seqIndex, x, y, r, collectRadius: r * 1.35,
    collected: false, missed: false, kind: fever ? 'fever' : 'normal', seqIndex })
}

// A continuous route read by both the ribbon and the gate cutter. Its maximum
// slope stays below the reachability bound, including the second harmonic.
function route(s, x) {
  const u = x - 34
  return -5 + 8 * Math.cos(.039 * u) - 5.4 * Math.sin(.033 * u) +
    2.45 * (Math.sin(.081 * u + s.phase) - Math.sin(s.phase))
}

function widen(o) {
  if (o.recovery) return
  o.recovery = true
  const extra = o.gapHeight * .06
  o.passMinY -= extra
  o.passMaxY += extra
  o.botY = o.botSolidTop = o.passMinY
  o.topY = o.topSolidBot = o.passMaxY
  o.gapHeight = o.passMaxY - o.passMinY
}

const patterns = [
  ['pillar_pair', 'windmill_blade', 'ceiling_beam', 'breakable_gate'],
  ['ceiling_beam', 'pillar_pair', 'ceiling_beam', 'breakable_gate'],
  ['breakable_gate', 'windmill_blade', 'breakable_gate', 'ceiling_beam'],
  ['pillar_pair', 'ceiling_beam', 'pillar_pair', 'windmill_blade']
]

function direct(s) {
  const x = s.glider.x
  while (s.ringsList.length && s.ringsList[0].x < x - 100) s.ringsList.shift()
  while (s.obstacles.length && s.obstacles[0].x < x - 100) s.obstacles.shift()
  if (s.time < 4) return
  while (s.nextGate <= x + 62) {
    const gx = s.nextGate, center = route(s, gx)
    const kind = patterns[s.chapter][s.gateCount % 4]
    const half = (s.gateCount < 2 ? 14 : 11.6) + random(s) * 1.3 - Math.min(2, s.streak * .09)
    const low = center - half, high = center + half
    const o = { id: ++s.gateCount, x: gx, y: center, w: 7 + 3 * random(s), h: 84,
      kind, topY: high, botY: low, hasBottom: true, hasTop: true,
      topSolidBot: high, botSolidTop: low, passMinY: low, passMaxY: high,
      gapCenter: center, gapHeight: high - low, smashed: false, grazed: false,
      recovery: false, struck: false }
    if (s.recovery > 0) { widen(o); s.recovery-- }
    s.obstacles.push(o)
    s.nextGate += 31 + 7 * random(s) + (s.time < s.calmUntil ? 5 : 0)
  }
  while (s.nextRing < x + 39) {
    const rx = s.nextRing, calm = s.time < s.calmUntil || s.lives === 1
    const bold = !calm && s.streak >= 5
    const wave = bold ? 3.6 * Math.sin(.128 * rx) : 0
    addRing(s, rx, route(s, rx) + wave, calm ? 4.25 : bold ? 2.95 : 3.55)
    s.nextRing += (calm ? 9.2 : bold ? 7.65 : 10.5) + random(s) * .75
  }
}

function nearSegment(px, py, dx, dy, ring, radius) {
  const x = ring.x - px, y = ring.y - py
  if (x < -radius || x > dx + radius) return false
  const f = unit((x * dx + y * dy) / (dx * dx + dy * dy || 1))
  return (x - f * dx) ** 2 + (y - f * dy) ** 2 <= radius * radius
}

// Clip the swept hull to the horizontal slab before comparing vertical extrema.
function clearance(g, px, py, o) {
  const hw = .5 * o.w + g.hitRadius, dx = g.x - px
  if (g.x < o.x - hw || px > o.x + hw) return Infinity
  const a = dx ? unit((o.x - hw - px) / dx) : 0
  const b = dx ? unit((o.x + hw - px) / dx) : 1
  const y0 = mix(py, g.y, a), y1 = mix(py, g.y, b)
  return Math.min(o.hasTop ? o.passMaxY - Math.max(y0, y1) : Infinity,
    o.hasBottom ? Math.min(y0, y1) - o.passMinY : Infinity) - g.hitRadius
}

function resetChain(s) {
  s.streak = 0
  s.multiplier = 1
}

function collect(s, ring) {
  ring.collected = true
  s.rings++
  s.streak++
  s.multiplier = Math.min(9, 1 + Math.floor(s.streak / 3))
  const fever = ring.kind === 'fever'
  if (fever) { s.feverTimer = 4; s.vxBoost = 1.28 }
  const points = (fever ? 40 : 20) * s.multiplier
  s.score += points
  s.windup = unit(s.windup + .22)
  emit(s, fever ? 'fever_ring' : 'ring', points, ring)
  if (s.streak % 5 === 0 && s.lives < s.maxLives) {
    s.lives++
    emit(s, 'heal', 1)
  }
}

function hit(s, o) {
  o.struck = true
  s.lives--
  s.invulnTimer = 1.2
  s.hitstopTimer = .045
  s.slowTimer = .9
  s.feverTimer = 0
  s.vxBoost = 1
  s.glider.vx *= .55
  s.glider.vy = clamp((o.gapCenter - s.glider.y) * 1.2, -16, 16)
  resetChain(s)
  emit(s, 'hit', 1)
  s.calmUntil = s.time + 6
  s.recovery = 2
  for (const next of s.obstacles) {
    if (next.x > o.x && s.recovery) { widen(next); s.recovery-- }
  }
  if (!s.lives) { s.alive = false; emit(s, 'gameover', s.score) }
}

function tick(s, hold, dt) {
  if (s.hitstopTimer > 0) {
    const stop = Math.min(dt, s.hitstopTimer)
    s.hitstopTimer -= stop
    dt -= stop
    if (dt <= 0) return
  }
  const g = s.glider, px = g.x, py = g.y
  const protectedNow = s.invulnTimer > 0
  const increment = dt - s.timeError, nextTime = s.time + increment
  s.timeError = (nextTime - s.time) - increment
  s.time = nextTime
  const chapter = Math.floor(s.time / 36) % 4
  if (chapter !== s.chapter) { s.chapter = chapter; emit(s, 'chapter', chapter) }
  s.invulnTimer = Math.max(0, s.invulnTimer - dt)
  s.slowTimer = Math.max(0, s.slowTimer - dt)
  s.feverTimer = Math.max(0, s.feverTimer - dt)
  s.vxBoost = s.feverTimer > 0 ? 1.28 : 1
  s.chatter = Math.max(0, s.chatter - dt * 1.8)
  if (hold !== s.holding) {
    if (s.time - s.lastInput < .12) s.chatter = unit(s.chatter + .21)
    s.lastInput = s.time
    s.holding = hold
    s.bufferTimer = .08
  } else s.bufferTimer = Math.max(0, s.bufferTimer - dt)

  // Flywheel pressure rounds the corners of thumb pulses. A short release
  // preserves some lift, while a press immediately arrests a diving stall.
  s.windup = unit(s.windup - dt * (.045 + .42 * s.chatter))
  const torque = unit(s.windup / .48)
  const command = hold ? 1 : -.98 + .42 * s.bufferTimer / .08
  s.pressure = mix(s.pressure, command, 1 - Math.exp(-dt * 17))
  const shear = Math.max(0, g.y - g.yMax * .72)
  const cushion = unit((g.yMin + 18 - g.y) / 9)
  const lift = s.pressure * (s.pressure > 0 ? .26 + .74 * torque : 1)
  const authority = 1 - .69 * s.chatter
  const target = (lift * 17.8 * authority - 4 * (1 - torque) - 3.45 * shear +
    27 * cushion - 5 * s.chatter) * (.52 + .48 * unit((s.time - 2) / 2))
  const recovery = hold && g.vy < 0 ? 1.45 : 1
  g.vy = mix(g.vy, target, 1 - Math.exp(-dt * 4.6 * recovery))
  g.y = clamp(py + g.vy * dt, g.yMin, g.yMax)
  if (g.y === g.yMin || g.y === g.yMax) g.vy = 0
  s.reserve = mix(s.reserve, unit(-g.vy / 18), 1 - Math.exp(-dt * 1.6))
  const cruise = 10 + unit(s.time - 4) * (4 + 1.5 * s.reserve + .45 * s.chapter)
  const speed = cruise * (.23 + .77 * torque) * (1 - .65 * s.chatter) *
    (s.slowTimer > 0 ? .55 : 1) * s.vxBoost
  g.vx = mix(g.vx, speed, 1 - Math.exp(-dt * 5))
  g.x += g.vx * dt
  g.pitch = mix(g.pitch, .5 * Math.atan2(g.vy, 16), 1 - Math.exp(-dt * 7))
  g.roll = mix(g.roll, .18 * s.pressure, 1 - Math.exp(-dt * 4))
  g.propAngle = (g.propAngle + dt * (13 + 2 * g.vx)) % TAU
  s.distance = g.x
  direct(s)
  for (const r of s.ringsList) {
    if (r.collected || r.missed) continue
    const radius = r.collectRadius * (s.feverTimer > 0 ? 1.6 : 1)
    if (nearSegment(px, py, g.x - px, g.y - py, r, radius)) collect(s, r)
    else if (g.x > r.x + radius) { r.missed = true; resetChain(s) }
  }
  for (const o of s.obstacles) {
    if (o.struck && s.invulnTimer === 0) o.smashed = true
    if (o.smashed || o.struck) continue
    const gap = clearance(g, px, py, o)
    if (gap <= 0) {
      if (s.feverTimer > 0) {
        o.smashed = true
        s.score += 50
        emit(s, 'smash', 50)
      } else if (!protectedNow && s.invulnTimer <= 0) hit(s, o)
    } else if (gap < 1.3 && !o.grazed) {
      o.grazed = true
      s.score += 2
      emit(s, 'graze', 2)
    }
  }
}

export function stepSim(st, holding, dt = FIXED_DT) {
  st.events.length = 0
  if (!st.alive || !Number.isFinite(dt) || dt <= 0) return st
  const count = Math.ceil(dt / FIXED_DT)
  for (let i = 0; i < count && st.alive; i++) tick(st, !!holding, dt / count)
  return st
}

export function checkInvariants(s, prev = null) {
  const errors = [], g = s.glider
  if (!Number.isFinite(s.time + s.distance + s.score + s.windup + g.x + g.y +
    g.vx + g.vy + g.pitch + g.roll + g.propAngle + s.lives + s.rings + s.streak +
    s.feverTimer + s.invulnTimer + s.hitstopTimer + s.bufferTimer)) errors.push('nonfinite')
  if (g.y < g.yMin || g.y > g.yMax || g.x < 0 || g.vx < 0) errors.push('flight bounds')
  if (s.windup < 0 || s.windup > 1 || s.lives < 0 || s.lives > 3 || !Number.isInteger(s.lives) ||
    s.alive !== (s.lives > 0)) errors.push('economy')
  let last
  for (const o of s.obstacles) {
    if (!(o.w >= 6 && o.w <= 16 && o.passMinY >= -42 && o.passMaxY <= 42 &&
      o.passMaxY - o.passMinY >= 16 && Number.isFinite(o.gapCenter + o.x) &&
      Math.abs(o.gapHeight - (o.passMaxY - o.passMinY)) < 1e-7 &&
      Math.abs(o.gapCenter - (o.passMinY + o.passMaxY) / 2) < 1e-7)) errors.push('gap')
    if (last && Math.abs(o.gapCenter - last.gapCenter) > .62 * Math.max(1, o.x - last.x))
      errors.push('unreachable')
    last = o
  }
  let count = 0, lastRing = -1
  for (const e of s.events) if (e.type === 'ring' || e.type === 'fever_ring') {
    if (lastRing === e.id || !s.ringsList.some(r => r.id === e.id && r.collected) ||
      (prev?.ringsList !== s.ringsList && prev?.ringsList?.some(r => r.id === e.id && r.collected)))
      errors.push('duplicate')
    lastRing = e.id
    count++
  }
  if (prev) {
    if (s.rings !== prev.rings + count) errors.push('collection')
    if (s.lives < prev.lives && (prev.lives - s.lives !== 1 || prev.invulnTimer > 0))
      errors.push('oneshot')
    const p = prev.glider
    if (p && s.time > prev.time && s.time - prev.time <= FIXED_DT + 1e-8) {
      for (const r of s.ringsList) {
        if (!r.collected && !r.missed && nearSegment(p.x, p.y, g.x - p.x, g.y - p.y,
          r, r.collectRadius)) errors.push('ring tunnel')
      }
      if (!(prev.invulnTimer > 0)) for (const o of s.obstacles) {
        if (!o.smashed && !o.struck && clearance(g, p.x, p.y, o) <= 0)
          errors.push('gate tunnel')
      }
    }
  }
  return errors
}



