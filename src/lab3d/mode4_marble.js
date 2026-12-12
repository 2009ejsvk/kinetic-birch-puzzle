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
} from './common.js'

const BALL_R = 0.62

function buildArcRampMesh(rInner, rOuter, segs, startAng, endAng, yStart, yEnd, flipSign, mat) {
  // Builds a crisp curved 3D wooden ramp ribbon with thickness 0.45
  const positions = []
  const normals = []
  const uvs = []
  const indices = []
  const thick = 0.45

  for (let i = 0; i <= segs; i++) {
    const s = i / segs
    const a = startAng + (endAng - startAng) * s
    const y = yStart + (yEnd - yStart) * s
    const cx = Math.cos(a) * flipSign
    const cz = Math.sin(a) * flipSign

    const verts = [
      [cx * rInner, y, cz * rInner],
      [cx * rOuter, y, cz * rOuter],
      [cx * rOuter, y - thick, cz * rOuter],
      [cx * rInner, y - thick, cz * rInner],
    ]
    for (let k = 0; k < 4; k++) {
      positions.push(verts[k][0], verts[k][1], verts[k][2])
      normals.push(0, k < 2 ? 1 : -1, 0)
      uvs.push(k === 1 || k === 2 ? 1 : 0, s * 6)
    }
    if (i < segs) {
      const b = i * 4
      const n = b + 4
      // Top face
      indices.push(b + 0, n + 0, b + 1, b + 1, n + 0, n + 1)
      // Outer wall
      indices.push(b + 1, n + 1, b + 2, b + 2, n + 1, n + 2)
      // Inner wall
      indices.push(b + 3, b + 0, n + 0, b + 3, n + 0, n + 3)
      // Bottom
      indices.push(b + 2, n + 2, b + 3, b + 3, n + 2, n + 3)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  const mesh = new THREE.Mesh(geo, mat)
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

function buildJumpWedge(width, height, length, mat) {
  const shape = new THREE.Shape()
  shape.moveTo(0, 0)
  shape.lineTo(length, 0)
  shape.lineTo(length, height)
  shape.closePath()
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false })
  geo.rotateY(Math.PI / 2)
  geo.translate(-width / 2, 0, length / 2)
  const m = new THREE.Mesh(geo, mat)
  m.castShadow = true
  m.receiveShadow = true
  return m
}

function buildMarbleMesh(materials) {
  const group = new THREE.Group()
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 24, 18), materials.birchWarm)
  sphere.castShadow = true
  group.add(sphere)

  // Two orthogonal walnut/brass bands so 3D rolling spin is crystal clear!
  const bandA = new THREE.Mesh(new THREE.TorusGeometry(BALL_R * 0.99, 0.055, 8, 28), materials.walnut)
  const bandB = new THREE.Mesh(new THREE.TorusGeometry(BALL_R * 0.99, 0.055, 8, 28), materials.brass)
  bandB.rotation.y = Math.PI / 2
  group.add(bandA, bandB)

  return group
}

export function createMarbleMode({ scene, camera, foley, particles, stick }) {
  const matPack = createMaterials(56)
  const { materials } = matPack
  setupLighting(scene, {
    sky: 0xf5ebd9,
    fogNear: 48,
    fogFar: 135,
    sunPos: [26, 44, 22],
    shadowSize: 34,
    sunIntensity: 1.65,
  })

  camera.fov = 50
  camera.updateProjectionMatrix()

  const world = new THREE.Group()
  scene.add(world)

  // Main Ground Plaza (56 x 56, top y = 0)
  const floor = new THREE.Mesh(new THREE.BoxGeometry(56, 1.0, 56), materials.gridFloor)
  floor.position.set(0, -0.5, 0)
  floor.receiveShadow = true
  world.add(floor)

  // Boundary walnut catch walls
  const addWall = (x, y, z, w, h, d, mat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
    m.position.set(x, y, z)
    m.castShadow = true
    m.receiveShadow = true
    world.add(m)
    return m
  }
  addWall(0, 0.5, -28.3, 57.2, 1.0, 0.6, materials.walnut)
  addWall(0, 0.5, 28.3, 57.2, 1.0, 0.6, materials.walnut)
  addWall(-28.3, 0.5, 0, 0.6, 1.0, 56.0, materials.walnut)
  addWall(28.3, 0.5, 0, 0.6, 1.0, 56.0, materials.walnut)

  // Upper Start Deck: center (-15, 6.0, 0), radius 5.5
  const deckCyl = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.7, 6.0, 28), materials.birch)
  deckCyl.position.set(-15, 3.0, 0)
  deckCyl.castShadow = true
  deckCyl.receiveShadow = true
  world.add(deckCyl)
  const deckRim = new THREE.Mesh(new THREE.TorusGeometry(5.52, 0.14, 8, 32), materials.walnut)
  deckRim.rotation.x = Math.PI / 2
  deckRim.position.set(-15, 5.92, 0)
  world.add(deckRim)

  // Track A: North Curved Downhill Chute (ang: 0 -> PI, z <= 0, r in [11.6, 18.4], y: 6.0 -> 0.0)
  world.add(buildArcRampMesh(11.6, 18.4, 32, 0, Math.PI, 6.0, 0.0, -1, materials.birchWarm))
  // Support pillars beneath Track A
  for (const s of [0.22, 0.48, 0.72]) {
    const a = s * Math.PI
    const py = 6.0 * (1 - s) - 0.35
    if (py > 0.4) {
      addWall(-Math.cos(a) * 15, py / 2, -Math.sin(a) * 15, 1.1, py, 1.1, materials.walnut)
    }
  }

  // Track B: South Return Climb Chute (ang: 0.05 -> PI, z >= 0, r in [15.2, 22.0], y: 0.0 -> 6.0)
  world.add(buildArcRampMesh(15.2, 22.0, 32, 0.04, Math.PI, 0.0, 6.0, 1, materials.birch))
  for (const s of [0.28, 0.55, 0.80]) {
    const a = 0.04 + s * (Math.PI - 0.04)
    const py = 6.0 * s - 0.35
    if (py > 0.4) {
      addWall(Math.cos(a) * 18.6, py / 2, Math.sin(a) * 18.6, 1.1, py, 1.1, materials.walnut)
    }
  }

  // Visual Brass Boost Pads along Track A & Track B
  const boostZones = [
    { x: 0, y: 3.04, z: -15.0, ry: Math.PI / 2, dirX: 1, dirZ: 0, power: 19 }, // Downhill midpoint (+X)
    { x: 14.5, y: 1.54, z: 11.4, ry: -0.78, dirX: -0.62, dirZ: 0.78, power: 22 }, // South ramp climb start
    { x: -12.0, y: 4.54, z: 14.2, ry: -2.4, dirX: -0.76, dirZ: -0.65, power: 21 }, // South ramp top crest
  ]
  for (const bz of boostZones) {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.08, 4.2), materials.boostPad)
    pad.position.set(bz.x, bz.y, bz.z)
    pad.rotation.y = bz.ry
    world.add(pad)
  }

  // 2 Central Plaza Jump Ramps
  // Ramp 1: (x in [4, 10.5], z in [6.5, 11.1]), slopes UP toward -X (6.5..10.5 -> 0..2.4)
  const jRamp1 = buildJumpWedge(4.6, 2.4, 6.5, materials.terracotta)
  jRamp1.rotation.y = Math.PI / 2
  jRamp1.position.set(7.25, 0, 8.8)
  world.add(jRamp1)

  // Ramp 2: (x in [-4.3, 0.3], z in [-5, 1.5]), slopes UP toward -Z
  const jRamp2 = buildJumpWedge(4.6, 2.5, 6.5, materials.terracotta)
  jRamp2.position.set(-2.0, 0, -1.75)
  world.add(jRamp2)

  // 3 Spinning Wooden Bumper Gears
  const bumpers = [
    { x: 3.5, z: 0.5, r: 1.85, mesh: null },
    { x: -7.5, z: 5.5, r: 1.85, mesh: null },
    { x: 8.5, z: -2.5, r: 1.75, mesh: null },
  ]
  for (const bp of bumpers) {
    const g = createGearMesh(12, bp.r, 0.85, materials.brass, 0.25)
    g.position.set(bp.x, 0.45, bp.z)
    world.add(g)
    bp.mesh = g
  }

  // 12 Collectible Golden Beacons across upper deck, curves, jump arcs & climb
  const beaconSpecs = [
    [-11.5, 6.9, -2.5], // Upper deck exit
    [-9.5, 5.9, -11.5], // Downhill entry
    [0.0, 3.9, -15.0], // Downhill boost pad
    [11.0, 2.2, -10.5], // Downhill fast corner
    [14.8, 0.9, 0.0], // East plaza entry
    [1.8, 3.3, 8.8], // Air off Jump Ramp 1!
    [-2.0, 3.4, -7.0], // Air off Jump Ramp 2!
    [-5.0, 0.9, 1.5], // Central gear slalom
    [14.5, 2.4, 11.4], // Return Ramp Boost #1
    [0.0, 3.9, 18.6], // Return Ramp South crest
    [-12.0, 5.4, 14.2], // Return Ramp Boost #2
    [-15.0, 6.9, 0.0], // Upper Deck Crown!
  ]
  const beacons = beaconSpecs.map(([x, y, z], i) => {
    const mesh = createBeaconMesh(materials)
    mesh.position.set(x, y, z)
    world.add(mesh)
    return { x, y, z, baseY: y, phase: i * 0.5, collected: false, mesh }
  })

  // Wooden Marble + Contact Shadow + 3D Slingshot Aim Indicator Arrow
  const marble = buildMarbleMesh(materials)
  world.add(marble)

  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 1.75), materials.shadowBlob)
  shadow.rotation.x = -Math.PI / 2
  world.add(shadow)

  const aimArrow = new THREE.Group()
  const aimStem = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 1.6), materials.accentGlow)
  aimStem.position.z = 0.85
  const aimHead = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.65, 4), materials.accentGlow)
  aimHead.rotation.x = Math.PI / 2
  aimHead.position.z = 1.75
  aimArrow.add(aimStem, aimHead)
  aimArrow.visible = false
  world.add(aimArrow)

  const state = {
    px: -15.0,
    py: 6.0 + BALL_R,
    pz: 0.0,
    vx: 2.2,
    vy: 0,
    vz: -2.8,
    grounded: true,
    coyote: 0,
    beaconsCollected: 0,
    respawnTimer: 0,
    camYaw: -2.35, // looking from SW toward NE along downhill start
    camX: -22,
    camY: 13.5,
    camZ: 6,
    stickActive: false,
    stickOx: 0,
    stickOy: 0,
    stickCx: 0,
    stickCy: 0,
    downAt: 0,
    clock: 0,
    params: {
      controlStyle: 'stick', // 'stick' | 'sling'
      camFollow: 0.85,
      speedScale: 1.0,
    },
  }

  // Exact analytical surface evaluator rejecting any deck higher than ball bottom + slack
  function sampleSurface(x, z, ballBottomY) {
    const slack = 0.72
    let bestY = 0
    let nx = 0
    let ny = 1
    let nz = 0
    let onTrackWall = false

    const tryCandidate = (cy, cnx, cny, cnz) => {
      if (cy <= ballBottomY + slack && cy > bestY) {
        bestY = cy
        nx = cnx
        ny = cny
        nz = cnz
        return true
      }
      return false
    }

    // 1. Upper Start Deck (-15, 0), r = 5.5, y = 6.0
    if (Math.hypot(x + 15, z) <= 5.5) {
      tryCandidate(6.0, 0, 1, 0)
    }

    // 2. North Downhill Curved Chute (z <= 0.35, r in [11.6, 18.4])
    const r = Math.hypot(x, z)
    if (z <= 0.45 && r >= 11.4 && r <= 18.6) {
      const ang = clamp(Math.atan2(-z, -x), 0, Math.PI)
      const s = ang / Math.PI
      const cy = 6.0 * (1 - s)
      const slope = -6.0 / (Math.PI * Math.max(12, r))
      const tx = Math.sin(ang)
      const tz = -Math.cos(ang)
      const invL = 1 / Math.hypot(-slope * tx, 1, -slope * tz)
      if (tryCandidate(cy, -slope * tx * invL, invL, -slope * tz * invL)) {
        onTrackWall = r < 12.15 || r > 17.85
      }
    }

    // 3. South Return Climb Chute (z >= -0.35, r in [15.0, 22.2])
    if (z >= -0.45 && r >= 15.0 && r <= 22.2) {
      const ang2 = clamp(Math.atan2(z, x), 0, Math.PI)
      const s = ang2 / Math.PI
      const cy = 6.0 * s
      const slope = 6.0 / (Math.PI * Math.max(15, r))
      const tx = -Math.sin(ang2)
      const tz = Math.cos(ang2)
      const invL = 1 / Math.hypot(-slope * tx, 1, -slope * tz)
      if (tryCandidate(cy, -slope * tx * invL, invL, -slope * tz * invL)) {
        onTrackWall = r < 15.65 || r > 21.45
      }
    }

    // 4. Jump Ramp 1: x in [4.0, 10.5], z in [6.5, 11.1], climbs from x=10.5(0) -> x=4.0(2.4)
    if (x >= 4.0 && x <= 10.5 && z >= 6.5 && z <= 11.1) {
      const t = clamp((10.5 - x) / 6.5, 0, 1)
      const slope = 2.4 / 6.5
      const invL = 1 / Math.hypot(slope, 1)
      tryCandidate(t * 2.4, slope * invL, invL, 0)
    }

    // 5. Jump Ramp 2: x in [-4.3, 0.3], z in [-5.0, 1.5], climbs from z=1.5(0) -> z=-5.0(2.5)
    if (x >= -4.3 && x <= 0.3 && z >= -5.0 && z <= 1.5) {
      const t = clamp((1.5 - z) / 6.5, 0, 1)
      const slope = 2.5 / 6.5
      const invL = 1 / Math.hypot(slope, 1)
      tryCandidate(t * 2.5, 0, invL, slope * invL)
    }

    return { y: bestY, nx, ny, nz, onTrackWall, r }
  }

  function syncCamera(dt) {
    const speedXZ = Math.hypot(state.vx, state.vz)
    if (state.params.controlStyle === 'stick' && speedXZ > 2.2) {
      // Auto-align chase camera smoothly behind rolling momentum!
      const velHeading = Math.atan2(state.vx, state.vz)
      const desiredCamYaw = wrapAngle(velHeading + Math.PI)
      state.camYaw = dampAngle(state.camYaw, desiredCamYaw, 1.9 * state.params.camFollow, dt)
    } else if (state.params.controlStyle === 'sling' && state.stickActive) {
      const dx = state.stickOx - state.stickCx
      const dy = state.stickOy - state.stickCy
      if (Math.hypot(dx, dy) > 12) {
        const fwX = -Math.sin(state.camYaw)
        const fwZ = -Math.cos(state.camYaw)
        const rtX = Math.cos(state.camYaw)
        const rtZ = -Math.sin(state.camYaw)
        const aimX = rtX * dx + fwX * (-dy)
        const aimZ = rtZ * dx + fwZ * (-dy)
        const aimHeading = Math.atan2(aimX, aimZ)
        state.camYaw = dampAngle(state.camYaw, wrapAngle(aimHeading + Math.PI), 0.7 * state.params.camFollow, dt)
      }
    }

    const dist = (12.8 + clamp(speedXZ * 0.16, 0, 3.6)) * (camera.aspect < 0.75 ? 1.18 : 1.0)
    const wantFov = camera.aspect < 0.75 ? 56 : 50
    if (Math.abs(camera.fov - wantFov) > 0.1) {
      camera.fov = wantFov
      camera.updateProjectionMatrix()
    }
    const elev = 0.56
    const goalX = state.px + Math.sin(state.camYaw) * Math.cos(elev) * dist
    const goalY = state.py + Math.sin(elev) * dist + 1.4
    const goalZ = state.pz + Math.cos(state.camYaw) * Math.cos(elev) * dist

    state.camX = damp(state.camX, goalX, 8.5, dt)
    state.camY = damp(state.camY, goalY, 6.5, dt)
    state.camZ = damp(state.camZ, goalZ, 8.5, dt)

    camera.position.set(state.camX, state.camY, state.camZ)
    camera.lookAt(state.px + state.vx * 0.14, state.py + 0.4, state.pz + state.vz * 0.14)
  }

  function reset() {
    state.px = -15.0
    state.py = 6.0 + BALL_R
    state.pz = 0.0
    state.vx = 0
    state.vy = 0
    state.vz = -1.5
    state.grounded = true
    state.coyote = 0.15
    state.beaconsCollected = 0
    state.respawnTimer = 0
    state.camYaw = wrapAngle(Math.atan2(0, 1))
    state.camX = -15
    state.camY = 14
    state.camZ = 10
    state.stickActive = false
    stick.hide()
    aimArrow.visible = false
    marble.quaternion.identity()
    for (const b of beacons) {
      b.collected = false
      b.mesh.visible = true
    }
    syncCamera(1)
  }

  function onPointerDown(x, y) {
    state.stickActive = true
    state.stickOx = state.stickCx = x
    state.stickOy = state.stickCy = y
    state.downAt = performance.now()
    if (state.params.controlStyle === 'sling') {
      stick.showSling(x, y, x, y, 88)
    } else {
      stick.showStick(x, y, x, y, 66)
    }
  }

  function onPointerMove(x, y) {
    if (!state.stickActive) return
    state.stickCx = x
    state.stickCy = y
    if (state.params.controlStyle === 'sling') {
      stick.showSling(state.stickOx, state.stickOy, x, y, 88)
    } else {
      stick.showStick(state.stickOx, state.stickOy, x, y, 66)
    }
  }

  function onPointerUp(x, y) {
    if (!state.stickActive) return
    const elapsed = performance.now() - state.downAt
    const dx = x - state.stickOx
    const dy = y - state.stickOy
    const drag = Math.hypot(dx, dy)
    state.stickActive = false
    stick.hide()
    aimArrow.visible = false

    if (elapsed < 220 && drag < 12) {
      // Tap -> Coyote Hop!
      if (state.grounded || state.coyote > 0) {
        state.vy = 9.4
        state.grounded = false
        state.coyote = 0
        foley?.popFromSheet(0.85)
        particles?.burst({ x: state.px, y: state.py - BALL_R, z: state.pz }, 0xe9d3b0, 10, 3.6)
      }
      return
    }

    if (state.params.controlStyle === 'sling' && drag >= 14) {
      const power = clamp(drag / 88, 0.15, 1.0) * 23.0 * state.params.speedScale
      const fwX = -Math.sin(state.camYaw)
      const fwZ = -Math.cos(state.camYaw)
      const rtX = Math.cos(state.camYaw)
      const rtZ = -Math.sin(state.camYaw)
      // Pull opposite vector launches toward aim direction
      const pullX = -dx / drag
      const pullY = -dy / drag
      const dirX = rtX * pullX + fwX * (-pullY)
      const dirZ = rtZ * pullX + fwZ * (-pullY)
      state.vx = state.vx * 0.3 + dirX * power
      state.vz = state.vz * 0.3 + dirZ * power
      foley?.seatMortise(0.8, 3)
      particles?.burst({ x: state.px, y: state.py, z: state.pz }, 0xffd564, 16, 6.0)
    }
  }

  const rollAxis = new THREE.Vector3()
  const upVec = new THREE.Vector3(0, 1, 0)
  const velVec = new THREE.Vector3()
  const tmpQuat = new THREE.Quaternion()

  function step(dt) {
    state.clock += dt

    for (const bp of bumpers) bp.mesh.rotation.y += dt * 1.4

    const fwX = -Math.sin(state.camYaw)
    const fwZ = -Math.cos(state.camYaw)
    const rtX = Math.cos(state.camYaw)
    const rtZ = -Math.sin(state.camYaw)

    // Stick drive force & Slingshot 3D aim preview
    if (state.stickActive) {
      const dx = state.stickCx - state.stickOx
      const dy = state.stickCy - state.stickOy
      const drag = Math.hypot(dx, dy)
      if (state.params.controlStyle === 'stick' && drag > 4) {
        const mag = clamp((drag - 4) / 62, 0, 1)
        const jx = (dx / drag) * mag
        const jy = (dy / drag) * mag
        const wishX = rtX * jx + fwX * (-jy)
        const wishZ = rtZ * jx + fwZ * (-jy)
        const thrust = (state.grounded ? 26 : 13) * state.params.speedScale
        state.vx += wishX * thrust * dt
        state.vz += wishZ * thrust * dt
        aimArrow.visible = false
      } else if (state.params.controlStyle === 'sling' && drag > 12) {
        const power = clamp(drag / 88, 0.15, 1.0)
        const px = -dx / drag
        const py = -dy / drag
        const aimX = rtX * px + fwX * (-py)
        const aimZ = rtZ * px + fwZ * (-py)
        aimArrow.position.set(state.px, state.py - BALL_R * 0.4, state.pz)
        aimArrow.rotation.y = Math.atan2(aimX, aimZ)
        aimArrow.scale.set(1, 1, 0.6 + power * 1.35)
        aimArrow.visible = true
      } else {
        aimArrow.visible = false
      }
    } else {
      aimArrow.visible = false
    }

    // Surface physics + gravity along slope
    const curSurf = sampleSurface(state.px, state.pz, state.py - BALL_R)
    const g = 24.0
    if (state.grounded) {
      // Component of gravity parallel to tilted chute surface!
      state.vx += g * curSurf.ny * curSurf.nx * dt * 1.35
      state.vz += g * curSurf.ny * curSurf.nz * dt * 1.35
      // Gentle rolling resistance
      state.vx = damp(state.vx, 0, 0.55, dt)
      state.vz = damp(state.vz, 0, 0.55, dt)
    } else {
      state.vy -= g * dt
      state.vx = damp(state.vx, 0, 0.15, dt)
      state.vz = damp(state.vz, 0, 0.15, dt)
    }

    // Clamp top speed safely
    const spdXZ = Math.hypot(state.vx, state.vz)
    if (spdXZ > 28) {
      state.vx *= 28 / spdXZ
      state.vz *= 28 / spdXZ
    }

    // Advance marble position
    state.px += state.vx * dt
    state.py += state.vy * dt
    state.pz += state.vz * dt

    // Resolve ground / elevated chute landing
    const nextSurf = sampleSurface(state.px, state.pz, state.py - BALL_R)
    if (state.py - BALL_R <= nextSurf.y + 0.04 && state.vy <= 0.6) {
      if (!state.grounded && state.vy < -5.5) {
        foley?.slideWood(0.55)
        particles?.burst({ x: state.px, y: nextSurf.y + 0.05, z: state.pz }, 0xe4cda9, 8, 3.4)
      }
      state.py = nextSurf.y + BALL_R
      state.vy = 0
      state.grounded = true
      state.coyote = 0.14

      // Keep marble banked smoothly inside elevated chute curbs
      if (nextSurf.onTrackWall) {
        const rad = Math.hypot(state.px, state.pz)
        const nxR = state.px / Math.max(0.01, rad)
        const nzR = state.pz / Math.max(0.01, rad)
        const inward = (state.pz <= 0.45 && rad > 15) || (state.pz >= -0.45 && rad > 18.6) ? -1 : 1
        const vr = state.vx * nxR + state.vz * nzR
        if ((inward < 0 && vr > 0) || (inward > 0 && vr < 0)) {
          state.vx -= nxR * vr * 1.35
          state.vz -= nzR * vr * 1.35
        }
        state.px += nxR * inward * 0.12
        state.pz += nzR * inward * 0.12
      }
    } else {
      state.grounded = false
      state.coyote = Math.max(0, state.coyote - dt)
    }

    // Outer courtyard wall bounce
    if (state.px < -27.2) {
      state.px = -27.2
      state.vx = Math.abs(state.vx) * 0.72
      foley?.popFromSheet(0.5)
    } else if (state.px > 27.2) {
      state.px = 27.2
      state.vx = -Math.abs(state.vx) * 0.72
      foley?.popFromSheet(0.5)
    }
    if (state.pz < -27.2) {
      state.pz = -27.2
      state.vz = Math.abs(state.vz) * 0.72
      foley?.popFromSheet(0.5)
    } else if (state.pz > 27.2) {
      state.pz = 27.2
      state.vz = -Math.abs(state.vz) * 0.72
      foley?.popFromSheet(0.5)
    }

    // Check Brass Boost Pads
    for (const bz of boostZones) {
      if (Math.hypot(state.px - bz.x, state.pz - bz.z) < 2.6 && Math.abs(state.py - bz.y) < 1.6) {
        state.vx = damp(state.vx, bz.dirX * bz.power * state.params.speedScale, 10, dt)
        state.vz = damp(state.vz, bz.dirZ * bz.power * state.params.speedScale, 10, dt)
        foley?.gearTick(260, 14)
        particles?.burst({ x: state.px, y: state.py, z: state.pz }, 0xffd564, 3, 4.5, 4)
      }
    }

    // Check Spinning Bumper Gears (y near 0)
    if (state.py < 1.6) {
      for (const bp of bumpers) {
        const dx = state.px - bp.x
        const dz = state.pz - bp.z
        const d = Math.hypot(dx, dz)
        const minD = bp.r + BALL_R
        if (d < minD && d > 1e-4) {
          const nxB = dx / d
          const nzB = dz / d
          state.px = bp.x + nxB * (minD + 0.05)
          state.pz = bp.z + nzB * (minD + 0.05)
          state.vx = nxB * 14.5 + (Math.random() - 0.5) * 1.2
          state.vz = nzB * 14.5 + (Math.random() - 0.5) * 1.2
          foley?.seatMortise(0.55, 5)
          particles?.burst({ x: state.px, y: 0.7, z: state.pz }, 0xffcf56, 14, 6.2)
        }
      }
    }

    // Collect Golden Beacons
    for (const b of beacons) {
      if (b.collected) continue
      b.mesh.position.y = b.baseY + Math.sin(state.clock * 2.8 + b.phase) * 0.16
      b.mesh.userData.ring.rotation.y += dt * 1.9
      b.mesh.userData.gem.rotation.y -= dt * 2.4
      if (Math.hypot(state.px - b.x, state.py - b.y, state.pz - b.z) < 1.55) {
        b.collected = true
        b.mesh.visible = false
        state.beaconsCollected++
        foley?.seatMortise(0.7, state.beaconsCollected)
        particles?.burst({ x: b.x, y: b.y, z: b.z }, 0xffd564, 16, 5.2)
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

    // Update true rolling spin quaternion from linear velocity
    marble.position.set(state.px, state.py, state.pz)
    const rollSpeed = Math.hypot(state.vx, state.vz)
    if (rollSpeed > 0.05) {
      velVec.set(state.vx, 0, state.vz).normalize()
      rollAxis.crossVectors(upVec, velVec).normalize()
      const angStep = (rollSpeed * dt) / BALL_R
      tmpQuat.setFromAxisAngle(rollAxis, angStep)
      marble.quaternion.premultiply(tmpQuat)
    }

    // Ground contact shadow right under marble on active surface
    shadow.position.set(state.px, nextSurf.y + 0.03, state.pz)
    const airGap = Math.max(0, state.py - BALL_R - nextSurf.y)
    const sScale = clamp(1 - airGap * 0.14, 0.35, 1.05)
    shadow.scale.setScalar(sScale)
    materials.shadowBlob.opacity = 0.78 * sScale

    syncCamera(dt)
  }

  reset()

  return {
    id: 'marble',
    get hint() {
      return state.params.controlStyle === 'sling'
        ? '당겨서 놓아 발사 · 짧은 탭 점프 · 부스트패드'
        : '드래그로 굴리기 (속도=자동추적) · 탭 점프 · 부스트패드'
    },
    tunerSchema: [
      {
        key: 'controlStyle',
        label: '조작 방식',
        type: 'choice',
        options: [
          { value: 'stick', label: '관성 스틱' },
          { value: 'sling', label: '슬링샷' },
        ],
      },
      { key: 'camFollow', label: '카메라 추적 강도', type: 'range', min: 0.3, max: 1.5, step: 0.1 },
      { key: 'speedScale', label: '가속 배율', type: 'range', min: 0.7, max: 1.4, step: 0.05 },
    ],
    getParams: () => ({ ...state.params }),
    setParam(k, v) {
      if (k in state.params) {
        state.params[k] = v
      }
    },
    getHudState: () => ({
      collected: state.beaconsCollected,
      total: beacons.length,
      extra: `${Math.hypot(state.vx, state.vz).toFixed(1)}m/s · Y ${state.py.toFixed(1)}m`,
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
      camYaw: state.camYaw,
      controlStyle: state.params.controlStyle,
      beaconsCollected: state.beaconsCollected,
    }),
    dispose() {
      const disposed = new Set()
      world.traverse(obj => {
        if (obj.geometry && !disposed.has(obj.geometry)) {
          disposed.add(obj.geometry)
          obj.geometry.dispose()
        }
      })
      scene.remove(world)
      matPack.dispose()
    },
  }
}
