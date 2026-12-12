import * as THREE from 'three'
import {
  TAU,
  clamp,
  damp,
  dampAngle,
  createMaterials,
  setupLighting,
  createGearMesh,
} from './common.js'

function buildGliderMesh(materials) {
  const root = new THREE.Group()

  // Sleek tapered birch fuselage aligned along -Z forward
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 2.35), materials.birchWarm)
  body.castShadow = true
  root.add(body)

  // Swept main birch wing (2.0mm style layered wingspan)
  const mainWing = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.10, 0.92), materials.birch)
  mainWing.position.set(0, 0.08, -0.18)
  mainWing.castShadow = true
  root.add(mainWing)

  // Wingtip accent trim strips
  const tipGeo = new THREE.BoxGeometry(0.45, 0.12, 0.94)
  const tipL = new THREE.Mesh(tipGeo, materials.terracotta)
  tipL.position.set(-2.12, 0.09, -0.16)
  const tipR = new THREE.Mesh(tipGeo, materials.terracotta)
  tipR.position.set(2.12, 0.09, -0.16)
  root.add(tipL, tipR)

  // Upper parasol wing struts & trim for classic biplane silhouette
  const upperWing = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.09, 0.72), materials.cream)
  upperWing.position.set(0, 0.72, -0.22)
  upperWing.castShadow = true
  root.add(upperWing)

  const strutGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.65, 6)
  for (const sx of [-0.95, 0.95]) {
    const st = new THREE.Mesh(strutGeo, materials.walnut)
    st.position.set(sx, 0.40, -0.20)
    root.add(st)
  }

  // V-tail & vertical stabilizer
  const tailH = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 0.48), materials.birch)
  tailH.position.set(0, 0.14, 0.98)
  const tailV = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.56, 0.48), materials.terracotta)
  tailV.position.set(0, 0.36, 0.98)
  root.add(tailH, tailV)

  // Brass nose spinner + propeller
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.45, 10), materials.brass)
  nose.rotation.x = -Math.PI / 2
  nose.position.set(0, 0, -1.36)
  root.add(nose)

  const prop = new THREE.Group()
  prop.position.set(0, 0, -1.48)
  const blade = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.12, 0.04), materials.walnut)
  prop.add(blade)
  root.add(prop)

  // Floating 3D compass arrow hovering slightly above glider pointing to next sky-ring
  const arrowPivot = new THREE.Group()
  arrowPivot.position.set(0, 1.32, 0)
  const arrowCone = new THREE.Mesh(new THREE.ConeGeometry(0.20, 0.55, 4), materials.accentGlow)
  arrowCone.rotation.x = Math.PI / 2
  arrowPivot.add(arrowCone)
  root.add(arrowPivot)

  return { root, prop, arrowPivot }
}

function createWingTrail(scene, colorHex, length = 32) {
  const positions = new Float32Array(length * 3)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  const mat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.72 })
  const line = new THREE.Line(geo, mat)
  line.frustumCulled = false
  scene.add(line)

  let seeded = false
  return {
    reset(pos) {
      seeded = true
      for (let i = 0; i < length; i++) {
        positions[i * 3] = pos.x
        positions[i * 3 + 1] = pos.y
        positions[i * 3 + 2] = pos.z
      }
      geo.attributes.position.needsUpdate = true
    },
    push(pos) {
      if (!seeded) {
        this.reset(pos)
        return
      }
      positions.copyWithin(0, 3)
      const tail = (length - 1) * 3
      positions[tail] = pos.x
      positions[tail + 1] = pos.y
      positions[tail + 2] = pos.z
      geo.attributes.position.needsUpdate = true
    },
    dispose() {
      scene.remove(line)
      geo.dispose()
      mat.dispose()
    },
  }
}

export function createFlightMode({ scene, camera, foley, particles, stick }) {
  const matPack = createMaterials(48)
  const { materials } = matPack
  setupLighting(scene, {
    sky: 0xd8e8f5,
    fogNear: 55,
    fogFar: 210,
    sunPos: [38, 64, 30],
    shadowSize: 65,
    sunIntensity: 1.55,
  })

  camera.fov = 58
  camera.updateProjectionMatrix()

  const world = new THREE.Group()
  scene.add(world)

  // Warm gridded ground plane at y = 0 so altitude & bank angle are effortlessly read
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(340, 340), materials.gridFloor)
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  world.add(ground)

  // Central Giant 3-Tier Clockwork Arch Tower at (0, 0, -52)
  const tower = new THREE.Group()
  tower.position.set(0, 0, -52)
  world.add(tower)

  const addTowerBlock = (x, y, z, w, h, d, mat, parent = tower) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
    m.position.set(x, y, z)
    m.castShadow = true
    m.receiveShadow = true
    parent.add(m)
    return m
  }
  // Twin tall wooden pylons forming 3 stacked fly-through portals at y = 14, 26, 38
  addTowerBlock(-8.5, 24, 0, 4.2, 48, 5.4, materials.birchWarm)
  addTowerBlock(8.5, 24, 0, 4.2, 48, 5.4, materials.birchWarm)
  addTowerBlock(0, 6.5, 0, 21, 3.0, 4.8, materials.walnut)
  addTowerBlock(0, 20.5, 0, 21, 2.2, 4.8, materials.birch)
  addTowerBlock(0, 32.5, 0, 21, 2.2, 4.8, materials.birch)
  addTowerBlock(0, 46.5, 0, 23, 3.2, 5.8, materials.terracotta)

  // Giant rotating clockwork gears mounted on tower flanks
  const towerGears = []
  for (const [gx, gy, gz, rad, dir] of [
    [-11.2, 22, 0, 7.2, 1],
    [11.2, 22, 0, 7.2, -1],
    [0, 52, 0, 6.0, 0.7],
  ]) {
    const g = createGearMesh(16, rad, 0.9, materials.walnut, 0.35)
    g.rotation.z = Math.PI / 2
    g.position.set(gx, gy, gz)
    tower.add(g)
    towerGears.push({ mesh: g, speed: dir * 0.45, axis: gy > 50 ? 'y' : 'x' })
  }
  towerGears[2].mesh.rotation.set(0, 0, 0)

  // 4 Outer Sky-Islands + Tall Birch Arches around the circuit
  const islandPositions = [
    [-54, 0, -52],
    [54, 0, -52],
    [54, 0, 22],
    [-54, 0, 22],
  ]
  for (let i = 0; i < islandPositions.length; i++) {
    const [ix, iy, iz] = islandPositions[i]
    const island = new THREE.Group()
    island.position.set(ix, iy, iz)
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(13, 15, 3.2, 16), materials.sage)
    plinth.position.y = 1.6
    plinth.receiveShadow = true
    island.add(plinth)

    // Giant archway portal on each island
    const ang = i * (Math.PI / 2)
    island.rotation.y = ang
    addTowerBlock(-7.5, 16, 0, 2.6, 26, 3.4, materials.birchWarm, island)
    addTowerBlock(7.5, 16, 0, 2.6, 26, 3.4, materials.birchWarm, island)
    addTowerBlock(0, 28.5, 0, 19, 2.8, 3.8, materials.terracotta, island)
    const sideGear = createGearMesh(12, 4.5, 0.7, materials.brass, 0.32)
    sideGear.rotation.x = Math.PI / 2
    sideGear.position.set(0, 32.5, 0)
    island.add(sideGear)
    towerGears.push({ mesh: sideGear, speed: (i % 2 ? 1 : -1) * 0.7, axis: 'z' })

    world.add(island)
  }

  // Stylized floating puffs/clouds for parallax depth sensation
  const cloudGeo = new THREE.BoxGeometry(1, 1, 1)
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU
    const r = 36 + (i % 4) * 24
    const cl = new THREE.Mesh(cloudGeo, materials.cream)
    cl.position.set(Math.cos(a) * r, 24 + (i % 5) * 7, Math.sin(a) * r - 18)
    cl.scale.set(9 + (i % 3) * 4, 2.0 + (i % 2) * 1.2, 5.5 + (i % 3) * 2)
    cl.rotation.y = -a
    world.add(cl)
  }

  // Streaming speed wind motes (InstancedMesh)
  const moteCount = 96
  const moteGeo = new THREE.BoxGeometry(0.10, 0.10, 1.4)
  const moteMat = new THREE.MeshBasicMaterial({ color: 0xfff8e6, transparent: true, opacity: 0.52 })
  const moteMesh = new THREE.InstancedMesh(moteGeo, moteMat, moteCount)
  moteMesh.frustumCulled = false
  world.add(moteMesh)
  const motes = Array.from({ length: moteCount }, (_, i) => ({
    x: (Math.sin(i * 19.3) * 0.5) * 44,
    y: 5 + ((i * 7.1) % 38),
    z: -10 - ((i * 11.7) % 120),
  }))

  // 16 Glowing Golden Sky-Rings forming a rollercoaster 3D circuit
  const ringCoords = [
    [0, 14, -22, 0],
    [0, 15, -52, 0], // straight through Central Tower tier 1!
    [-18, 22, -74, 0.7],
    [-46, 26, -68, 1.2],
    [-54, 18, -52, Math.PI / 2], // Island 1 arch
    [-54, 14, -18, 0.1],
    [-54, 16, 22, 0], // Island 4 arch
    [-34, 24, 46, -0.9],
    [0, 29, 44, -Math.PI / 2],
    [36, 22, 42, -0.7],
    [54, 16, 22, Math.PI], // Island 3 arch
    [54, 20, -16, Math.PI],
    [54, 18, -52, -Math.PI / 2], // Island 2 arch
    [34, 34, -68, -0.8],
    [0, 39, -52, Math.PI], // Return high through Central Tower tier 3!
    [0, 20, 6, 0],
  ]

  const ringGeo = new THREE.TorusGeometry(4.2, 0.36, 12, 32)
  const rings = ringCoords.map(([x, y, z, ry], i) => {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffd564,
      emissive: 0xff9d1c,
      emissiveIntensity: i === 0 ? 1.15 : 0.35,
      roughness: 0.25,
      metalness: 0.6,
    })
    const m = new THREE.Mesh(ringGeo, mat)
    m.position.set(x, y, z)
    m.rotation.y = ry
    world.add(m)
    return { x, y, z, mat, mesh: m }
  })

  // Player Glider + Ground Contact Shadow + Twin Wingtip Trails
  const glider = buildGliderMesh(materials)
  world.add(glider.root)
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 4.0), materials.shadowBlob)
  shadow.rotation.x = -Math.PI / 2
  world.add(shadow)

  const trailL = createWingTrail(world, 0xffd982, 28)
  const trailR = createWingTrail(world, 0xffd982, 28)

  const state = {
    px: 0,
    py: 14,
    pz: 4,
    yaw: 0,
    pitch: 0.02,
    roll: 0,
    speed: 24,
    boostTimer: 0,
    nextRing: 0,
    ringsCleared: 0,
    chaseYaw: 0,
    chasePitch: 0.04,
    camX: 0,
    camY: 16.5,
    camZ: 14,
    stickActive: false,
    stickOx: 0,
    stickOy: 0,
    stickCx: 0,
    stickCy: 0,
    downAt: 0,
    lastTapAt: -10,
    clock: 0,
    params: {
      invertY: false,
      autoLevel: 0.65,
      speedScale: 1.0,
    },
  }

  const euler = new THREE.Euler(0, 0, 0, 'YXZ')
  const fwdVec = new THREE.Vector3()
  const tipWorldL = new THREE.Vector3()
  const tipWorldR = new THREE.Vector3()
  const targetPos = new THREE.Vector3()
  const dummy = new THREE.Object3D()

  function updateRingHighlights() {
    for (let i = 0; i < rings.length; i++) {
      const isNext = i === state.nextRing
      rings[i].mat.emissiveIntensity = isNext ? 1.35 : 0.25
      rings[i].mat.color.setHex(isNext ? 0xffe478 : 0xd49c48)
      rings[i].mesh.scale.setScalar(isNext ? 1.08 : 0.94)
    }
  }

  function syncCamera(dt) {
    state.chaseYaw = dampAngle(state.chaseYaw, state.yaw, 5.2, dt)
    state.chasePitch = damp(state.chasePitch, state.pitch * 0.6, 4.5, dt)

    const backX = Math.sin(state.chaseYaw) * Math.cos(state.chasePitch)
    const backY = -Math.sin(state.chasePitch)
    const backZ = Math.cos(state.chaseYaw) * Math.cos(state.chasePitch)

    const camDist = (state.boostTimer > 0 ? 11.4 : 9.8) * (camera.aspect < 0.75 ? 1.18 : 1.0)
    const goalX = state.px + backX * camDist + Math.sin(state.roll) * -0.9
    const goalY = Math.max(1.8, state.py + backY * camDist + 2.4)
    const goalZ = state.pz + backZ * camDist

    state.camX = damp(state.camX, goalX, 12, dt)
    state.camY = damp(state.camY, goalY, 10, dt)
    state.camZ = damp(state.camZ, goalZ, 12, dt)

    camera.position.set(state.camX, state.camY, state.camZ)
    const lookX = state.px - Math.sin(state.yaw) * 6.5
    const lookY = state.py + Math.sin(state.pitch) * 3.8 + 0.6
    const lookZ = state.pz - Math.cos(state.yaw) * 6.5
    camera.lookAt(lookX, lookY, lookZ)

    const baseFov = camera.aspect < 0.75 ? 64 : 58
    const wantFov = state.boostTimer > 0 ? baseFov + 10 : baseFov
    if (Math.abs(camera.fov - wantFov) > 0.05) {
      camera.fov = damp(camera.fov, wantFov, 7, dt)
      camera.updateProjectionMatrix()
    }
  }

  function reset() {
    state.px = 0
    state.py = 14
    state.pz = 4
    state.yaw = 0
    state.pitch = 0.02
    state.roll = 0
    state.speed = 24
    state.boostTimer = 0
    state.nextRing = 0
    state.ringsCleared = 0
    state.chaseYaw = 0
    state.chasePitch = 0.02
    state.camX = 0
    state.camY = 16.5
    state.camZ = 14
    state.stickActive = false
    stick.hide()
    updateRingHighlights()
    glider.root.position.set(state.px, state.py, state.pz)
    glider.root.rotation.set(state.pitch, state.yaw, state.roll, 'YXZ')
    trailL.reset(new THREE.Vector3(-2.1, state.py, state.pz))
    trailR.reset(new THREE.Vector3(2.1, state.py, state.pz))
    syncCamera(1)
  }

  function onPointerDown(x, y) {
    state.stickActive = true
    state.stickOx = x
    state.stickOy = y
    state.stickCx = x
    state.stickCy = y
    state.downAt = performance.now()
    stick.showStick(x, y, x, y, 68)
  }

  function onPointerMove(x, y) {
    if (!state.stickActive) return
    state.stickCx = x
    state.stickCy = y
    stick.showStick(state.stickOx, state.stickOy, state.stickCx, state.stickCy, 68)
  }

  function onPointerUp(x, y) {
    if (!state.stickActive) return
    const elapsed = performance.now() - state.downAt
    const drag = Math.hypot(x - state.stickOx, y - state.stickOy)
    state.stickActive = false
    stick.hide()

    const now = performance.now()
    if (elapsed < 220 && drag < 14) {
      if (now - state.lastTapAt < 300) {
        // Double-tap Boost!
        state.boostTimer = 1.15
        foley?.awakenChord()
        particles?.burst({ x: state.px, y: state.py, z: state.pz }, 0xffd564, 18, 9, 2)
      }
      state.lastTapAt = now
    }
  }

  function step(dt) {
    state.clock += dt

    for (const tg of towerGears) tg.mesh.rotation[tg.axis] += tg.speed * dt

    // Input reading
    let jx = 0
    let jy = 0
    if (state.stickActive) {
      const dx = state.stickCx - state.stickOx
      const dy = state.stickCy - state.stickOy
      const maxR = 68
      jx = clamp(dx / maxR, -1, 1)
      jy = clamp(dy / maxR, -1, 1)
      if (Math.abs(jx) < 0.05) jx = 0
      if (Math.abs(jy) < 0.05) jy = 0
    }

    // Steering: drag RIGHT (jx > 0) turns RIGHT (yaw -= ...) and banks right wing DOWN (roll < 0)
    const turnRate = 1.75
    const pitchRate = 1.55
    state.yaw -= jx * turnRate * dt
    const signY = state.params.invertY ? 1 : -1
    state.pitch = clamp(state.pitch + jy * signY * pitchRate * dt, -0.78, 0.78)

    if (!state.stickActive) {
      const lvl = 1.8 * state.params.autoLevel
      state.pitch = damp(state.pitch, 0.015, lvl, dt)
      state.roll = damp(state.roll, 0, 4.8 * state.params.autoLevel + 1.5, dt)
    } else {
      state.roll = damp(state.roll, -jx * 0.92, 9.0, dt)
    }

    // Forgiving floor, ceiling & arena radius boundary
    if (state.py < 3.4) {
      state.pitch = Math.max(state.pitch, 0.25 * (3.4 - state.py))
      state.py = Math.max(1.5, state.py)
    } else if (state.py > 52) {
      state.pitch = Math.min(state.pitch, -0.25 * (state.py - 52))
    }

    const arenaR = Math.hypot(state.px, state.pz + 10)
    if (arenaR > 92) {
      const toCenterYaw = Math.atan2(state.px, state.pz + 10)
      state.yaw = dampAngle(state.yaw, toCenterYaw, 2.2, dt)
    }

    // Airspeed physics: dive picks up speed, climb sheds slight speed, boost surges ahead
    if (state.boostTimer > 0) state.boostTimer = Math.max(0, state.boostTimer - dt)
    const targetSpeed =
      (25 - Math.sin(state.pitch) * 9.5) *
      state.params.speedScale *
      (state.boostTimer > 0 ? 1.55 : 1.0)
    state.speed = damp(state.speed, clamp(targetSpeed, 15, 44), 3.2, dt)

    euler.set(state.pitch, state.yaw, state.roll, 'YXZ')
    fwdVec.set(0, 0, -1).applyEuler(euler)

    state.px += fwdVec.x * state.speed * dt
    state.py += fwdVec.y * state.speed * dt
    state.pz += fwdVec.z * state.speed * dt

    // Softly deflect away from central tower pylons so flight never stalls inside mesh
    for (const px of [-8.5, 8.5]) {
      const dx = state.px - px
      const dz = state.pz - -52
      if (state.py < 48 && Math.abs(dx) < 2.6 && Math.abs(dz) < 3.2) {
        const pushX = dx >= 0 ? 2.7 : -2.7
        state.px = px + pushX
        state.yaw += (dx >= 0 ? -0.25 : 0.25)
        foley?.slideWood(0.4)
      }
    }

    // Check sky-ring pass-through
    const nr = rings[state.nextRing]
    const dNext = Math.hypot(state.px - nr.x, state.py - nr.y, state.pz - nr.z)
    if (dNext < 5.0) {
      state.ringsCleared++
      state.nextRing = (state.nextRing + 1) % rings.length
      state.boostTimer = Math.max(state.boostTimer, 0.42)
      updateRingHighlights()
      foley?.seatMortise(0.65, state.ringsCleared)
      particles?.burst({ x: nr.x, y: nr.y, z: nr.z }, 0xffe478, 18, 8.5, 1)
    }

    // Pulse next ring
    nr.mesh.scale.setScalar(1.08 + Math.sin(state.clock * 6) * 0.06)

    // Update glider mesh + prop + floating compass pointer to next ring
    glider.root.position.set(state.px, state.py, state.pz)
    glider.root.rotation.copy(euler)
    glider.prop.rotation.z += dt * (22 + state.speed * 0.6)

    targetPos.set(nr.x, nr.y, nr.z)
    glider.arrowPivot.lookAt(targetPos)

    // Update contact shadow below aircraft
    shadow.position.set(state.px, 0.03, state.pz)
    const altScale = clamp(1.2 - state.py * 0.015, 0.35, 1.1)
    shadow.scale.setScalar(altScale)
    materials.shadowBlob.opacity = 0.55 * altScale

    // Wingtip ribbons
    glider.root.updateMatrixWorld()
    tipWorldL.set(-2.2, 0.08, -0.1).applyMatrix4(glider.root.matrixWorld)
    tipWorldR.set(2.2, 0.08, -0.1).applyMatrix4(glider.root.matrixWorld)
    trailL.push(tipWorldL)
    trailR.push(tipWorldR)

    // Stream wind motes past the glider for 3D velocity feedback
    for (let i = 0; i < moteCount; i++) {
      const m = motes[i]
      if (Math.hypot(m.x - state.px, m.z - state.pz) > 65 || Math.abs(m.y - state.py) > 32) {
        m.x = state.px + (Math.random() - 0.5) * 38 + fwdVec.x * 38
        m.y = clamp(state.py + (Math.random() - 0.5) * 20, 2, 50)
        m.z = state.pz + (Math.random() - 0.5) * 38 + fwdVec.z * 38
      }
      dummy.position.set(m.x, m.y, m.z)
      dummy.rotation.set(state.pitch, state.yaw, 0, 'YXZ')
      dummy.scale.set(1, 1, clamp(state.speed / 24, 0.7, 2.2))
      dummy.updateMatrix()
      moteMesh.setMatrixAt(i, dummy.matrix)
    }
    moteMesh.instanceMatrix.needsUpdate = true

    syncCamera(dt)
  }

  reset()

  return {
    id: 'flight',
    hint: '드래그 선회·상승하강 · 더블탭 부스트 · 화살표 링 통과',
    tunerSchema: [
      { key: 'invertY', label: '상하 반전 (비행기식)', type: 'toggle' },
      { key: 'autoLevel', label: '수평 자동복귀', type: 'range', min: 0.15, max: 1.0, step: 0.05 },
      { key: 'speedScale', label: '비행 속도', type: 'range', min: 0.7, max: 1.4, step: 0.05 },
    ],
    getParams: () => ({ ...state.params }),
    setParam(k, v) {
      if (k in state.params) state.params[k] = v
    },
    getHudState: () => ({
      collected: state.ringsCleared,
      total: rings.length,
      extra: `${Math.round(state.speed)}m/s · Y ${Math.round(state.py)}m`,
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
      yaw: state.yaw,
      pitch: state.pitch,
      roll: state.roll,
      speed: state.speed,
      boostTimer: state.boostTimer,
      ringsCleared: state.ringsCleared,
    }),
    dispose() {
      trailL.dispose()
      trailR.dispose()
      const disposed = new Set()
      world.traverse(obj => {
        if (obj.geometry && !disposed.has(obj.geometry)) {
          disposed.add(obj.geometry)
          obj.geometry.dispose()
        }
      })
      moteGeo.dispose()
      moteMat.dispose()
      for (const r of rings) r.mat.dispose()
      ringGeo.dispose()
      cloudGeo.dispose()
      scene.remove(world)
      matPack.dispose()
    },
  }
}
