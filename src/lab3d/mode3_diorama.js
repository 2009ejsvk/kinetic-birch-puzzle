import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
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

export function createDioramaMode({ scene, camera, foley, particles, stick }) {
  const matPack = createMaterials(16)
  const { materials } = matPack
  setupLighting(scene, {
    sky: 0xefe3ce,
    fogNear: 30,
    fogFar: 90,
    sunPos: [16, 28, 18],
    shadowSize: 16,
    sunIntensity: 1.7,
  })

  camera.fov = 40
  camera.updateProjectionMatrix()

  const world = new THREE.Group()
  const walkableGroup = new THREE.Group()
  world.add(walkableGroup)
  scene.add(world)

  const pendingStatic = []
  const addStatic = (x, y, z, w, h, d, mat, walkable = false) => {
    const g = new THREE.BoxGeometry(w, h, d)
    g.translate(x, y, z)
    pendingStatic.push({ g, mat, walkable })
  }

  function flushStaticBatches() {
    const groups = new Map()
    for (const item of pendingStatic) {
      let bucket = groups.get(item.mat)
      if (!bucket) {
        bucket = { walk: [], deco: [] }
        groups.set(item.mat, bucket)
      }
      ;(item.walk ? bucket.walk : bucket.deco).push(item.g)
    }
    for (const [mat, bucket] of groups) {
      if (bucket.walk.length) {
        const merged = mergeGeometries(bucket.walk, false)
        const m = new THREE.Mesh(merged, mat)
        m.castShadow = true
        m.receiveShadow = true
        walkableGroup.add(m)
        for (const g of bucket.walk) g.dispose()
      }
      if (bucket.deco.length) {
        const merged = mergeGeometries(bucket.deco, false)
        const m = new THREE.Mesh(merged, mat)
        m.castShadow = true
        m.receiveShadow = true
        world.add(m)
        for (const g of bucket.deco) g.dispose()
      }
    }
  }

  // Floor 0 Plinth (top at y = 0)
  addStatic(0, -0.4, 0, 12.0, 0.8, 12.0, materials.gridFloor, true)
  addStatic(0, -1.05, 0, 11.2, 0.5, 11.2, materials.walnut, false)

  // Floating base underside decorative wooden gear
  const baseGear = createGearMesh(14, 4.2, 0.45, materials.walnut, 0.3)
  baseGear.position.set(0, -1.5, 0)
  world.add(baseGear)

  // Floor 0 subtle front/back archway ornament (pillars leaving wide N-S & E-W sightlines)
  for (const sx of [-1.7, 1.7]) {
    for (const sz of [-1.7, 1.7]) {
      addStatic(sx, 1.5, sz, 0.42, 3.0, 0.42, materials.walnut, false)
    }
  }
  // Open archway beams around core
  addStatic(0, 2.35, 1.7, 3.2, 0.35, 0.36, materials.birchWarm, false)
  addStatic(0, 2.35, -1.7, 3.2, 0.35, 0.36, materials.birchWarm, false)

  // Staircase A (East flank: (4.2, 0, 2.2) -> (4.2, 3.0, -2.4), 6 stepped treads)
  for (let i = 0; i < 6; i++) {
    const t = (i + 1) / 6
    const ty = t * 3.0
    const tz = 2.2 - t * 4.6
    addStatic(4.2, ty / 2, tz, 1.7, ty, 0.84, i % 2 ? materials.birchWarm : materials.birch, true)
  }

  // Floor 1 Decks (top at y = 3.0)
  // East Balcony + South L-Wing wrapping from z = -4.6 to +4.8
  addStatic(4.0, 2.85, -3.3, 2.9, 0.3, 2.6, materials.birchWarm, true) // East stair landing
  addStatic(3.9, 2.85, 0.6, 2.5, 0.3, 5.4, materials.birch, true) // East deck & SE arm
  addStatic(1.9, 2.85, 3.6, 5.6, 0.3, 2.2, materials.birchWarm, true) // South-East wrap to South Dock

  // West Balcony Island (reachable when bridgeState = 0)
  addStatic(-3.9, 2.85, 0, 2.6, 0.3, 3.2, materials.birchWarm, true)
  addStatic(-4.8, 1.35, 1.2, 0.42, 2.7, 0.42, materials.walnut, false)
  addStatic(-4.8, 1.35, -1.2, 0.42, 2.7, 0.42, materials.walnut, false)

  // North Balcony Deck + Stair B Base (reachable when bridgeState = 1)
  addStatic(-0.7, 2.85, -3.7, 4.4, 0.3, 2.4, materials.birchWarm, true)
  addStatic(1.1, 1.35, -4.5, 0.42, 2.7, 0.42, materials.walnut, false)

  // Support posts under East/South corner
  addStatic(4.9, 1.35, 4.3, 0.42, 2.7, 0.42, materials.walnut, false)
  addStatic(-0.5, 1.35, 4.3, 0.42, 2.7, 0.42, materials.walnut, false)

  // Rotatable Central Gear Bridge at (0, 2.85, 0)
  const bridgePivot = new THREE.Group()
  bridgePivot.position.set(0, 2.85, 0)
  const bridgePlank = new THREE.Mesh(new THREE.BoxGeometry(5.3, 0.32, 1.65), materials.brass)
  bridgePlank.castShadow = true
  bridgePlank.receiveShadow = true
  const bridgeGear = createGearMesh(12, 1.65, 0.24, materials.walnut, 0.2)
  bridgeGear.position.y = -0.18
  bridgePivot.add(bridgePlank, bridgeGear)
  walkableGroup.add(bridgePivot)

  // Brass Floor Switch at SE Balcony (3.8, 3.0, 3.6)
  const switchPad = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.78, 0.16, 20), materials.brass)
  switchPad.position.set(3.8, 3.08, 3.6)
  switchPad.castShadow = true
  walkableGroup.add(switchPad)
  const switchRing = new THREE.Mesh(new THREE.RingGeometry(0.76, 0.92, 24), materials.ghostRing)
  switchRing.rotation.x = -Math.PI / 2
  switchRing.position.set(3.8, 3.03, 3.6)
  world.add(switchRing)

  // Staircase B (North Balcony (-2.5, 3.0, -3.5) -> Rooftop (-2.5, 6.0, 0.2))
  for (let i = 0; i < 6; i++) {
    const t = (i + 1) / 6
    const ty = 3.0 + t * 3.0
    const tz = -3.4 + t * 3.6
    addStatic(-2.5, ty / 2 + 1.45, tz, 1.5, 0.35 + (t * 0.1), 0.72, i % 2 ? materials.terracotta : materials.birchWarm, true)
  }

  // Floor 2 Rooftop Observatory (top at y = 6.0)
  addStatic(0, 5.85, 0, 5.6, 0.3, 5.2, materials.birchWarm, true)
  // Roof parapet posts + spinning observatory crown gear overhead
  for (const [rx, rz] of [[-2.4, -2.2], [2.4, -2.2], [-2.4, 2.2], [2.4, 2.2]]) {
    addStatic(rx, 7.1, rz, 0.34, 2.4, 0.34, materials.walnut, false)
  }
  const crownGear = createGearMesh(16, 2.7, 0.28, materials.brass, 0.35)
  crownGear.position.set(0, 8.35, 0)
  world.add(crownGear)

  flushStaticBatches()

  // Explicit 3D Nav Graph covering all 3 vertical stories
  // bridgeReq: undefined (always), 0 (East-West bridge), 1 (North-South bridge)
  const nodes = [
    { id: 0, x: 0, y: 0, z: 4.3 }, // Front Spawn
    { id: 1, x: -3.8, y: 0, z: 4.1 }, // Front-Left
    { id: 2, x: 3.8, y: 0, z: 4.1 }, // Front-Right
    { id: 3, x: 0, y: 0, z: 1.6 }, // Arch South
    { id: 4, x: 0, y: 0, z: -1.6 }, // Arch North
    { id: 5, x: 0, y: 0, z: -4.2 }, // Back Courtyard
    { id: 6, x: -3.8, y: 0, z: -4.1 }, // Back-Left
    { id: 7, x: 3.8, y: 0, z: -4.1 }, // Back-Right
    { id: 8, x: 4.2, y: 0, z: 2.2 }, // Stair A Base
    { id: 9, x: -4.2, y: 0, z: 0 }, // West Ground
    { id: 10, x: 4.2, y: 1.5, z: -0.1 }, // Mid Stair A
    { id: 11, x: 4.0, y: 3.0, z: -2.8 }, // Floor 1 East Landing
    { id: 12, x: 3.1, y: 3.0, z: 0 }, // Floor 1 East Bridge Dock
    { id: 13, x: 3.8, y: 3.0, z: 3.6, isSwitch: true }, // Brass Switch SE
    { id: 14, x: 0, y: 3.0, z: 3.2 }, // Floor 1 South Bridge Dock
    { id: 15, x: 0, y: 3.0, z: 0 }, // Rotatable Bridge Center
    { id: 16, x: -3.5, y: 3.0, z: 0 }, // Floor 1 West Island
    { id: 17, x: 0, y: 3.0, z: -3.3 }, // Floor 1 North Bridge Dock
    { id: 18, x: -2.4, y: 3.0, z: -3.5 }, // Stair B Base
    { id: 19, x: -2.5, y: 4.5, z: -1.6 }, // Mid Stair B
    { id: 20, x: -2.0, y: 6.0, z: 0.3 }, // Rooftop Arrival
    { id: 21, x: 0, y: 6.0, z: 0 }, // Floor 2 Crown
  ]

  const edges = [
    [0, 1], [0, 2], [0, 3], [1, 9], [2, 8], [3, 4], [4, 5],
    [5, 6], [5, 7], [6, 9], [7, 8], [1, 3], [2, 3], [6, 4], [7, 4],
    [8, 10], [10, 11],
    [11, 12], [12, 13], [13, 14],
    [12, 15, 0], [15, 16, 0], // Bridge State 0: East <-> Center <-> West
    [14, 15, 1], [15, 17, 1], // Bridge State 1: South <-> Center <-> North
    [17, 18], [18, 19], [19, 20], [20, 21],
  ]

  // 8 Beacons positioned to showcase all 3 stories & 360° sides
  const beaconNodeIds = [3, 5, 11, 13, 16, 17, 19, 21]
  const beacons = beaconNodeIds.map((nid, i) => {
    const n = nodes[nid]
    const mesh = createBeaconMesh(materials)
    mesh.position.set(n.x, n.y + 0.9, n.z)
    world.add(mesh)
    return { nodeId: nid, x: n.x, y: n.y + 0.9, z: n.z, baseY: n.y + 0.9, phase: i * 0.7, collected: false, mesh }
  })

  // Tap target ripple ring + glowing 3D breadcrumb markers along queued path
  const tapRingMat = new THREE.MeshBasicMaterial({
    color: 0xffd564,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
  const tapRing = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.70, 28), tapRingMat)
  tapRing.rotation.x = -Math.PI / 2
  world.add(tapRing)

  const dotGeo = new THREE.SphereGeometry(0.14, 10, 8)
  const breadcrumbs = Array.from({ length: 14 }, () => {
    const m = new THREE.Mesh(dotGeo, materials.accentGlow)
    m.visible = false
    world.add(m)
    return m
  })

  // Automaton + Grounded Shadow
  const automaton = createBirchAutomaton(materials)
  world.add(automaton.root)
  world.add(automaton.shadow)

  const raycaster = new THREE.Raycaster()
  const ndc = new THREE.Vector2()

  const state = {
    curNode: 0,
    px: nodes[0].x,
    py: nodes[0].y,
    pz: nodes[0].z,
    yaw: Math.PI,
    path: [],
    bridgeState: 0,
    bridgeAngle: 0,
    beaconsCollected: 0,
    respawnTimer: 0,
    tapPulse: 0,
    switchCooldown: 0,
    azimuth: 0.55,
    elevation: 0.62,
    velAz: 0,
    velEl: 0,
    camDist: 17.5,
    pointerDown: false,
    dragging: false,
    downX: 0,
    downY: 0,
    lastX: 0,
    lastY: 0,
    downAt: 0,
    clock: 0,
    params: {
      autoFollow: false,
      zoomLevel: 1.0,
    },
  }

  function findPath(startId, goalId) {
    if (startId === goalId) return [goalId]
    const adj = new Map()
    for (const [a, b, req] of edges) {
      if (req !== undefined && req !== state.bridgeState) continue
      if (!adj.has(a)) adj.set(a, [])
      if (!adj.has(b)) adj.set(b, [])
      adj.get(a).push(b)
      adj.get(b).push(a)
    }
    const q = [startId]
    const prev = new Map([[startId, null]])
    while (q.length) {
      const cur = q.shift()
      if (cur === goalId) break
      for (const nxt of adj.get(cur) || []) {
        if (!prev.has(nxt)) {
          prev.set(nxt, cur)
          q.push(nxt)
        }
      }
    }
    if (!prev.has(goalId)) return null
    const out = []
    for (let c = goalId; c !== null; c = prev.get(c)) out.push(c)
    out.reverse()
    return out
  }

  function refreshBreadcrumbs() {
    for (let i = 0; i < breadcrumbs.length; i++) {
      if (i < state.path.length) {
        const n = nodes[state.path[i]]
        breadcrumbs[i].position.set(n.x, n.y + 0.32, n.z)
        breadcrumbs[i].visible = true
      } else {
        breadcrumbs[i].visible = false
      }
    }
  }

  function syncCamera(dt) {
    const zoomTargets = { 0.72: 12.8, 1.0: 17.5, 1.35: 23.0 }
    const aspectScale = camera.aspect < 0.85 ? clamp(0.86 / camera.aspect, 1.0, 1.62) : 1.0
    const wantDist = (zoomTargets[state.params.zoomLevel] || 17.5 * state.params.zoomLevel) * aspectScale
    state.camDist = damp(state.camDist, wantDist, 6, dt)

    if (state.params.autoFollow && state.path.length > 0 && !state.dragging) {
      const targetNode = nodes[state.path[state.path.length - 1]]
      const desiredAz = Math.atan2(targetNode.x, targetNode.z) + 0.35
      state.azimuth = dampAngle(state.azimuth, wrapAngle(desiredAz), 1.4, dt)
    }

    const focusY = 2.4 + state.py * 0.25
    const horiz = Math.cos(state.elevation) * state.camDist
    const vert = Math.sin(state.elevation) * state.camDist
    camera.position.set(
      Math.sin(state.azimuth) * horiz,
      focusY + vert,
      Math.cos(state.azimuth) * horiz,
    )
    camera.lookAt(0, focusY, 0)
  }

  function reset() {
    state.curNode = 0
    state.px = nodes[0].x
    state.py = nodes[0].y
    state.pz = nodes[0].z
    state.yaw = Math.PI
    state.path = []
    state.bridgeState = 0
    state.bridgeAngle = 0
    bridgePivot.rotation.y = 0
    state.beaconsCollected = 0
    state.respawnTimer = 0
    state.tapPulse = 0
    state.switchCooldown = 0
    state.azimuth = 0.55
    state.elevation = 0.62
    state.velAz = 0
    state.velEl = 0
    state.pointerDown = false
    state.dragging = false
    for (const b of beacons) {
      b.collected = false
      b.mesh.visible = true
    }
    refreshBreadcrumbs()
    syncCamera(1)
  }

  function tryTap(lx, ly, rect) {
    ndc.x = (lx / rect.width) * 2 - 1
    ndc.y = -(ly / rect.height) * 2 + 1
    raycaster.setFromCamera(ndc, camera)

    const hits = raycaster.intersectObjects(walkableGroup.children, true)
    let bestId = -1
    let bestScore = Infinity

    if (hits.length > 0) {
      const p = hits[0].point
      for (const n of nodes) {
        const d = Math.hypot(p.x - n.x, p.z - n.z) + Math.abs(p.y - n.y) * 1.4
        if (d < 2.25 && d < bestScore) {
          bestScore = d
          bestId = n.id
        }
      }
    }

    // Fat-thumb ray proximity fallback so small stairs/nodes remain easy to tap
    if (bestId === -1) {
      const ray = raycaster.ray
      const pt = new THREE.Vector3()
      for (const n of nodes) {
        pt.set(n.x, n.y + 0.35, n.z)
        const d = ray.distanceToPoint(pt)
        if (d < 1.35 && d < bestScore) {
          bestScore = d
          bestId = n.id
        }
      }
    }

    if (bestId === -1) return false

    const path = findPath(state.curNode, bestId)
    const dest = nodes[bestId]
    tapRing.position.set(dest.x, dest.y + 0.06, dest.z)
    state.tapPulse = 1.0

    if (path && path.length > 1) {
      tapRingMat.color.setHex(0xffd564)
      state.path = path.slice(1)
      refreshBreadcrumbs()
      foley?.popFromSheet(0.65)
      return true
    } else if (path && path.length === 1 && dest.isSwitch) {
      // Tapping switch while already standing on it toggles the gear bridge!
      state.bridgeState = state.bridgeState === 0 ? 1 : 0
      tapRingMat.color.setHex(0x88f09c)
      foley?.seatMortise(1.2, 4)
      particles?.burst({ x: dest.x, y: dest.y + 0.5, z: dest.z }, 0xffd564, 16, 4.5)
      return true
    } else if (!path) {
      // Unreachable across closed bridge -> amber flash + ping the brass switch!
      tapRingMat.color.setHex(0xff7d45)
      foley?.slideWood(0.45)
      const sw = nodes[13]
      particles?.burst({ x: sw.x, y: sw.y + 0.6, z: sw.z }, 0xffcf56, 10, 3.0)
      return false
    }
    return false
  }

  function onPointerDown(x, y) {
    state.pointerDown = true
    state.dragging = false
    state.downX = state.lastX = x
    state.downY = state.lastY = y
    state.velAz = 0
    state.velEl = 0
    state.downAt = performance.now()
  }

  function onPointerMove(x, y) {
    if (!state.pointerDown) return
    const totalDrag = Math.hypot(x - state.downX, y - state.downY)
    if (!state.dragging && totalDrag >= 10) {
      state.dragging = true
    }
    if (state.dragging) {
      const dx = x - state.lastX
      const dy = y - state.lastY
      const dAz = -dx * 0.0082
      const dEl = dy * 0.0062
      state.azimuth = wrapAngle(state.azimuth + dAz)
      state.elevation = clamp(state.elevation + dEl, 0.28, 1.18)
      state.velAz = dAz * 48
      state.velEl = dEl * 48
    }
    state.lastX = x
    state.lastY = y
  }

  function onPointerUp(x, y, rect) {
    if (!state.pointerDown) return
    const elapsed = performance.now() - state.downAt
    const totalDrag = Math.hypot(x - state.downX, y - state.downY)
    const wasDrag = state.dragging
    state.pointerDown = false
    state.dragging = false
    stick.hide()

    if (!wasDrag && elapsed < 270 && totalDrag < 11 && rect) {
      tryTap(x, y, rect)
    }
  }

  function step(dt) {
    state.clock += dt

    baseGear.rotation.y += dt * 0.22
    crownGear.rotation.y -= dt * 0.35

    // Smoothly animate bridge 0 <-> 90°
    const wantBridgeAngle = state.bridgeState === 1 ? Math.PI / 2 : 0
    state.bridgeAngle = damp(state.bridgeAngle, wantBridgeAngle, 6.2, dt)
    bridgePivot.rotation.y = state.bridgeAngle

    // Pulse brass switch ring
    switchRing.scale.setScalar(1 + Math.sin(state.clock * 3.8) * 0.08)

    // Inertial turntable orbit coasting when released after flick
    if (!state.dragging) {
      if (Math.abs(state.velAz) > 0.005 || Math.abs(state.velEl) > 0.005) {
        state.azimuth = wrapAngle(state.azimuth + state.velAz * dt)
        state.elevation = clamp(state.elevation + state.velEl * dt, 0.28, 1.18)
        state.velAz = damp(state.velAz, 0, 5.2, dt)
        state.velEl = damp(state.velEl, 0, 6.0, dt)
      }
    }

    if (state.switchCooldown > 0) state.switchCooldown -= dt

    // Walk along BFS path
    let speed = 0
    if (state.path.length > 0) {
      const nextId = state.path[0]
      const target = nodes[nextId]
      const dx = target.x - state.px
      const dy = target.y - state.py
      const dz = target.z - state.pz
      const dist3 = Math.hypot(dx, dy, dz)
      const walkSpeed = 5.4
      if (dist3 <= walkSpeed * dt + 0.05) {
        state.px = target.x
        state.py = target.y
        state.pz = target.z
        state.curNode = nextId
        state.path.shift()
        refreshBreadcrumbs()
        if (target.isSwitch && state.switchCooldown <= 0) {
          state.bridgeState = state.bridgeState === 0 ? 1 : 0
          state.switchCooldown = 0.8
          foley?.seatMortise(1.2, 4)
          particles?.burst({ x: target.x, y: target.y + 0.5, z: target.z }, 0xffd564, 18, 4.8)
        }
      } else {
        speed = walkSpeed
        state.px += (dx / dist3) * walkSpeed * dt
        state.py += (dy / dist3) * walkSpeed * dt
        state.pz += (dz / dist3) * walkSpeed * dt
        if (Math.hypot(dx, dz) > 0.05) {
          state.yaw = dampAngle(state.yaw, Math.atan2(dx, dz), 14, dt)
        }
      }
    }

    // Beacons rotation & pickup
    for (const b of beacons) {
      if (b.collected) continue
      b.mesh.position.y = b.baseY + Math.sin(state.clock * 2.6 + b.phase) * 0.14
      b.mesh.userData.ring.rotation.y += dt * 1.9
      b.mesh.userData.gem.rotation.y -= dt * 2.5
      if (Math.hypot(state.px - b.x, state.py + 0.8 - b.y, state.pz - b.z) < 1.2) {
        b.collected = true
        b.mesh.visible = false
        state.beaconsCollected++
        foley?.seatMortise(0.75, state.beaconsCollected)
        particles?.burst({ x: b.x, y: b.y, z: b.z }, 0xffd564, 16, 4.8)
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

    // Tap pulse visual
    if (state.tapPulse > 0) {
      state.tapPulse = Math.max(0, state.tapPulse - dt * 2.4)
      tapRingMat.opacity = state.tapPulse * 0.85
      tapRing.scale.setScalar(1.0 + (1 - state.tapPulse) * 0.9)
    }

    automaton.root.position.set(state.px, state.py, state.pz)
    automaton.root.rotation.y = state.yaw
    automaton.animate(dt, speed, false, false)
    automaton.shadow.position.set(state.px, state.py + 0.025, state.pz)
    automaton.shadow.scale.setScalar(0.95)

    syncCamera(dt)
  }

  reset()

  return {
    id: 'diorama',
    hint: '드래그로 360° 디오라마 회전 · 바닥·스위치 탭으로 이동',
    tunerSchema: [
      { key: 'autoFollow', label: '보행 자동 추적', type: 'toggle' },
      {
        key: 'zoomLevel',
        label: '시점 거리',
        type: 'choice',
        options: [
          { value: 0.72, label: '가까이' },
          { value: 1.0, label: '기본' },
          { value: 1.35, label: '전체' },
        ],
      },
    ],
    getParams: () => ({ ...state.params }),
    setParam(k, v) {
      if (k in state.params) state.params[k] = v
    },
    getHudState: () => ({
      collected: state.beaconsCollected,
      total: beacons.length,
      extra: state.bridgeState === 0 ? '다리 동서↔' : '다리 남북↕',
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
      curNode: state.curNode,
      pathLen: state.path.length,
      azimuth: state.azimuth,
      elevation: state.elevation,
      bridgeState: state.bridgeState,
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
      tapRingMat.dispose()
      scene.remove(world)
      matPack.dispose()
    },
  }
}
