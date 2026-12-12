// Call unlock() from a user gesture. All timing uses the audio clock, including
// the tooth accumulator, so a backgrounded tab never queues a burst of clicks.
const clamp = (value, fallback, min, max) =>
  Math.max(min, Math.min(max, Number.isFinite(value) ? value : fallback))

export function createBirchFoley(host = globalThis) {
  let context, bus, grain, resuming
  let muted = false, vibrating = false
  let lastSlide = -Infinity, lastPulse = -Infinity, lastGear, fraction = 0
  const voices = new Set()

  async function unlock() {
    if (muted) return false
    try {
      if (!context || context.state === 'closed') {
        const Audio = host.AudioContext || host.webkitAudioContext
        if (!Audio) return false
        const ctx = new Audio()
        const gain = ctx.createGain()
        gain.gain.value = 0.43
        gain.connect(ctx.destination)
        const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.24), ctx.sampleRate)
        const samples = buffer.getChannelData(0)
        for (let i = 0; i < samples.length; ++i) samples[i] = Math.random() * 2 - 1
        context = ctx
        bus = gain
        grain = buffer
        lastSlide = lastPulse = -Infinity
        lastGear = undefined
        fraction = 0
      }
      if (context.state !== 'running') {
        resuming ??= Promise.resolve(context.resume()).finally(() => { resuming = undefined })
        await resuming
      }
      return ready()
    } catch {
      return false // Autoplay restrictions can be retried on the next gesture.
    }
  }

  function ready() {
    return !muted && context?.state === 'running'
  }

  function pulse(duration) {
    if (duration && (!ready() || host.document?.hidden || context.currentTime - lastPulse < 0.045)) return
    try {
      const accepted = host.navigator?.vibrate?.(duration)
      vibrating = !!duration && accepted === true
      if (vibrating) lastPulse = context.currentTime
    } catch {
      // Haptics may be disabled independently by device or iframe policy.
    }
  }

  function setMuted(value) {
    muted = Boolean(value)
    if (!bus || context.state === 'closed') return
    bus.gain.setTargetAtTime(muted ? 0 : 0.43, context.currentTime, 0.004)
    if (muted) {
      for (const source of voices) source.stop(context.currentTime + 0.018)
      if (vibrating) pulse(0)
      lastGear = undefined
      fraction = 0
    }
  }

  // A damped plate mode, or a short grain excitation through a resonant filter.
  function strike(time, hz, duration, level, q = 0, attack = 0.0015) {
    const source = q ? context.createBufferSource() : context.createOscillator()
    const gain = context.createGain()
    const pitch = Math.min(context.sampleRate * 0.42, hz)
    let filter
    if (q) {
      source.buffer = grain
      filter = context.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.value = pitch
      filter.Q.value = q
      source.connect(filter)
      filter.connect(gain)
    } else {
      source.type = 'sine'
      source.frequency.setValueAtTime(pitch * 1.055, time)
      source.frequency.exponentialRampToValueAtTime(pitch, time + 0.010)
      source.connect(gain)
    }
    gain.gain.setValueAtTime(0, time)
    gain.gain.linearRampToValueAtTime(level, time + attack)
    gain.gain.exponentialRampToValueAtTime(0.00005, time + duration)
    gain.connect(bus)
    voices.add(source)
    source.onended = () => {
      voices.delete(source)
      source.disconnect()
      filter?.disconnect()
      gain.disconnect()
    }
    if (q) source.start(time, Math.random() * 0.05)
    else source.start(time)
    source.stop(time + duration + 0.003)
  }

  function popFromSheet(mass = 1) {
    if (!ready()) return
    const t = context.currentTime, m = clamp(mass, 1, 0.25, 4)
    const f = 350 / Math.sqrt(m)
    strike(t, 4600, 0.018, 0.63, 0.9, 0.0004)
    strike(t + 0.009, 2450, 0.034, 0.36, 1.5)
    strike(t + 0.013, f, 0.115, 0.35)
    strike(t + 0.013, f * 2.68, 0.054, 0.12)
    pulse(Math.round(6 + m * 2))
  }

  function slideWood(velocity = 0.5) {
    const v = clamp(velocity, 0.5, 0, 1)
    if (!ready() || !v || context.currentTime - lastSlide < 0.036) return
    lastSlide = context.currentTime
    strike(lastSlide, 560 + 1550 * v, 0.095, 0.18 * Math.sqrt(v), 1.2, 0.012)
  }

  function seatMortise(mass = 1, slot = 1) {
    if (!ready()) return
    const t = context.currentTime, m = clamp(mass, 1, 0.25, 4)
    const f = 162 / Math.sqrt(m)
    const step = [0, 2, 4, 7, 9][(Math.floor(clamp(slot, 1, 1, 1024)) - 1) % 5]
    strike(t, 1260, 0.044, 0.44, 0.7)
    strike(t + 0.002, f, 0.26, 0.59)
    strike(t + 0.003, f * 2.76, 0.104, 0.24)
    strike(t + 0.028, 523.25 * 2 ** (step / 12), 0.31, 0.095, 0, 0.006)
    pulse(Math.round(12 + 4 * m))
  }

  // Invoke while rotating. Consume whole teeth, retaining fractional phase
  // across speed changes. Limit the audible repetition rate to 40 Hz.
  function gearTick(rpm = 1, teeth = 14) {
    if (!ready()) return
    const speed = clamp(Math.abs(Number.isFinite(rpm) ? rpm : 1), 1, 0, 600)
    const count = Math.round(clamp(teeth, 14, 1, 256))
    const now = context.currentTime
    if (speed === 0) {
      lastGear = undefined
      fraction = 0
      return
    }
    if (lastGear !== undefined) {
      fraction += (now - lastGear) * Math.min(40, speed * count / 60)
      lastGear = now
      if (fraction + 1e-9 < 1) return
      fraction = Math.max(0, fraction - Math.floor(fraction + 1e-9))
    }
    lastGear = now
    strike(now, 780 + count * 5, 0.032, 0.081)
    strike(now, 3200, 0.015, 0.13, 1.35, 0.0006)
  }

  function awakenChord() {
    if (!ready()) return
    const t = context.currentTime
    for (const [i, f] of [261.63, 392, 493.88, 587.33, 783.99].entries()) {
      const start = t + i * 0.071
      strike(start, f, 1.04, 0.22, 0, 0.013 + i * 0.003)
      strike(start, f * 3.98, 0.16, 0.058)
      strike(start, f * 6.2, 0.048, 0.075, 1.8)
    }
    pulse([13, 42, 21])
  }

  return { unlock, setMuted, isMuted: () => muted, popFromSheet, slideWood,
    seatMortise, gearTick, awakenChord }
}

export const birchFoley = createBirchFoley()
