import * as THREE from 'three'
import {
  TAU,
  clamp,
  damp,
  dampAngle,
  wrapAngle,
  createMaterials,
  setupLighting,
  createGearMesh,
  createBeaconMesh,
  createBirchAutomaton,
} from './common.js'

function makeWedgeGeometry(width, height, length) {
  const shape = new THREE.Shape()
  shape.moveTo(0, 0)
  shape.lineTo(length, 0)
  shape.lineTo(length, height)
  shape.closePath()
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false })
  geo.rotateY(Math.PI / 2)
  geo.translate(-width / 2, 0, length / 2)
  return geo
}

function makeLeverMesh(materials) {
  const group = new THREE.Group()
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.50, 0.22, 16), materials.walnut)
  base.position.y = 0.11
  base.castShadow = true
  base.receiveShadow = true
  group.add(base)

  const armPivot = new THREE.Group()
  armPivot.position.y = 0.22
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.92, 10), materials.brass)
  stick.position.y = 0.46
  stick.castShadow = true
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 12), materials.terracotta)
  knob.position.y = 0.94
  knob.castShadow = true
  armPivot.add(stick, knob)
  armPivot.rotation.z = 0.48
  group.add(armPivot)

  const ring = new THREE.Mesh(new THREE.RingGeometry(0.65, 0.80, 28), materials.ghostRing)
  ring.rotation.x = -Math.PI / 2
  ring.position.y = 0.03
  group.add(ring)

  return { group, armPivot, ring, knob }
}

export function createQuarterMode({ scene, camera, foley, particles, stick }) {
  const matPack = createMaterials(38)
  const { materials } = matPack
  setupLighting(scene, { sky: 0xf4ead8, fogNear: 34, fogFar: 96, sunPos: [18, 32, 16], shadowSize: 25 })

  camera.fov = 42
  camera.updateProjectionMatrix()

  const world = new THREE.Group()
  scene.add(world)

  const geometries = []
  const trackGeo = g => {
    geometries.push(g)
    return g
  }

  const addBox = (x, y, z, w, h, d, mat, parent = world) => {
    const geo = trackGeo(new THREE.BoxGeometry(w, h, d))
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.castShadow = true
    m.receiveShadow = true
    parent.add(m)
    return m
  }

  // Main courtyard ground (top at y = 0)
  const floorGeo = trackGeo(new THREE.BoxGeometry(38, 1.0, 38))
  const floor = new THREE.Mesh(floorGeo, materials.gridFloor)
  floor.position.set(0, -0.5, 0)
  floor.receiveShadow = true
  world.add(floor)

  // Low outer wooden trim walls
  addBox(0, 0.35, -19.2, 39.2, 0.7, 0.6, materials.walnut)
  addBox(0, 0.35, 19.2, 39.2, 0.7, 0.6, materials.walnut)
  addBox(-19.2, 0.35, 0, 0.6, 0.7, 38.0, materials.walnut)
  addBox(19.2, 0.35, 0, 0.6, 0.7, 38.0, materials.walnut)

  // North Terraces (NW & NE split by drawbridge gap at x in [-2.5, 2.5], z in [-16, -7], y = 2.6)
  addBox(-8.75, 1.3, -11.5, 12.5, 2.6, 9.0, materials.birchWarm)
  addBox(-8.75, 2.56, -11.5, 12.6, 0.14, 9.1, materials.walnut)

  addBox(8.75, 1.3, -11.5, 12.5, 2.6, 9.0, materials.birchWarm)
  addBox(8.75, 2.56, -11.5, 12.6, 0.14, 9.1, materials.walnut)

  // Back wall between terraces at z = -15.4
  addBox(0, 1.3, -15.4, 5.2, 2.6, 1.2, materials.birch)

  // NW Sloped Ramp: z in [-7.0, 0.0], x in [-11.5, -7.0], y: 0 -> 2.6
  const rampGeo = trackGeo(makeWedgeGeometry(4.5, 2.6, 7.0))
  const rampMesh = new THREE.Mesh(rampGeo, materials.birchWarm)
  rampMesh.position.set(-9.25, 0, -3.5)
  rampMesh.castShadow = true
  rampMesh.receiveShadow = true
  world.add(rampMesh)

  // Central Drawbridge (Lever 1) hinged at z = -13.6, spans z in [-13.6, -8.8], x in [-2.45, 2.45], y = 2.6
  const drawPivot = new THREE.Group()
  drawPivot.position.set(-2.5, 2.44, -11.2)
  const drawDeck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.0, 0.32, 4.4)), materials.brass)
  drawDeck.position.set(2.5, 0, 0)
  drawDeck.castShadow = true
  drawDeck.receiveShadow = true
  drawPivot.add(drawDeck)
  world.add(drawPivot)

  // East Overpass / Underpass Archway: x in [7.5, 13.5], z in [-2.0, 10.0], deck y = 2.6
  // Two piers leaving tunnel z in [1.4, 6.6] open underneath!
  addBox(10.5, 1.15, -0.3, 6.0, 2.3, 3.4, materials.birch)
  addBox(10.5, 1.15, 8.3, 6.0, 2.3, 3.4, materials.birch)
  // Upper deck slab over piers + tunnel: y in [2.3, 2.6], z in [-2.0, 10.0]
  addBox(10.5, 2.45, 4.0, 6.2, 0.32, 12.2, materials.birchWarm)
  // SE Ramp up to Overpass: x in [8.3, 12.7], z in [10.0, 16.5], y: 2.6 -> 0
  const seRampGeo = trackGeo(makeWedgeGeometry(4.4, 2.6, 6.5))
  const seRamp = new THREE.Mesh(seRampGeo, materials.birchWarm)
  seRamp.rotation.y = Math.PI
  seRamp.position.set(10.5, 0, 13.25)
  seRamp.castShadow = true
  seRamp.receiveShadow = true
  world.add(seRamp)

  // Rotating Gear Bridge between Overpass (z=-2.0) and NE Terrace (z=-7.0)
  const gearCenter = { x: 10.5, z: -4.5, y: 2.6, r: 3.1 }
  const gearMesh = createGearMesh(14, gearCenter.r, 0.34, materials.birchWarm, 0.16)
  gearMesh.position.set(gearCenter.x, gearCenter.y - 0.17, gearCenter.z)
  world.add(gearMesh)
  addBox(gearCenter.x, 1.2, gearCenter.z, 0.7, 2.4, 0.7, materials.walnut)

  // West Stepping Stones
  const stones = [
    { x: -6.5, y: 0.85, z: 6.8, r: 1.55 },
    { x: -10.5, y: 1.70, z: 5.5, r: 1.55 },
    { x: -14.0, y: 2.55, z: 2.8, r: 1.75 },
  ]
  for (const s of stones) {
    const cyl = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(s.r, s.r * 1.06, s.y, 18)), materials.birch)
    cyl.position.set(s.x, s.y / 2, s.z)
    cyl.castShadow = true
    cyl.receiveShadow = true
    world.add(cyl)
  }

  // West Vertical Lift Platform (Lever 2): x = -14.0, z = -3.2, size 3.6 x 3.6
  const liftPlatform = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.6, 0.34, 3.6)), materials.sage)
  liftPlatform.position.set(-14.0, 0.1, -3.2)
  liftPlatform.castShadow = true
  liftPlatform.receiveShadow = true
  world.add(liftPlatform)
  addBox(-15.7, 1.8, -3.2, 0.32, 3.6, 0.32, materials.walnut)

  // Decorative wooden gear tower accent in SW courtyard
  const propGear = createGearMesh(10, 1.6, 0.28, materials.walnut, 0.25)
  propGear.rotation.x = Math.PI / 2
  propGear.position.set(0, 3.1, -15.4)
  world.add(propGear)

  // 3 Interactive Brass Levers
  const levers = [
    { id: 'bridge', x: -4.4, y: 2.6, z: -9.2, active: false, progress: 0, visual: makeLeverMesh(materials) },
    { id: 'lift', x: -3.6, y: 0.0, z: 2.4, active: false, progress: 0, visual: makeLeverMesh(materials) },
    { id: 'gearBoost', x: 5.4, y: 2.6, z: -9.2, active: false, progress: 0, visual: makeLeverMesh(materials) },
  ]
  for (const lv of levers) {
    lv.visual.group.position.set(lv.x, lv.y, lv.z)
    world.add(lv.visual.group)
  }

  // 12 Collectible Golden Beacons across levels & routes
  const beaconSpecs = [
    [0.0, 0.9, 1.5],
    [-9.25, 2.2, -3.5],
    [-6.6, 3.5, -11.5],
    [0.0, 3.5, -11.2],
    [10.5, 3.5, -11.5],
    [10.5, 3.5, -4.5],
    [10.5, 3.5, 4.0],
    [10.5, 0.9, 4.0], // Underpass tunnel beacon!
    [-6.5, 1.75, 6.8],
    [-10.5, 2.6, 5.5],
    [-14.0, 3.45, 2.8],
    [-14.0, 3.5, -11.5],
  ]
  const beacons = beaconSpecs.map(([x, y, z], i) => {
    const mesh = createBeaconMesh(materials)
    mesh.position.set(x, y, z)
    world.add(mesh)
    return { x, y, z, baseY: y, phase: i * 0.55, collected: false, mesh }
  })

  // Player Birch Automaton + Grounded Contact Shadow
  const automaton = createBirchAutomaton(materials)
  world.add(automaton.root)
  world.add(automaton.shadow)

  const state = {
    px: 0,
    py: 0,
    pz: 7.5,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: Math.PI,
    grounded: true,
    coyote: 0,
    jumpBuffer: 0,
    dashTimer: 0,
    gearAngle: 0,
    gearSpeed: 0.45,
    bridgeT: 0,
    liftT: 0,
    liftY: 0.18,
    score: 0,
    beaconsCollected: 0,
    respawnTimer: 0,
    interactingLever: null,
    interactHold: 0,
    camYaw: 0.45,
    camLookX: 0,
    camLookY: 0.8,
    camLookZ: 7.5,
    stickActive: false,
    stickOx: 0,
    stickOy: 0,
    stickCx: 0,
    stickCy: 0,
    downAt: 0,
    lastTapAt: -10,
    clock: 0,
    params: {
      autoOrbit: false,
      moveSpeed: 1.0,
      autoJump: false,
    },
  }

  function reset() {
    state.px = 0
    state.py = 0
    state.pz = 7.5
    state.vx = state.vy = state.vz = 0
    state.yaw = Math.PI
    state.grounded = true
    state.coyote = 0
    state.jumpBuffer = 0
    state.dashTimer = 0
    state.bridgeT = 0
    state.liftT = 0
    state.liftY = 0.18
    state.gearAngle = 0
    state.gearSpeed = 0.45
    state.beaconsCollected = 0
    state.respawnTimer = 0
    state.interactingLever = null
    state.interactHold = 0
    state.camYaw = 0.45
    state.camLookX = 0
    state.camLookY = 0.8
    state.camLookZ = 7.5
    state.stickActive = false
    stick.hide()
    for (const lv of levers) {
      lv.active = false
      lv.progress = 0
    }
    for (const b of beacons) {
      b.collected = false
      b.mesh.visible = true
    }
    syncCamera(1)
  }

  // Evaluate highest walkable surface <= curY + stepSlack
  function sampleFloor(x, z, curY, stepSlack = 0.72) {
    let bestY = 0
    let onGear = false

    const accept = y => {
      if (y <= curY + stepSlack && y > bestY) {
        bestY = y
        onGear = false
        return true
      }
      return false
    }

    // NW & NE Terraces
    if (x >= -15.1 && x <= -2.45 && z >= -16.1 && z <= -6.9) accept(2.6)
    if (x >= 2.45 && x <= 15.1 && z >= -16.1 && z <= -6.9) accept(2.6)

    // Central Drawbridge when lowered (>0.78)
    if (state.bridgeT > 0.78 && x >= -2.6 && x <= 2.6 && z >= -13.5 && z <= -8.9) accept(2.6)

    // NW Sloped Ramp
    if (x >= -11.6 && x <= -6.9 && z >= -7.1 && z <= 0.2) {
      const t = clamp(-z / 7.0, 0, 1)
      accept(t * 2.6)
    }

    // East Overpass Upper Deck (excludes underside automatically because bestY stays 0 when curY < 1.8!)
    if (x >= 7.3 && x <= 13.7 && z >= -2.1 && z <= 10.1) accept(2.6)

    // SE Sloped Ramp
    if (x >= 8.2 && x <= 12.8 && z >= 9.9 && z <= 16.7) {
      const t = clamp((16.5 - z) / 6.5, 0, 1)
      accept(t * 2.6)
    }

    // Rotating Gear Bridge
    const gd = Math.hypot(x - gearCenter.x, z - gearCenter.z)
    if (gd <= gearCenter.r - 0.15) {
      if (accept(gearCenter.y)) onGear = true
    }

    // Stepping stones
    for (const s of stones) {
      if (Math.hypot(x - s.x, z - s.z) <= s.r + 0.12) accept(s.y)
    }

    // Vertical Lift
    if (Math.abs(x - -14.0) <= 1.88 && Math.abs(z - -3.2) <= 1.88) {
      accept(state.liftY + 0.17)
    }

    return { y: bestY, onGear }
  }

  // Push player out of solid pillars below deck level
  function resolveSolidWalls(dt) {
    const R = 0.42
    // Courtyard perimeter
    state.px = clamp(state.px, -18.5, 18.5)
    state.pz = clamp(state.pz, -18.5, 18.5)

    // Overpass solid piers (only block if feet < 2.2)
    if (state.py < 2.2) {
      const pushBox = (cx, cz, hw, hd) => {
        const dx = state.px - cx
        const dz = state.pz - cz
        const ox = hw + R - Math.abs(dx)
        const oz = hd + R - Math.abs(dz)
        if (ox > 0 && oz > 0) {
          if (ox < oz) {
            state.px += dx > 0 ? ox : -ox
            state.vx = 0
          } else {
            state.pz += dz > 0 ? oz : -oz
            state.vz = 0
          }
        }
      }
      pushBox(10.5, -0.3, 3.0, 1.7)
      pushBox(10.5, 8.3, 3.0, 1.7)
      // NW & NE terrace solid bases when approaching from steep side
      pushBox(-8.75, -11.5, 6.25, 4.5)
      pushBox(8.75, -11.5, 6.25, 4.5)
      pushBox(0, -15.4, 2.6, 0.6)
      // Stepping stone vertical shafts
      for (const s of stones) {
        if (state.py < s.y - 0.35) {
          const dx = state.px - s.x
          const dz = state.pz - s.z
          const d = Math.hypot(dx, dz)
          const minD = s.r + R * 0.65
          if (d < minD && d > 1e-4) {
            state.px = s.x + (dx / d) * minD
            state.pz = s.z + (dz / d) * minD
          }
        }
      }
    }
    void dt
  }

  function triggerLever(lv) {
    lv.active = !lv.active
    foley?.seatMortise(1.1, lv.active ? 5 : 2)
    particles?.burst({ x: lv.x, y: lv.y + 0.8, z: lv.z }, 0xffd564, 18, 5.2)
    if (lv.id === 'gearBoost') {
      state.gearSpeed = lv.active ? 1.05 : 0.45
    }
  }

  function syncCamera(dt) {
    const speedXZ = Math.hypot(state.vx, state.vz)
    if (state.params.autoOrbit && speedXZ > 1.2) {
      // Gently steer camera behind movement vector while avoiding abrupt flips
      const moveHeading = Math.atan2(state.vx, state.vz)
      const desiredAz = wrapAngle(moveHeading + Math.PI)
      state.camYaw = dampAngle(state.camYaw, desiredAz, 1.45, dt)
    } else if (!state.params.autoOrbit) {
      state.camYaw = dampAngle(state.camYaw, 0.45, 5.0, dt)
    }

    const lookAhead = 2.0
    const spdNorm = clamp(speedXZ / 7.5, 0, 1)
    const tx = state.px + Math.sin(state.yaw) * lookAhead * spdNorm
    const ty = state.py + 0.9
    const tz = state.pz + Math.cos(state.yaw) * lookAhead * spdNorm

    state.camLookX = damp(state.camLookX, tx, 7.5, dt)
    state.camLookY = damp(state.camLookY, ty, 6.0, dt)
    state.camLookZ = damp(state.camLookZ, tz, 7.5, dt)

    const dist = 17.5 * (camera.aspect < 0.75 ? clamp(0.75 / camera.aspect, 1.0, 1.28) : 1.0)
    const elev = 0.72
    const horiz = Math.cos(elev) * dist
    const vert = Math.sin(elev) * dist
    camera.position.set(
      state.camLookX + Math.sin(state.camYaw) * horiz,
      state.camLookY + vert,
      state.camLookZ + Math.cos(state.camYaw) * horiz,
    )
    camera.lookAt(state.camLookX, state.camLookY, state.camLookZ)
  }

  function onPointerDown(x, y) {
    state.stickActive = true
    state.stickOx = x
    state.stickOy = y
    state.stickCx = x
    state.stickCy = y
    state.downAt = performance.now()
    stick.showStick(x, y, x, y, 64)
  }

  function onPointerMove(x, y) {
    if (!state.stickActive) return
    state.stickCx = x
    state.stickCy = y
    // Follow-anchor: keep thumb origin responsive so quick reversals never lag
    const dx = x - state.stickOx
    const dy = y - state.stickOy
    const dist = Math.hypot(dx, dy)
    const maxFollow = 78
    if (dist > maxFollow) {
      const pull = (dist - maxFollow) / dist
      state.stickOx += dx * pull
      state.stickOy += dy * pull
    }
    stick.showStick(state.stickOx, state.stickOy, state.stickCx, state.stickCy, 64)
  }

  function onPointerUp(x, y) {
    if (!state.stickActive) return
    const elapsed = performance.now() - state.downAt
    const drag = Math.hypot(x - state.stickOx, y - state.stickOy)
    state.stickActive = false
    stick.hide()

    if (elapsed < 220 && drag < 12) {
      const now = performance.now()
      state.jumpBuffer = 0.14
      if (now - state.lastTapAt < 280) {
        // Double-tap -> crisp forward dash burst!
        state.dashTimer = 0.22
        state.vx += Math.sin(state.yaw) * 7.2
        state.vz += Math.cos(state.yaw) * 7.2
        foley?.popFromSheet(0.6)
        particles?.burst({ x: state.px, y: state.py + 0.5, z: state.pz }, 0xffe49c, 10, 4.0)
      }
      state.lastTapAt = now
    }
  }

  function step(dt) {
    state.clock += dt

    // Update animated mechanisms
    state.gearAngle = (state.gearAngle + state.gearSpeed * dt) % TAU
    gearMesh.rotation.y = state.gearAngle
    propGear.rotation.z = -state.gearAngle * 0.8

    const bridgeTarget = levers[0].active ? 1 : 0
    state.bridgeT = damp(state.bridgeT, bridgeTarget, 5.5, dt)
    drawPivot.rotation.z = (1 - state.bridgeT) * 1.15

    const liftTarget = levers[1].active ? 1 : 0
    state.liftT = damp(state.liftT, liftTarget, 2.8, dt)
    state.liftY = 0.18 + state.liftT * 2.42
    liftPlatform.position.y = state.liftY

    for (const lv of levers) {
      lv.progress = damp(lv.progress, lv.active ? 1 : 0, 8, dt)
      lv.visual.armPivot.rotation.z = 0.48 - lv.progress * 0.96
      lv.visual.knob.material = lv.active ? materials.accentGlow : materials.terracotta
      lv.visual.ring.scale.setScalar(1 + Math.sin(state.clock * 4) * 0.06)
    }

    // 1. Convert screen-space stick vector into camera-relative world XZ force
    let joyX = 0
    let joyY = 0
    let joyMag = 0
    if (state.stickActive) {
      const dx = state.stickCx - state.stickOx
      const dy = state.stickCy - state.stickOy
      const maxR = 64
      const raw = Math.hypot(dx, dy)
      if (raw > 4) {
        joyMag = clamp((raw - 4) / (maxR - 4), 0, 1)
        joyX = (dx / raw) * joyMag
        joyY = (dy / raw) * joyMag
      }
    }

    // Camera forward = (-sin camYaw, -cos camYaw), right = (cos camYaw, -sin camYaw)
    const fwX = -Math.sin(state.camYaw)
    const fwZ = -Math.cos(state.camYaw)
    const rtX = Math.cos(state.camYaw)
    const rtZ = -Math.sin(state.camYaw)

    const wishX = rtX * joyX + fwX * (-joyY)
    const wishZ = rtZ * joyX + fwZ * (-joyY)
    const maxSpeed = 8.4 * state.params.moveSpeed

    if (joyMag > 0.01) {
      state.interactingLever = null
      state.interactHold = 0
      const targetVx = wishX * maxSpeed
      const targetVz = wishZ * maxSpeed
      const accel = state.grounded ? 16 : 9
      state.vx = damp(state.vx, targetVx, accel, dt)
      state.vz = damp(state.vz, targetVz, accel, dt)
      const wishYaw = Math.atan2(wishX, wishZ)
      state.yaw = dampAngle(state.yaw, wishYaw, 15, dt)
    } else if (state.dashTimer <= 0) {
      const decel = state.grounded ? 14 : 3
      state.vx = damp(state.vx, 0, decel, dt)
      state.vz = damp(state.vz, 0, decel, dt)
    }

    if (state.dashTimer > 0) state.dashTimer -= dt

    // Auto-jump gentle ledges when enabled
    if (state.params.autoJump && state.grounded && joyMag > 0.25) {
      const ahead = sampleFloor(
        state.px + Math.sin(state.yaw) * 0.95,
        state.pz + Math.cos(state.yaw) * 0.95,
        state.py,
        1.15,
      )
      if (ahead.y - state.py > 0.35 && ahead.y - state.py < 1.05) {
        state.jumpBuffer = 0.1
      }
    }

    // Execute coyote-time + buffered Jump
    if (state.grounded) state.coyote = 0.13
    else state.coyote = Math.max(0, state.coyote - dt)
    if (state.jumpBuffer > 0) state.jumpBuffer = Math.max(0, state.jumpBuffer - dt)

    if (state.jumpBuffer > 0 && state.coyote > 0) {
      state.vy = 10.6
      state.grounded = false
      state.coyote = 0
      state.jumpBuffer = 0
      foley?.popFromSheet(0.75)
      particles?.burst({ x: state.px, y: state.py + 0.1, z: state.pz }, 0xe9d3b0, 9, 3.2)
    }

    // Horizontal step + wall collision
    state.px += state.vx * dt
    state.pz += state.vz * dt
    resolveSolidWalls(dt)

    // Vertical gravity + multi-level surface resolution
    state.vy -= 27.0 * dt
    state.py += state.vy * dt

    const surf = sampleFloor(state.px, state.pz, Math.max(0, state.py - state.vy * dt))
    if (state.py <= surf.y + 0.02 && state.vy <= 0.1) {
      if (!state.grounded && state.vy < -5) {
        foley?.slideWood(0.45)
        particles?.burst({ x: state.px, y: surf.y + 0.05, z: state.pz }, 0xdfcaa8, 6, 2.4)
      }
      state.py = surf.y
      state.vy = 0
      state.grounded = true
      // Rotating gear bridge physically rotates player with it!
      if (surf.onGear) {
        const dx = state.px - gearCenter.x
        const dz = state.pz - gearCenter.z
        const dA = -state.gearSpeed * dt
        const cosA = Math.cos(dA)
        const sinA = Math.sin(dA)
        state.px = gearCenter.x + dx * cosA - dz * sinA
        state.pz = gearCenter.z + dx * sinA + dz * cosA
        state.yaw = wrapAngle(state.yaw - dA)
      }
    } else {
      state.grounded = false
    }

    // Release thumb near lever -> Auto-turn & interact!
    if (state.grounded && joyMag < 0.05 && Math.hypot(state.vx, state.vz) < 1.2) {
      let near = null
      let bestD = 2.35
      for (const lv of levers) {
        const d = Math.hypot(state.px - lv.x, state.pz - lv.z) + Math.abs(state.py - lv.y) * 1.5
        if (d < bestD) {
          bestD = d
          near = lv
        }
      }
      if (near) {
        state.yaw = dampAngle(state.yaw, Math.atan2(near.x - state.px, near.z - state.pz), 12, dt)
        if (state.interactingLever !== near.id) {
          state.interactingLever = near.id
          state.interactHold = 0
        } else if (state.interactHold < 0.42) {
          state.interactHold += dt
          foley?.gearTick(180, 12)
          if (state.interactHold >= 0.42) {
            triggerLever(near)
          }
        }
      } else {
        state.interactingLever = null
        state.interactHold = 0
      }
    }

    // Update Beacons & collect (3D height matters so underpass vs overpass are distinct!)
    for (const b of beacons) {
      if (b.collected) continue
      b.mesh.position.y = b.baseY + Math.sin(state.clock * 2.8 + b.phase) * 0.16
      b.mesh.userData.ring.rotation.y += dt * 1.8
      b.mesh.userData.gem.rotation.y -= dt * 2.4
      const distXZ = Math.hypot(state.px - b.x, state.pz - b.z)
      const distY = Math.abs((state.py + 0.8) - b.y)
      if (distXZ < 1.25 && distY < 1.35) {
        b.collected = true
        b.mesh.visible = false
        state.beaconsCollected++
        state.score += 100
        foley?.seatMortise(0.7, state.beaconsCollected)
        particles?.burst({ x: b.x, y: b.y, z: b.z }, 0xffd564, 16, 5.0)
      }
    }

    if (state.beaconsCollected === beacons.length) {
      state.respawnTimer += dt
      if (state.respawnTimer > 1.8) {
        state.respawnTimer = 0
        state.beaconsCollected = 0
        for (const b of beacons) {
          b.collected = false
          b.mesh.visible = true
        }
        foley?.awakenChord()
      }
    }

    // Update character transform & grounded contact shadow
    automaton.root.position.set(state.px, state.py, state.pz)
    automaton.root.rotation.y = state.yaw
    const spdXZ = Math.hypot(state.vx, state.vz)
    automaton.animate(dt, spdXZ, !state.grounded, state.interactHold > 0 && state.interactHold < 0.42)

    const shadowSurf = sampleFloor(state.px, state.pz, state.py + 0.05, 0.2)
    const heightGap = Math.max(0, state.py - shadowSurf.y)
    automaton.shadow.position.set(state.px, shadowSurf.y + 0.025, state.pz)
    const shScale = clamp(1 - heightGap * 0.12, 0.42, 1)
    automaton.shadow.scale.setScalar(shScale)
    materials.shadowBlob.opacity = 0.78 * shScale

    syncCamera(dt)
  }

  reset()

  return {
    id: 'quarter',
    hint: '드래그 이동 · 탭 점프 · 더블탭 대시 · 레버 옆 멈춤=작동',
    tunerSchema: [
      { key: 'autoOrbit', label: '카메라 자동회전', type: 'toggle' },
      { key: 'autoJump', label: '턱 자동점프', type: 'toggle' },
      { key: 'moveSpeed', label: '이동 속도', type: 'range', min: 0.7, max: 1.4, step: 0.05 },
    ],
    getParams: () => ({ ...state.params }),
    setParam(k, v) {
      if (k in state.params) state.params[k] = v
    },
    getHudState: () => ({
      collected: state.beaconsCollected,
      total: beacons.length,
      extra: `Y ${state.py.toFixed(1)}m`,
    }),
    onPointerDown,
    onPointerMove,
    onPointerUp,
    step,
    reset,
    getState: () => ({
      px: state.px,
      py: state.py,
      pz: state.pz,
      vx: state.vx,
      vy: state.vy,
      vz: state.vz,
      yaw: state.yaw,
      camYaw: state.camYaw,
      beaconsCollected: state.beaconsCollected,
      bridgeActive: levers[0].active,
      liftActive: levers[1].active,
    }),
    dispose() {
      const disposed = new Set()
      world.traverse(obj => {
        if (obj.geometry && !disposed.has(obj.geometry)) {
          disposed.add(obj.geometry)
          obj.geometry.dispose()
        }
      })
      for (const g of geometries) {
        if (!disposed.has(g)) g.dispose()
      }
      scene.remove(world)
      matPack.dispose()
    },
  }
}
