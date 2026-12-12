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

function createChestGroup(materials) {
  const root = new THREE.Group()
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.48, 0.72), materials.walnut)
  base.position.y = 0.24
  base.castShadow = true
  base.receiveShadow = true
  root.add(base)

  const band = new THREE.Mesh(new THREE.BoxGeometry(0.99, 0.10, 0.76), materials.brass)
  band.position.y = 0.44
  root.add(band)

  const glow = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), materials.accentGlow)
  glow.position.y = 0.48
  glow.visible = false
  root.add(glow)

  const lidPivot = new THREE.Group()
  lidPivot.position.set(0, 0.48, -0.36)
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.28, 0.74), materials.birchWarm)
  lid.position.set(0, 0.14, 0.36)
  lid.castShadow = true
  const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.08), materials.brass)
  clasp.position.set(0, 0.04, 0.74)
  lidPivot.add(lid, clasp)
  root.add(lidPivot)

  return { root, lidPivot, glow, openT: 0, opened: false }
}

export function createDioramaMode({ scene, camera, foley, particles, stick, dock, onParamSync }) {
  const matPack = createMaterials(36)
  const { materials } = matPack
  const lights = setupLighting(scene, {
    sky: 0xefe3ce,
    fogNear: 46,
    fogFar: 135,
    sunPos: [20, 32, 20],
    shadowSize: 23,
    sunIntensity: 1.7,
  })
  scene.add(lights.sun.target)

  camera.fov = 40
  camera.updateProjectionMatrix()

  const world = new THREE.Group()
  const walkableGroup = new THREE.Group()
  world.add(walkableGroup)
  scene.add(world)

  const pendingStatic = []
  const pushGeo = (g, mat, walkable = false) => {
    pendingStatic.push({ g, mat, walkable })
  }
  const addStaticBox = (x, y, z, w, h, d, mat, walkable = false) => {
    const g = new THREE.BoxGeometry(w, h, d)
    g.translate(x, y, z)
    pushGeo(g, mat, walkable)
  }
  const addStaticCyl = (x, y, z, rTop, rBot, h, mat, walkable = false, segs = 14) => {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, segs)
    g.translate(x, y, z)
    pushGeo(g, mat, walkable)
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

  // =========================================================================
  // DISTRICT 1: South Courtyard (x in [-5.8, 5.8], z in [5.8, 16.2], y = 0)
  // =========================================================================
  addStaticBox(0, -0.4, 11.0, 11.8, 0.8, 10.6, materials.gridFloor, true)
  addStaticBox(0, -1.05, 11.0, 11.0, 0.5, 9.8, materials.walnut, false)
  // South Gate Pillars & Lintel
  addStaticBox(-2.2, 1.4, 15.6, 0.48, 2.8, 0.48, materials.walnut, false)
  addStaticBox(2.2, 1.4, 15.6, 0.48, 2.8, 0.48, materials.walnut, false)
  addStaticBox(0, 2.95, 15.6, 5.4, 0.45, 0.62, materials.terracotta, false)
  // Decorative low courtyard rails
  addStaticBox(-5.5, 0.25, 14.5, 0.4, 0.5, 3.0, materials.walnut, false)
  addStaticBox(5.5, 0.25, 14.5, 0.4, 0.5, 3.0, materials.walnut, false)

  // =========================================================================
  // DISTRICT 2: Central 3-Story Birch Clocktower (x in [-5.8,5.8], z in [-5.8,5.8])
  // =========================================================================
  addStaticBox(0, -0.4, 0, 11.8, 0.8, 11.8, materials.gridFloor, true)
  addStaticBox(0, -1.05, 0, 11.0, 0.5, 11.0, materials.walnut, false)

  const baseGear = createGearMesh(14, 4.2, 0.45, materials.walnut, 0.3)
  baseGear.position.set(0, -1.5, 0)
  world.add(baseGear)

  for (const sx of [-1.7, 1.7]) {
    for (const sz of [-1.7, 1.7]) {
      addStaticBox(sx, 1.5, sz, 0.42, 3.0, 0.42, materials.walnut, false)
    }
  }
  addStaticBox(0, 2.35, 1.7, 3.2, 0.35, 0.36, materials.birchWarm, false)
  addStaticBox(0, 2.35, -1.7, 3.2, 0.35, 0.36, materials.birchWarm, false)

  // Staircase A (East flank: 0 -> 3.0)
  for (let i = 0; i < 6; i++) {
    const t = (i + 1) / 6
    const ty = t * 3.0
    const tz = 2.2 - t * 4.6
    addStaticBox(4.2, ty / 2, tz, 1.7, ty, 0.84, i % 2 ? materials.birchWarm : materials.birch, true)
  }

  // Floor 1 Decks (y = 3.0)
  addStaticBox(4.0, 2.85, -3.3, 2.9, 0.3, 2.6, materials.birchWarm, true)
  addStaticBox(3.9, 2.85, 0.6, 2.5, 0.3, 5.4, materials.birch, true)
  addStaticBox(1.9, 2.85, 3.6, 5.6, 0.3, 2.2, materials.birchWarm, true)

  // West Balcony Island
  addStaticBox(-3.9, 2.85, 0, 2.6, 0.3, 3.2, materials.birchWarm, true)
  addStaticBox(-4.8, 1.35, 1.2, 0.42, 2.7, 0.42, materials.walnut, false)
  addStaticBox(-4.8, 1.35, -1.2, 0.42, 2.7, 0.42, materials.walnut, false)

  // North Balcony Deck + Stair B Base
  addStaticBox(-0.7, 2.85, -3.7, 4.4, 0.3, 2.4, materials.birchWarm, true)
  addStaticBox(1.1, 1.35, -4.5, 0.42, 2.7, 0.42, materials.walnut, false)
  addStaticBox(4.9, 1.35, 4.3, 0.42, 2.7, 0.42, materials.walnut, false)
  addStaticBox(-0.5, 1.35, 4.3, 0.42, 2.7, 0.42, materials.walnut, false)

  // Staircase B (North Balcony -> Floor 2 Rooftop)
  for (let i = 0; i < 6; i++) {
    const t = (i + 1) / 6
    const ty = 3.0 + t * 3.0
    const tz = -3.4 + t * 3.6
    addStaticBox(-2.5, ty / 2 + 1.45, tz, 1.5, 0.35 + t * 0.1, 0.72, i % 2 ? materials.terracotta : materials.birchWarm, true)
  }

  // Floor 2 Rooftop Observatory (y = 6.0)
  addStaticBox(0, 5.85, 0, 5.6, 0.3, 5.2, materials.birchWarm, true)
  for (const [rx, rz] of [[-2.4, -2.2], [2.4, -2.2], [-2.4, 2.2], [2.4, 2.2]]) {
    addStaticBox(rx, 7.1, rz, 0.34, 2.4, 0.34, materials.walnut, false)
  }
  const crownGear = createGearMesh(16, 2.7, 0.28, materials.brass, 0.35)
  crownGear.position.set(0, 8.35, 0)
  world.add(crownGear)

  // =========================================================================
  // DISTRICT 3: West Stepping-Stone Ravine & High Cliff (x in [-17.2, -7.2])
  // =========================================================================
  const westPillars = [
    [-8.6, 0.85, 11.2, 1.35],
    [-11.8, 1.70, 8.6, 1.35],
    [-14.2, 2.50, 5.2, 1.45],
  ]
  for (const [px, py, pz, r] of westPillars) {
    addStaticCyl(px, py / 2 - 0.35, pz, r, r * 1.08, py + 0.7, materials.birchWarm, true, 16)
    addStaticCyl(px, -0.8, pz, r * 1.15, r * 1.15, 0.25, materials.walnut, false, 16)
  }
  // West High Cliff Plateau (y = 3.0, x in [-17.2, -10.5], z in [-5.2, 3.2])
  addStaticBox(-13.85, 1.1, -1.0, 6.7, 3.8, 8.4, materials.birch, true)
  addStaticBox(-13.85, 2.92, -1.0, 6.9, 0.16, 8.6, materials.birchWarm, true)
  addStaticBox(-16.9, 3.3, -1.0, 0.4, 0.65, 8.2, materials.walnut, false)

  // =========================================================================
  // DISTRICT 4: East Mill Garden & North Rear Sanctuary
  // =========================================================================
  // East Garden Lower Plaza (x in [8.4, 16.5], z in [2.2, 11.5], y = 0)
  addStaticBox(12.45, -0.4, 6.85, 8.1, 0.8, 9.3, materials.gridFloor, true)
  addStaticBox(12.45, -1.05, 6.85, 7.5, 0.5, 8.7, materials.walnut, false)
  // Decorative broken bridge wooden beams protruding across East Ravine gap
  addStaticBox(6.1, -0.15, 9.0, 1.4, 0.28, 1.8, materials.birchWarm, false)
  addStaticBox(8.6, -0.15, 9.0, 1.2, 0.28, 1.8, materials.birchWarm, false)

  // East Mill Stairs (z: 2.2 -> -1.8, y: 0 -> 2.2)
  for (let i = 0; i < 5; i++) {
    const t = (i + 1) / 5
    const ty = t * 2.2
    const tz = 2.0 - t * 3.8
    addStaticBox(12.6, ty / 2, tz, 2.2, ty, 0.8, i % 2 ? materials.birchWarm : materials.birch, true)
  }

  // East Mill High Terrace (x in [8.4, 16.2], z in [-13.5, -1.8], y = 2.2)
  addStaticBox(12.3, 0.8, -7.65, 7.8, 2.8, 11.7, materials.sage, false)
  addStaticBox(12.3, 2.08, -7.65, 7.9, 0.24, 11.8, materials.birchWarm, true)
  // Mill waterwheel mount + rotating vertical gear
  addStaticBox(15.4, 2.6, -2.4, 0.5, 1.8, 0.9, materials.walnut, false)
  const millWheel = createGearMesh(14, 2.4, 0.42, materials.terracotta, 0.28)
  millWheel.rotation.z = Math.PI / 2
  millWheel.position.set(16.0, 2.5, -2.4)
  world.add(millWheel)

  // North Rear Sanctuary (x in [-5.6, 5.8], z in [-15.2, -8.8], y = 0)
  addStaticBox(0.1, -0.4, -12.0, 11.4, 0.8, 6.4, materials.gridFloor, true)
  addStaticBox(0.1, -1.05, -12.0, 10.6, 0.5, 5.6, materials.walnut, false)
  // North Rear Shrine Arch framing Chest #3
  addStaticBox(-1.8, 1.4, -14.4, 0.45, 2.8, 0.45, materials.walnut, false)
  addStaticBox(1.8, 1.4, -14.4, 0.45, 2.8, 0.45, materials.walnut, false)
  addStaticBox(0, 2.9, -14.4, 4.6, 0.42, 0.58, materials.brass, false)

  flushStaticBatches()

  // =========================================================================
  // DYNAMIC MOVING MECHANISMS & SWITCHES & CHESTS
  // =========================================================================
  // Bridge A: Central 90° Rotatable Gear Bridge at (0, 2.85, 0)
  const bridgeAPivot = new THREE.Group()
  bridgeAPivot.position.set(0, 2.85, 0)
  const bridgeAPlank = new THREE.Mesh(new THREE.BoxGeometry(5.3, 0.32, 1.65), materials.brass)
  bridgeAPlank.castShadow = true
  bridgeAPlank.receiveShadow = true
  const bridgeAGear = createGearMesh(12, 1.65, 0.24, materials.walnut, 0.2)
  bridgeAGear.position.y = -0.18
  bridgeAPivot.add(bridgeAPlank, bridgeAGear)
  walkableGroup.add(bridgeAPivot)

  // Bridge B: Extendable Sky-Bridge between West Cliff (-10.5, 3, 0) & Clocktower West Balcony (-5.2, 3, 0)
  const bridgeBPivot = new THREE.Group()
  bridgeBPivot.position.set(-10.5, 2.85, 0)
  const bridgeBPlank = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.28, 1.75), materials.terracotta)
  bridgeBPlank.position.x = 2.8
  bridgeBPlank.castShadow = true
  bridgeBPlank.receiveShadow = true
  bridgeBPivot.add(bridgeBPlank)
  walkableGroup.add(bridgeBPivot)

  // Brass Floor Switches A & B
  const mkSwitch = (x, y, z) => {
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.78, 0.16, 18), materials.brass)
    pad.position.set(x, y + 0.08, z)
    pad.castShadow = true
    walkableGroup.add(pad)
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.76, 0.92, 22), materials.ghostRing)
    ring.rotation.x = -Math.PI / 2
    ring.position.set(x, y + 0.03, z)
    world.add(ring)
    return ring
  }
  const switchRingA = mkSwitch(3.8, 3.0, 3.6)
  const switchRingB = mkSwitch(-11.6, 3.0, 0.0)

  // 3 Interactive Wooden Chests
  const chestSpecs = [
    { x: -3.8, y: 0, z: 12.2, ry: 0.45 },
    { x: -14.8, y: 3.0, z: -2.8, ry: 0.8 },
    { x: 0.0, y: 0, z: -13.2, ry: 0 },
  ]
  const chests = chestSpecs.map(c => {
    const g = createChestGroup(materials)
    g.root.position.set(c.x, c.y, c.z)
    g.root.rotation.y = c.ry
    walkableGroup.add(g.root)
    return g
  })

  // =========================================================================
  // 3D NAV GRAPH (45 Nodes across 4 Districts + Jump & Switch Edges)
  // =========================================================================
  const nodes = [
    // South Courtyard (0..3)
    { id: 0, x: 0, y: 0, z: 11.5 },
    { id: 1, x: -3.8, y: 0, z: 12.2, chestIndex: 0 },
    { id: 2, x: 3.8, y: 0, z: 11.2 },
    { id: 3, x: 0, y: 0, z: 8.2 },
    // Clocktower Ground (4..13)
    { id: 4, x: 0, y: 0, z: 4.3 },
    { id: 5, x: -3.8, y: 0, z: 4.1 },
    { id: 6, x: 3.8, y: 0, z: 4.1 },
    { id: 7, x: 0, y: 0, z: 1.6 },
    { id: 8, x: 0, y: 0, z: -1.6 },
    { id: 9, x: 0, y: 0, z: -4.2 },
    { id: 10, x: -3.8, y: 0, z: -4.1 },
    { id: 11, x: 3.8, y: 0, z: -4.1 },
    { id: 12, x: 4.2, y: 0, z: 2.2 },
    { id: 13, x: -4.2, y: 0, z: 0 },
    // Clocktower Stairs & Floor 1 & 2 (14..25)
    { id: 14, x: 4.2, y: 1.5, z: -0.1 },
    { id: 15, x: 4.0, y: 3.0, z: -2.8 },
    { id: 16, x: 3.1, y: 3.0, z: 0 },
    { id: 17, x: 3.8, y: 3.0, z: 3.6, switchId: 'A' },
    { id: 18, x: 0, y: 3.0, z: 3.2 },
    { id: 19, x: 0, y: 3.0, z: 0 },
    { id: 20, x: -3.8, y: 3.0, z: 0 },
    { id: 21, x: 0, y: 3.0, z: -3.3 },
    { id: 22, x: -2.4, y: 3.0, z: -3.5 },
    { id: 23, x: -2.5, y: 4.5, z: -1.6 },
    { id: 24, x: -2.0, y: 6.0, z: 0.3 },
    { id: 25, x: 0, y: 6.0, z: 0 },
    // West Stepping-Stone Ravine & Cliff (26..32)
    { id: 26, x: -5.1, y: 0, z: 11.4 },
    { id: 27, x: -8.6, y: 0.85, z: 11.2 },
    { id: 28, x: -11.8, y: 1.70, z: 8.6 },
    { id: 29, x: -14.2, y: 2.50, z: 5.2 },
    { id: 30, x: -14.2, y: 3.0, z: 2.0 },
    { id: 31, x: -11.6, y: 3.0, z: 0.0, switchId: 'B' },
    { id: 32, x: -14.8, y: 3.0, z: -2.8, chestIndex: 1 },
    // East Mill Garden & North Sanctuary (33..44)
    { id: 33, x: 5.1, y: 0, z: 9.0 },
    { id: 34, x: 9.6, y: 0, z: 9.0 },
    { id: 35, x: 12.6, y: 0, z: 6.2 },
    { id: 36, x: 12.6, y: 0, z: 2.6 },
    { id: 37, x: 12.6, y: 1.1, z: 0.2 },
    { id: 38, x: 12.6, y: 2.2, z: -2.4 },
    { id: 39, x: 12.2, y: 2.2, z: -9.5 },
    { id: 40, x: 9.0, y: 2.2, z: -11.5 },
    { id: 41, x: 4.8, y: 0, z: -11.8 },
    { id: 42, x: 0, y: 0, z: -5.2 },
    { id: 43, x: 0, y: 0, z: -9.2 },
    { id: 44, x: 0, y: 0, z: -13.2, chestIndex: 2 },
  ]

  // Edge format: [a, b, flags?] where flags = { reqA?: 0|1, reqB?: 1, jump?: true }
  const edges = [
    // South Courtyard <-> Clocktower
    [0, 1], [0, 2], [0, 3], [1, 3], [2, 3], [3, 4], [1, 26], [2, 33],
    // Clocktower Ground
    [4, 5], [4, 6], [4, 7], [5, 13], [6, 12], [7, 8], [8, 9],
    [9, 10], [9, 11], [10, 13], [11, 12], [5, 7], [6, 7], [10, 8], [11, 8], [9, 42],
    // Stair A & Clocktower Upper
    [12, 14], [14, 15], [15, 16], [16, 17], [17, 18],
    [16, 19, { reqA: 0 }], [19, 20, { reqA: 0 }],
    [18, 19, { reqA: 1 }], [19, 21, { reqA: 1 }],
    [21, 22], [22, 23], [23, 24], [24, 25],
    // West Ravine Parabolic Jumps & High Cliff
    [26, 27, { jump: true }], [27, 28, { jump: true }], [28, 29, { jump: true }], [29, 30, { jump: true }],
    [30, 31], [30, 32], [31, 32],
    [31, 20, { reqB: 1 }],
    // East Garden Ravine Jump, Mill Terrace & Rear Chasm Jump
    [33, 34, { jump: true }], [34, 35], [35, 36], [36, 37], [37, 38],
    [38, 39], [39, 40], [40, 41, { jump: true }],
    [41, 43], [41, 44], [43, 44],
    [42, 43, { jump: true }],
  ]

  // 14 Beacons across all 4 Districts
  const beaconNodeIds = [1, 7, 9, 15, 17, 20, 21, 25, 28, 31, 32, 35, 38, 44]
  const beacons = beaconNodeIds.map((nid, i) => {
    const n = nodes[nid]
    const yOff = n.chestIndex !== undefined ? 1.25 : 0.9
    const mesh = createBeaconMesh(materials, false) // 2 sub-meshes for crisp draw budget
    mesh.position.set(n.x, n.y + yOff, n.z)
    world.add(mesh)
    return { nodeId: nid, x: n.x, y: n.y + yOff, z: n.z, baseY: n.y + yOff, phase: i * 0.55, collected: false, mesh }
  })

  // Tap target ripple + Single-draw InstancedMesh Breadcrumbs (including jump arc dots!)
  const tapRingMat = new THREE.MeshBasicMaterial({
    color: 0xffd564,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
  const tapRing = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.72, 26), tapRingMat)
  tapRing.rotation.x = -Math.PI / 2
  world.add(tapRing)

  const maxDots = 48
  const dotMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.14, 10, 8), materials.accentGlow, maxDots)
  dotMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  dotMesh.frustumCulled = false
  world.add(dotMesh)

  const automaton = createBirchAutomaton(materials)
  world.add(automaton.root)
  world.add(automaton.shadow)

  const raycaster = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  const dotDummy = new THREE.Object3D()
  const hiddenDotMat = new THREE.Matrix4().makeScale(0, 0, 0)

  const state = {
    curNode: 0,
    px: nodes[0].x,
    py: nodes[0].y,
    pz: nodes[0].z,
    yaw: Math.PI,
    pathSteps: [], // array of { fromId, toId, jump }
    activeEdge: null,
    edgeT: 0,
    edgeDur: 0.4,
    airborne: false,
    bridgeAState: 0,
    bridgeAAngle: 0,
    bridgeBState: 0,
    bridgeBExtend: 0,
    beaconsCollected: 0,
    chestsOpened: 0,
    respawnTimer: 0,
    tapPulse: 0,
    switchCooldown: 0,
    // Camera state
    azimuth: 0.52,
    elevation: 0.62,
    velAz: 0,
    velEl: 0,
    dialSnapDelta: 0,
    pivotX: nodes[0].x,
    pivotY: nodes[0].y + 1.2,
    pivotZ: nodes[0].z,
    velPanX: 0,
    velPanZ: 0,
    camDetached: false,
    camDist: 17.5,
    pinchZoomScale: 1.0,
    // Pointer gestures
    pointerDown: false,
    gestureMode: 'pending', // 'pending' | 'pan' | 'orbit' | 'zoom'
    zoomCandidate: false,
    scoutHoldTimer: null,
    scoutTriggered: false,
    downX: 0,
    downY: 0,
    lastX: 0,
    lastY: 0,
    downAt: 0,
    lastTapAt: -10,
    dialTickAccum: 0,
    clock: 0,
    params: {
      camScheme: 'pan', // 'pan' (Scheme A: Map Pan + Dial) | 'orbit' (Scheme B: Orbit + Long-Press Scout)
      autoRecenter: true,
      zoomLevel: 1.0,
    },
  }

  function findPath(startId, goalId) {
    if (startId === goalId) return []
    const adj = new Map()
    for (const [a, b, flags] of edges) {
      if (flags?.reqA !== undefined && flags.reqA !== state.bridgeAState) continue
      if (flags?.reqB !== undefined && flags.reqB !== state.bridgeBState) continue
      if (!adj.has(a)) adj.set(a, [])
      if (!adj.has(b)) adj.set(b, [])
      adj.get(a).push({ to: b, jump: !!flags?.jump })
      adj.get(b).push({ to: a, jump: !!flags?.jump })
    }
    const q = [startId]
    const prev = new Map([[startId, null]])
    while (q.length) {
      const cur = q.shift()
      if (cur === goalId) break
      for (const edge of adj.get(cur) || []) {
        if (!prev.has(edge.to)) {
          prev.set(edge.to, { from: cur, jump: edge.jump })
          q.push(edge.to)
        }
      }
    }
    if (!prev.has(goalId)) return null
    const steps = []
    for (let c = goalId; prev.get(c) !== null; ) {
      const info = prev.get(c)
      steps.push({ fromId: info.from, toId: c, jump: info.jump })
      c = info.from
    }
    steps.reverse()
    return steps
  }

  function refreshBreadcrumbs() {
    let idx = 0
    const queued = state.activeEdge ? [state.activeEdge, ...state.pathSteps] : state.pathSteps
    for (const st of queued) {
      const a = nodes[st.fromId]
      const b = nodes[st.toId]
      if (st.jump) {
        for (const t of [0.25, 0.5, 0.75, 1.0]) {
          if (idx >= maxDots) break
          dotDummy.position.set(
            a.x + (b.x - a.x) * t,
            a.y + (b.y - a.y) * t + (t < 1 ? 4 * 1.65 * t * (1 - t) : 0) + 0.28,
            a.z + (b.z - a.z) * t,
          )
          dotDummy.scale.setScalar(t < 1 ? 0.85 : 1.05)
          dotDummy.updateMatrix()
          dotMesh.setMatrixAt(idx++, dotDummy.matrix)
        }
      } else if (idx < maxDots) {
        dotDummy.position.set(b.x, b.y + 0.30, b.z)
        dotDummy.scale.setScalar(1.0)
        dotDummy.updateMatrix()
        dotMesh.setMatrixAt(idx++, dotDummy.matrix)
      }
    }
    for (let i = idx; i < maxDots; i++) dotMesh.setMatrixAt(i, hiddenDotMat)
    dotMesh.instanceMatrix.needsUpdate = true
  }

  // Dock DOM elements + clean teardown listeners
  let schemeBtn = null
  let centerBtn = null
  let dialEl = null
  let dockCleanup = () => {}

  function updateDockVisuals() {
    if (!dock) return
    if (schemeBtn) {
      const isOrbit = state.params.camScheme === 'orbit'
      schemeBtn.textContent = isOrbit ? 'B 회전' : 'A 맵이동'
      schemeBtn.classList.toggle('is-orbit', isOrbit)
    }
    if (centerBtn) {
      centerBtn.classList.toggle('detached', state.camDetached)
    }
    if (dialEl) {
      dialEl.style.backgroundPosition = `${Math.round(-state.azimuth * 90)}px 0`
    }
  }

  function mountDock() {
    if (!dock) return
    dock.innerHTML = `
      <button type="button" id="diorama-scheme" title="카메라 방식 전환">A 맵이동</button>
      <div id="diorama-dial" aria-label="360도 카메라 회전 다이얼">
        <button type="button" class="dial-snap" data-snap="-1" aria-label="왼쪽 45도 회전">↶</button>
        <span class="dial-label">⋯ 360° ⋯</span>
        <button type="button" class="dial-snap" data-snap="1" aria-label="오른쪽 45도 회전">↷</button>
      </div>
      <button type="button" id="diorama-center" title="캐릭터 위치로 카메라 복귀" aria-label="캐릭터 중앙 복귀">⌖</button>
    `
    dock.hidden = false
    schemeBtn = dock.querySelector('#diorama-scheme')
    centerBtn = dock.querySelector('#diorama-center')
    dialEl = dock.querySelector('#diorama-dial')

    const onSchemeClick = () => {
      foley?.unlock()
      foley?.popFromSheet(0.5)
      state.params.camScheme = state.params.camScheme === 'pan' ? 'orbit' : 'pan'
      updateDockVisuals()
      onParamSync?.()
    }
    const onCenterClick = () => {
      foley?.unlock()
      foley?.popFromSheet(0.5)
      state.camDetached = false
      state.velPanX = state.velPanZ = 0
      updateDockVisuals()
    }

    let dialPtrId = null
    let dialLastX = 0
    const onDialDown = e => {
      const snapBtn = e.target.closest?.('[data-snap]')
      if (snapBtn) {
        e.stopPropagation()
        foley?.unlock()
        const dir = Number(snapBtn.dataset.snap)
        state.dialSnapDelta += dir * (Math.PI / 4)
        foley?.gearTick(180, 12)
        return
      }
      if (dialPtrId !== null) return
      foley?.unlock()
      dialPtrId = e.pointerId
      dialLastX = e.clientX
      try {
        dialEl.setPointerCapture(e.pointerId)
      } catch {
        // Synthetic headless events may skip capture
      }
    }
    const onDialMove = e => {
      if (e.pointerId !== dialPtrId) return
      const dx = e.clientX - dialLastX
      dialLastX = e.clientX
      const dAz = -dx * 0.011
      state.azimuth = wrapAngle(state.azimuth + dAz)
      state.dialTickAccum += Math.abs(dAz)
      if (state.dialTickAccum > 0.24) {
        state.dialTickAccum = 0
        foley?.gearTick(170, 14)
      }
      updateDockVisuals()
    }
    const onDialUp = e => {
      if (e.pointerId !== dialPtrId) return
      dialPtrId = null
      try {
        dialEl.releasePointerCapture(e.pointerId)
      } catch {
        // Ignore
      }
    }

    schemeBtn.addEventListener('click', onSchemeClick)
    centerBtn.addEventListener('click', onCenterClick)
    dialEl.addEventListener('pointerdown', onDialDown)
    dialEl.addEventListener('pointermove', onDialMove)
    dialEl.addEventListener('pointerup', onDialUp)
    dialEl.addEventListener('pointercancel', onDialUp)

    updateDockVisuals()

    dockCleanup = () => {
      schemeBtn?.removeEventListener('click', onSchemeClick)
      centerBtn?.removeEventListener('click', onCenterClick)
      dialEl?.removeEventListener('pointerdown', onDialDown)
      dialEl?.removeEventListener('pointermove', onDialMove)
      dialEl?.removeEventListener('pointerup', onDialUp)
      dialEl?.removeEventListener('pointercancel', onDialUp)
      if (dock) {
        dock.innerHTML = ''
        dock.hidden = true
      }
    }
  }

  function syncCamera(dt) {
    const zoomTargets = { 0.72: 12.6, 1.0: 17.5, 1.35: 23.8 }
    const aspectScale = camera.aspect < 0.85 ? clamp(0.84 / camera.aspect, 1.0, 1.56) : 1.0
    const wantDist =
      (zoomTargets[state.params.zoomLevel] || 17.5 * state.params.zoomLevel) *
      state.pinchZoomScale *
      aspectScale
    state.camDist = damp(state.camDist, clamp(wantDist, 10.5, 34.0), 7.5, dt)

    if (!state.camDetached) {
      state.pivotX = damp(state.pivotX, state.px, 6.8, dt)
      state.pivotY = damp(state.pivotY, state.py + 1.35, 6.0, dt)
      state.pivotZ = damp(state.pivotZ, state.pz, 6.8, dt)
    }

    const horiz = Math.cos(state.elevation) * state.camDist
    const vert = Math.sin(state.elevation) * state.camDist
    camera.position.set(
      state.pivotX + Math.sin(state.azimuth) * horiz,
      state.pivotY + vert,
      state.pivotZ + Math.cos(state.azimuth) * horiz,
    )
    camera.lookAt(state.pivotX, state.pivotY, state.pivotZ)

    // Keep shadow frustum anchored over viewed district!
    lights.sun.position.set(state.pivotX + 20, 32, state.pivotZ + 20)
    lights.sun.target.position.set(state.pivotX, 0, state.pivotZ)
    lights.sun.target.updateMatrixWorld()
  }

  function reset() {
    clearScoutTimer()
    state.curNode = 0
    state.px = nodes[0].x
    state.py = nodes[0].y
    state.pz = nodes[0].z
    state.yaw = Math.PI
    state.pathSteps = []
    state.activeEdge = null
    state.airborne = false
    state.bridgeAState = 0
    state.bridgeAAngle = 0
    bridgeAPivot.rotation.y = 0
    state.bridgeBState = 0
    state.bridgeBExtend = 0
    bridgeBPivot.scale.x = 0.05
    bridgeBPivot.visible = false
    state.beaconsCollected = 0
    state.chestsOpened = 0
    state.respawnTimer = 0
    state.tapPulse = 0
    state.switchCooldown = 0
    state.azimuth = 0.52
    state.elevation = 0.62
    state.velAz = 0
    state.velEl = 0
    state.dialSnapDelta = 0
    state.pivotX = nodes[0].x
    state.pivotY = nodes[0].y + 1.35
    state.pivotZ = nodes[0].z
    state.velPanX = state.velPanZ = 0
    state.camDetached = false
    state.pinchZoomScale = 1.0
    state.pointerDown = false
    state.gestureMode = 'pending'
    for (const b of beacons) {
      b.collected = false
      b.mesh.visible = true
    }
    for (const c of chests) {
      c.opened = false
      c.openT = 0
      c.lidPivot.rotation.x = 0
      c.glow.visible = false
    }
    refreshBreadcrumbs()
    syncCamera(1)
    updateDockVisuals()
  }

  function walkToNode(goalId) {
    const startId = state.activeEdge ? state.activeEdge.toId : state.curNode
    const path = findPath(startId, goalId)
    const dest = nodes[goalId]
    tapRing.position.set(dest.x, dest.y + 0.06, dest.z)
    state.tapPulse = 1.0

    if (path) {
      tapRingMat.color.setHex(0xffd564)
      if (state.params.autoRecenter) {
        state.camDetached = false
        state.velPanX = state.velPanZ = 0
        updateDockVisuals()
      }
      if (path.length === 0 && !state.activeEdge) {
        if (dest.switchId === 'A') {
          state.bridgeAState = state.bridgeAState === 0 ? 1 : 0
          tapRingMat.color.setHex(0x88f09c)
          foley?.seatMortise(1.2, 4)
          particles?.burst({ x: dest.x, y: dest.y + 0.5, z: dest.z }, 0xffd564, 16, 4.5)
        } else if (dest.switchId === 'B') {
          state.bridgeBState = state.bridgeBState === 0 ? 1 : 0
          tapRingMat.color.setHex(0x88f09c)
          foley?.seatMortise(1.2, 5)
          particles?.burst({ x: dest.x, y: dest.y + 0.5, z: dest.z }, 0xffd564, 16, 4.5)
        }
        return true
      }
      state.pathSteps = path
      refreshBreadcrumbs()
      foley?.popFromSheet(0.65)
      return true
    } else {
      // Unreachable across unaligned bridge -> flash amber & cue relevant switch
      tapRingMat.color.setHex(0xff7d45)
      foley?.slideWood(0.45)
      const sw = goalId >= 26 && goalId <= 32 ? nodes[31] : nodes[17]
      particles?.burst({ x: sw.x, y: sw.y + 0.6, z: sw.z }, 0xffcf56, 12, 3.2)
      return false
    }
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
        if (d < 2.5 && d < bestScore) {
          bestScore = d
          bestId = n.id
        }
      }
    }

    if (bestId === -1) {
      const ray = raycaster.ray
      const pt = new THREE.Vector3()
      for (const n of nodes) {
        pt.set(n.x, n.y + 0.35, n.z)
        const d = ray.distanceToPoint(pt)
        if (d < 1.45 && d < bestScore) {
          bestScore = d
          bestId = n.id
        }
      }
    }

    if (bestId === -1) return false
    return walkToNode(bestId)
  }

  function clearScoutTimer() {
    if (state.scoutHoldTimer !== null) {
      clearTimeout(state.scoutHoldTimer)
      state.scoutHoldTimer = null
    }
  }

  function applyPanDelta(dx, dy, dtScale = 1) {
    const panRate = 0.030 * (state.camDist / 17.5)
    const rtX = Math.cos(state.azimuth)
    const rtZ = -Math.sin(state.azimuth)
    const fwX = -Math.sin(state.azimuth)
    const fwZ = -Math.cos(state.azimuth)

    const moveX = -rtX * dx * panRate + fwX * dy * panRate
    const moveZ = -rtZ * dx * panRate + fwZ * dy * panRate
    state.pivotX = clamp(state.pivotX + moveX, -17.5, 17.5)
    state.pivotZ = clamp(state.pivotZ + moveZ, -15.5, 16.5)
    if (dtScale > 0) {
      state.velPanX = moveX * 36
      state.velPanZ = moveZ * 36
    }
    if (!state.camDetached) {
      state.camDetached = true
      updateDockVisuals()
    }
  }

  function onPointerDown(x, y) {
    clearScoutTimer()
    state.pointerDown = true
    state.downX = state.lastX = x
    state.downY = state.lastY = y
    state.velAz = 0
    state.velEl = 0
    state.velPanX = 0
    state.velPanZ = 0
    state.scoutTriggered = false
    const now = performance.now()
    state.downAt = now
    state.zoomCandidate = now - state.lastTapAt < 260
    state.gestureMode = 'pending'

    if (state.params.camScheme === 'orbit' && !state.zoomCandidate) {
      state.scoutHoldTimer = setTimeout(() => {
        if (state.pointerDown && state.gestureMode === 'pending') {
          state.gestureMode = 'pan'
          state.scoutTriggered = true
          state.camDetached = true
          foley?.popFromSheet(0.55)
          particles?.burst({ x: state.pivotX, y: 0.4, z: state.pivotZ }, 0xffd564, 10, 3.5)
          updateDockVisuals()
        }
      }, 240)
    }
  }

  function onPointerMove(x, y) {
    if (!state.pointerDown) return
    const dx = x - state.lastX
    const dy = y - state.lastY
    const totalDrag = Math.hypot(x - state.downX, y - state.downY)
    const heldMs = performance.now() - state.downAt

    if (state.gestureMode === 'pending' && totalDrag >= 9) {
      clearScoutTimer()
      if (state.zoomCandidate) {
        state.gestureMode = 'zoom'
      } else if (state.params.camScheme === 'pan') {
        state.gestureMode = 'pan'
      } else if (heldMs >= 240) {
        state.gestureMode = 'pan'
        state.scoutTriggered = true
        state.camDetached = true
        foley?.popFromSheet(0.55)
        updateDockVisuals()
      } else {
        state.gestureMode = 'orbit'
      }
    }

    if (state.gestureMode === 'pan') {
      applyPanDelta(dx, dy, 1)
    } else if (state.gestureMode === 'orbit') {
      const dAz = -dx * 0.0085
      const dEl = dy * 0.0065
      state.azimuth = wrapAngle(state.azimuth + dAz)
      state.elevation = clamp(state.elevation + dEl, 0.28, 1.18)
      state.velAz = dAz * 48
      state.velEl = dEl * 48
      updateDockVisuals()
    } else if (state.gestureMode === 'zoom') {
      state.pinchZoomScale = clamp(state.pinchZoomScale * (1 + dy * 0.004), 0.58, 1.65)
    }

    state.lastX = x
    state.lastY = y
  }

  function onPointerUp(x, y, rect) {
    if (!state.pointerDown) return
    clearScoutTimer()
    const elapsed = performance.now() - state.downAt
    const totalDrag = Math.hypot(x - state.downX, y - state.downY)
    const mode = state.gestureMode
    const hadScout = state.scoutTriggered
    state.pointerDown = false
    state.gestureMode = 'pending'
    stick.hide()

    if (mode === 'pending' && !hadScout && elapsed < 270 && totalDrag < 11) {
      state.lastTapAt = performance.now()
      if (rect) tryTap(x, y, rect)
    }
  }

  function arriveAtNode(nodeId) {
    state.curNode = nodeId
    const target = nodes[nodeId]
    state.px = target.x
    state.py = target.y
    state.pz = target.z
    state.airborne = false

    if (target.switchId === 'A' && state.switchCooldown <= 0) {
      state.bridgeAState = state.bridgeAState === 0 ? 1 : 0
      state.switchCooldown = 0.8
      foley?.seatMortise(1.2, 4)
      particles?.burst({ x: target.x, y: target.y + 0.5, z: target.z }, 0xffd564, 18, 4.8)
    } else if (target.switchId === 'B' && state.switchCooldown <= 0) {
      state.bridgeBState = state.bridgeBState === 0 ? 1 : 0
      state.switchCooldown = 0.8
      foley?.seatMortise(1.2, 5)
      particles?.burst({ x: target.x, y: target.y + 0.5, z: target.z }, 0xffd564, 18, 4.8)
    }

    if (target.chestIndex !== undefined) {
      const ch = chests[target.chestIndex]
      if (!ch.opened) {
        ch.opened = true
        ch.glow.visible = true
        state.chestsOpened++
        foley?.awakenChord()
        particles?.burst({ x: target.x, y: target.y + 0.7, z: target.z }, 0xffe478, 24, 6.2)
      }
    }
  }

  function step(dt) {
    state.clock += dt

    baseGear.rotation.y += dt * 0.22
    crownGear.rotation.y -= dt * 0.35
    millWheel.rotation.x += dt * 0.75

    // Smoothly animate central bridge & retractable cliff sky-bridge
    state.bridgeAAngle = damp(state.bridgeAAngle, state.bridgeAState === 1 ? Math.PI / 2 : 0, 6.4, dt)
    bridgeAPivot.rotation.y = state.bridgeAAngle

    state.bridgeBExtend = damp(state.bridgeBExtend, state.bridgeBState === 1 ? 1 : 0, 6.2, dt)
    bridgeBPivot.visible = state.bridgeBExtend > 0.04
    bridgeBPivot.scale.x = Math.max(0.02, state.bridgeBExtend)

    switchRingA.scale.setScalar(1 + Math.sin(state.clock * 3.8) * 0.08)
    switchRingB.scale.setScalar(1 + Math.cos(state.clock * 3.8) * 0.08)

    for (const ch of chests) {
      ch.openT = damp(ch.openT, ch.opened ? 1 : 0, 7.5, dt)
      ch.lidPivot.rotation.x = -ch.openT * 1.85
      ch.glow.rotation.y += dt * 2.5
    }

    // Apply smooth 45-deg snap & inertial orbit/pan
    if (Math.abs(state.dialSnapDelta) > 0.002) {
      const take = state.dialSnapDelta * Math.min(1, 14 * dt)
      state.azimuth = wrapAngle(state.azimuth + take)
      state.dialSnapDelta -= take
      updateDockVisuals()
    }

    if (state.gestureMode !== 'orbit' && state.gestureMode !== 'pan') {
      if (Math.abs(state.velAz) > 0.005 || Math.abs(state.velEl) > 0.005) {
        state.azimuth = wrapAngle(state.azimuth + state.velAz * dt)
        state.elevation = clamp(state.elevation + state.velEl * dt, 0.28, 1.18)
        state.velAz = damp(state.velAz, 0, 5.5, dt)
        state.velEl = damp(state.velEl, 0, 6.0, dt)
        updateDockVisuals()
      }
      if (state.camDetached && (Math.abs(state.velPanX) > 0.02 || Math.abs(state.velPanZ) > 0.02)) {
        state.pivotX = clamp(state.pivotX + state.velPanX * dt, -17.5, 17.5)
        state.pivotZ = clamp(state.pivotZ + state.velPanZ * dt, -15.5, 16.5)
        state.velPanX = damp(state.velPanX, 0, 6.5, dt)
        state.velPanZ = damp(state.velPanZ, 0, 6.5, dt)
      }
    }

    if (state.switchCooldown > 0) state.switchCooldown -= dt

    // Walk & Auto-Jump along BFS pathSteps
    let animSpeed = 0
    if (!state.activeEdge && state.pathSteps.length > 0) {
      state.activeEdge = state.pathSteps.shift()
      state.edgeT = 0
      const a = nodes[state.activeEdge.fromId]
      const b = nodes[state.activeEdge.toId]
      const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)
      state.edgeDur = state.activeEdge.jump ? 0.48 : Math.max(0.16, d / 6.2)
      state.airborne = state.activeEdge.jump
      if (state.activeEdge.jump) {
        foley?.popFromSheet(0.75)
        particles?.burst({ x: a.x, y: a.y + 0.1, z: a.z }, 0xe9d3b0, 8, 3.2)
      }
      refreshBreadcrumbs()
    }

    let shadowY = state.py
    if (state.activeEdge) {
      const a = nodes[state.activeEdge.fromId]
      const b = nodes[state.activeEdge.toId]
      state.edgeT = Math.min(1, state.edgeT + dt / state.edgeDur)
      const t = state.edgeT

      const dx = b.x - a.x
      const dz = b.z - a.z
      if (Math.hypot(dx, dz) > 0.05) {
        state.yaw = dampAngle(state.yaw, Math.atan2(dx, dz), 16, dt)
      }

      state.px = a.x + dx * t
      state.pz = a.z + dz * t
      const baseY = a.y + (b.y - a.y) * t
      if (state.activeEdge.jump) {
        state.py = baseY + 4 * 1.65 * t * (1 - t)
        shadowY = baseY
        animSpeed = 6.5
      } else {
        state.py = baseY
        shadowY = baseY
        animSpeed = 6.2
      }

      if (t >= 1) {
        const landedJump = state.activeEdge.jump
        const landedId = state.activeEdge.toId
        state.activeEdge = null
        arriveAtNode(landedId)
        if (landedJump) {
          foley?.slideWood(0.45)
          particles?.burst({ x: state.px, y: state.py + 0.05, z: state.pz }, 0xe4cda9, 7, 2.6)
        }
        refreshBreadcrumbs()
      }
    }

    // Collect Beacons
    for (const b of beacons) {
      if (b.collected) continue
      b.mesh.position.y = b.baseY + Math.sin(state.clock * 2.6 + b.phase) * 0.14
      b.mesh.userData.ring.rotation.y += dt * 1.9
      b.mesh.userData.gem.rotation.y -= dt * 2.5
      if (Math.hypot(state.px - b.x, state.py + 0.8 - b.y, state.pz - b.z) < 1.35) {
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

    if (state.tapPulse > 0) {
      state.tapPulse = Math.max(0, state.tapPulse - dt * 2.4)
      tapRingMat.opacity = state.tapPulse * 0.85
      tapRing.scale.setScalar(1.0 + (1 - state.tapPulse) * 0.9)
    }

    automaton.root.position.set(state.px, state.py, state.pz)
    automaton.root.rotation.y = state.yaw
    automaton.animate(dt, animSpeed, state.airborne, false)

    const airGap = Math.max(0, state.py - shadowY)
    const shScale = clamp(0.95 - airGap * 0.18, 0.32, 0.95)
    automaton.shadow.position.set(state.px, shadowY + 0.025, state.pz)
    automaton.shadow.scale.setScalar(shScale)
    materials.shadowBlob.opacity = 0.78 * shScale

    syncCamera(dt)
  }

  mountDock()
  reset()

  return {
    id: 'diorama',
    get hint() {
      return state.params.camScheme === 'pan'
        ? '드래그=맵 이동 · 아래 톱니=360° 회전 · 탭=이동/자동점프'
        : '드래그=360° 회전 · 꾹누르고 드래그=정찰 · 탭=이동/점프'
    },
    tunerSchema: [
      {
        key: 'camScheme',
        label: '한손 카메라 방식',
        type: 'choice',
        options: [
          { value: 'pan', label: 'A 맵이동+다이얼' },
          { value: 'orbit', label: 'B 회전+꾹정찰' },
        ],
      },
      { key: 'autoRecenter', label: '탭 이동시 캐릭터 추적', type: 'toggle' },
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
      if (k in state.params) {
        state.params[k] = v
        if (k === 'zoomLevel') state.pinchZoomScale = 1.0
        updateDockVisuals()
      }
    },
    getHudState: () => ({
      collected: state.beaconsCollected,
      total: beacons.length,
      extra: `상자 ${state.chestsOpened}/3 · 다리 ${state.bridgeAState === 0 ? '동서↔' : '남북↕'}`,
    }),
    walkToNode,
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
      pathLen: state.pathSteps.length + (state.activeEdge ? 1 : 0),
      airborne: state.airborne,
      azimuth: state.azimuth,
      elevation: state.elevation,
      pivotX: state.pivotX,
      pivotZ: state.pivotZ,
      camDetached: state.camDetached,
      camScheme: state.params.camScheme,
      scoutTriggered: state.scoutTriggered,
      bridgeAState: state.bridgeAState,
      bridgeBState: state.bridgeBState,
      chestsOpened: state.chestsOpened,
      beaconsCollected: state.beaconsCollected,
    }),
    dispose() {
      clearScoutTimer()
      dockCleanup()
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
