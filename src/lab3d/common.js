import * as THREE from 'three'

export const TAU = Math.PI * 2
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
export const wrapAngle = a => {
  let r = (a + Math.PI) % TAU
  if (r < 0) r += TAU
  return r - Math.PI
}
export const damp = (cur, target, lambda, dt) =>
  cur + (target - cur) * (1 - Math.exp(-lambda * dt))
export const dampAngle = (cur, target, lambda, dt) =>
  wrapAngle(cur + wrapAngle(target - cur) * (1 - Math.exp(-lambda * dt)))

export function makeGridWoodTexture(
  baseHex = '#efe2ca',
  lineHex = '#d4bfa0',
  grainHex = '#e4d3b6',
  tiles = 38,
) {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')

  ctx.fillStyle = baseHex
  ctx.fillRect(0, 0, size, size)

  // Subtle horizontal wood grain fibers
  ctx.strokeStyle = grainHex
  ctx.lineWidth = 2
  for (let i = 0; i < 36; i++) {
    const y = (i / 36) * size
    ctx.globalAlpha = 0.25 + ((i * 37) % 10) * 0.03
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.bezierCurveTo(
      size * 0.33, y + Math.sin(i * 1.3) * 4,
      size * 0.66, y - Math.cos(i * 0.9) * 4,
      size, y,
    )
    ctx.stroke()
  }

  // Crisp 1-unit checkerboard tint + grid border so motion speed is unmistakable
  ctx.globalAlpha = 0.22
  ctx.fillStyle = grainHex
  ctx.fillRect(0, 0, size / 2, size / 2)
  ctx.fillRect(size / 2, size / 2, size / 2, size / 2)

  ctx.globalAlpha = 0.85
  ctx.strokeStyle = lineHex
  ctx.lineWidth = 4
  ctx.strokeRect(0, 0, size, size)
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(size / 2, 0)
  ctx.lineTo(size / 2, size)
  ctx.moveTo(0, size / 2)
  ctx.lineTo(size, size / 2)
  ctx.stroke()

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(tiles / 2, tiles / 2)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

export function makeBirchTexture(tone = 'light') {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')

  const palettes = {
    light: ['#ead8ba', '#dec49c', '#f5e7cf'],
    warm: ['#d8af7b', '#c6945b', '#e6c493'],
    walnut: ['#7b5236', '#5e3c25', '#926546'],
  }
  const [base, dark, hi] = palettes[tone] || palettes.light
  ctx.fillStyle = base
  ctx.fillRect(0, 0, size, size)

  for (let i = 0; i < 42; i++) {
    const y = (i / 42) * size
    ctx.strokeStyle = i % 3 === 0 ? hi : dark
    ctx.globalAlpha = 0.22 + ((i * 17) % 10) * 0.025
    ctx.lineWidth = 1.5 + (i % 3)
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.bezierCurveTo(
      size * 0.3, y + Math.sin(i * 0.7) * 6,
      size * 0.7, y + Math.cos(i * 1.1) * 6,
      size, y,
    )
    ctx.stroke()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

export function makeShadowBlobTexture() {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  const g = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2)
  g.addColorStop(0, 'rgba(34, 20, 10, 0.56)')
  g.addColorStop(0.55, 'rgba(34, 20, 10, 0.24)')
  g.addColorStop(1, 'rgba(34, 20, 10, 0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(canvas)
  return tex
}

export function makeChevronTexture() {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#c47f29'
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = '#ffd56a'
  for (let y = -64; y < size + 64; y += 64) {
    ctx.beginPath()
    ctx.moveTo(28, y + 48)
    ctx.lineTo(size / 2, y + 12)
    ctx.lineTo(size - 28, y + 48)
    ctx.lineTo(size - 28, y + 26)
    ctx.lineTo(size / 2, y - 10)
    ctx.lineTo(28, y + 26)
    ctx.closePath()
    ctx.fill()
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export function createMaterials(gridTiles = 38) {
  const textures = {
    grid: makeGridWoodTexture('#efe2ca', '#ceb692', '#e4d2b4', gridTiles),
    birch: makeBirchTexture('light'),
    birchWarm: makeBirchTexture('warm'),
    walnut: makeBirchTexture('walnut'),
    shadow: makeShadowBlobTexture(),
    chevron: makeChevronTexture(),
  }

  const materials = {
    gridFloor: new THREE.MeshStandardMaterial({ map: textures.grid, roughness: 0.86, metalness: 0.04 }),
    birch: new THREE.MeshStandardMaterial({ map: textures.birch, roughness: 0.72, metalness: 0.05 }),
    birchWarm: new THREE.MeshStandardMaterial({ map: textures.birchWarm, roughness: 0.65, metalness: 0.08 }),
    walnut: new THREE.MeshStandardMaterial({ map: textures.walnut, roughness: 0.68, metalness: 0.08 }),
    brass: new THREE.MeshStandardMaterial({
      color: 0xe8b44c,
      emissive: 0x3b2304,
      emissiveIntensity: 0.35,
      roughness: 0.28,
      metalness: 0.76,
    }),
    terracotta: new THREE.MeshStandardMaterial({ color: 0xc86442, roughness: 0.64, metalness: 0.08 }),
    sage: new THREE.MeshStandardMaterial({ color: 0x678f6d, roughness: 0.76, metalness: 0.05 }),
    slate: new THREE.MeshStandardMaterial({ color: 0x4b5769, roughness: 0.66, metalness: 0.16 }),
    cream: new THREE.MeshStandardMaterial({ color: 0xfbf4e4, roughness: 0.88, metalness: 0.02 }),
    accentGlow: new THREE.MeshStandardMaterial({
      color: 0xffd564,
      emissive: 0xffa726,
      emissiveIntensity: 0.85,
      roughness: 0.24,
      metalness: 0.5,
    }),
    boostPad: new THREE.MeshStandardMaterial({
      map: textures.chevron,
      emissive: 0x99580a,
      emissiveIntensity: 0.5,
      roughness: 0.35,
      metalness: 0.4,
    }),
    shadowBlob: new THREE.MeshBasicMaterial({
      map: textures.shadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.78,
    }),
    ghostRing: new THREE.MeshBasicMaterial({
      color: 0xffcf56,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  }

  return {
    materials,
    textures,
    dispose() {
      for (const m of Object.values(materials)) m.dispose()
      for (const t of Object.values(textures)) t.dispose()
    },
  }
}

export function setupLighting(
  scene,
  {
    sky = 0xf4ead8,
    fogNear = 36,
    fogFar = 120,
    sunPos = [18, 30, 16],
    shadowSize = 26,
    sunIntensity = 1.65,
  } = {},
) {
  scene.background = new THREE.Color(sky)
  scene.fog = new THREE.Fog(sky, fogNear, fogFar)

  const hemi = new THREE.HemisphereLight(0xfff8eb, 0x8f7154, 0.92)
  scene.add(hemi)

  const sun = new THREE.DirectionalLight(0xfff1d6, sunIntensity)
  sun.position.set(sunPos[0], sunPos[1], sunPos[2])
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.camera.near = 2
  sun.shadow.camera.far = 110
  sun.shadow.camera.left = -shadowSize
  sun.shadow.camera.right = shadowSize
  sun.shadow.camera.top = shadowSize
  sun.shadow.camera.bottom = -shadowSize
  sun.shadow.bias = -0.0006
  scene.add(sun)

  const rim = new THREE.DirectionalLight(0xa4c8ff, 0.45)
  rim.position.set(-16, 12, -18)
  scene.add(rim)

  return { hemi, sun, rim }
}

export function createGearMesh(teeth = 12, outerR = 2.0, thickness = 0.32, material, holeRatio = 0.25) {
  const shape = new THREE.Shape()
  const rootR = outerR * 0.84
  const step = TAU / teeth
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step
    const a1 = a0 + step * 0.16
    const a2 = a0 + step * 0.34
    const a3 = a0 + step * 0.58
    const a4 = a0 + step * 0.76
    const pts = [
      [Math.cos(a0) * rootR, Math.sin(a0) * rootR],
      [Math.cos(a1) * outerR, Math.sin(a1) * outerR],
      [Math.cos(a2) * outerR, Math.sin(a2) * outerR],
      [Math.cos(a3) * rootR, Math.sin(a3) * rootR],
      [Math.cos(a4) * rootR, Math.sin(a4) * rootR],
    ]
    if (i === 0) shape.moveTo(pts[0][0], pts[0][1])
    for (let k = i === 0 ? 1 : 0; k < pts.length; k++) {
      shape.lineTo(pts[k][0], pts[k][1])
    }
  }
  shape.closePath()

  if (holeRatio > 0) {
    const hole = new THREE.Path()
    hole.absarc(0, 0, outerR * holeRatio, 0, TAU, true)
    shape.holes.push(hole)
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 2,
    curveSegments: 10,
  })
  geo.rotateX(-Math.PI / 2)
  geo.translate(0, -thickness / 2, 0)
  const mesh = new THREE.Mesh(geo, material)
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

export function createBeaconMesh(materials, withHalo = true) {
  const group = new THREE.Group()

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.075, 10, 24), materials.brass)
  ring.castShadow = true
  group.add(ring)

  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), materials.accentGlow)
  gem.castShadow = true
  group.add(gem)

  let halo = null
  if (withHalo) {
    halo = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.45, 24), materials.ghostRing)
    halo.rotation.x = -Math.PI / 2
    halo.position.y = -0.62
    group.add(halo)
  }

  group.userData = { ring, gem, halo }
  return group
}

export function createBirchAutomaton(materials) {
  const root = new THREE.Group()
  const rig = new THREE.Group()
  root.add(rig)

  // Torso (layered birch block)
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.72, 0.46), materials.birchWarm)
  torso.position.y = 0.68
  torso.castShadow = true
  torso.receiveShadow = true
  rig.add(torso)

  // Terracotta scarf/collar trim
  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.14, 0.52), materials.terracotta)
  collar.position.y = 1.04
  collar.castShadow = true
  rig.add(collar)

  // Head
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.48, 0.52), materials.birch)
  head.position.y = 1.32
  head.castShadow = true
  head.receiveShadow = true
  rig.add(head)

  // Forward visor / nose peak (+Z is forward!)
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.24, 4), materials.brass)
  nose.rotation.x = Math.PI / 2
  nose.position.set(0, 1.30, 0.34)
  nose.castShadow = true
  rig.add(nose)

  // Two walnut eye inlays so facing direction is instant
  const eyeGeo = new THREE.BoxGeometry(0.09, 0.09, 0.05)
  const eyeL = new THREE.Mesh(eyeGeo, materials.walnut)
  eyeL.position.set(-0.14, 1.36, 0.26)
  const eyeR = new THREE.Mesh(eyeGeo, materials.walnut)
  eyeR.position.set(0.14, 1.36, 0.26)
  rig.add(eyeL, eyeR)

  // Windup Key on the back (-Z)
  const keyGroup = new THREE.Group()
  keyGroup.position.set(0, 0.72, -0.32)
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.24, 8), materials.brass)
  shaft.rotation.x = Math.PI / 2
  const bowL = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.035, 8, 16), materials.brass)
  bowL.position.set(-0.12, 0, -0.10)
  const bowR = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.035, 8, 16), materials.brass)
  bowR.position.set(0.12, 0, -0.10)
  keyGroup.add(shaft, bowL, bowR)
  rig.add(keyGroup)

  // Swinging wooden feet
  const footGeo = new THREE.BoxGeometry(0.20, 0.26, 0.28)
  const footL = new THREE.Mesh(footGeo, materials.walnut)
  footL.position.set(-0.16, 0.16, 0.03)
  footL.castShadow = true
  const footR = new THREE.Mesh(footGeo, materials.walnut)
  footR.position.set(0.16, 0.16, 0.03)
  footR.castShadow = true
  rig.add(footL, footR)

  // Independent grounded contact shadow disc (positioned manually by mode)
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 1.45), materials.shadowBlob)
  shadow.rotation.x = -Math.PI / 2

  let phase = 0
  return {
    root,
    rig,
    shadow,
    animate(dt, speed, airborne, interacting = false) {
      keyGroup.rotation.z += dt * (1.8 + speed * 0.9 + (interacting ? 7.0 : 0))
      if (airborne) {
        footL.position.y = 0.22
        footR.position.y = 0.22
        footL.rotation.x = 0.35
        footR.rotation.x = -0.25
        rig.position.y = damp(rig.position.y, 0, 10, dt)
        rig.rotation.x = damp(rig.rotation.x, -0.08, 10, dt)
      } else if (speed > 0.25) {
        phase += dt * Math.min(18, 5 + speed * 1.45)
        const stride = Math.min(1, speed / 5) * 0.55
        footL.rotation.x = Math.sin(phase) * stride
        footR.rotation.x = -Math.sin(phase) * stride
        footL.position.y = 0.16 + Math.max(0, Math.cos(phase)) * 0.08
        footR.position.y = 0.16 + Math.max(0, -Math.cos(phase)) * 0.08
        rig.position.y = Math.abs(Math.sin(phase)) * 0.09
        rig.rotation.x = clamp(speed * 0.025, 0, 0.2)
      } else {
        footL.rotation.x = damp(footL.rotation.x, 0, 14, dt)
        footR.rotation.x = damp(footR.rotation.x, 0, 14, dt)
        footL.position.y = damp(footL.position.y, 0.16, 14, dt)
        footR.position.y = damp(footR.position.y, 0.16, 14, dt)
        rig.position.y = interacting ? Math.sin(performance.now() * 0.02) * 0.06 : damp(rig.position.y, 0, 12, dt)
        rig.rotation.x = damp(rig.rotation.x, interacting ? 0.18 : 0, 12, dt)
      }
    },
  }
}

export function createParticlePool(scene, count = 160) {
  const geo = new THREE.BoxGeometry(0.14, 0.14, 0.14)
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff })
  const mesh = new THREE.InstancedMesh(geo, mat, count)
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  mesh.frustumCulled = false
  scene.add(mesh)

  const slots = Array.from({ length: count }, () => ({
    life: 0,
    maxLife: 1,
    x: 0,
    y: -999,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    color: new THREE.Color(0xffd564),
  }))

  const dummy = new THREE.Object3D()
  const hiddenMat = new THREE.Matrix4().makeScale(0, 0, 0)
  for (let i = 0; i < count; i++) {
    mesh.setMatrixAt(i, hiddenMat)
    mesh.setColorAt(i, slots[i].color)
  }
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true

  let cursor = 0

  return {
    burst(pos, colorHex = 0xffd564, n = 12, speed = 4.5, gravity = 11) {
      for (let i = 0; i < n; i++) {
        const s = slots[cursor]
        cursor = (cursor + 1) % count
        const a = (i / Math.max(1, n)) * TAU + Math.random() * 0.6
        const v = speed * (0.45 + Math.random() * 0.75)
        s.x = pos.x + (Math.random() - 0.5) * 0.3
        s.y = pos.y + (Math.random() - 0.5) * 0.3
        s.z = pos.z + (Math.random() - 0.5) * 0.3
        s.vx = Math.cos(a) * v
        s.vy = speed * (0.35 + Math.random() * 0.75)
        s.vz = Math.sin(a) * v
        s.maxLife = 0.32 + Math.random() * 0.34
        s.life = s.maxLife
        s.gravity = gravity
        s.color.setHex(colorHex)
        mesh.setColorAt(cursor === 0 ? count - 1 : cursor - 1, s.color)
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    },
    update(dt) {
      let dirty = false
      for (let i = 0; i < count; i++) {
        const s = slots[i]
        if (s.life <= 0) continue
        s.life -= dt
        dirty = true
        if (s.life <= 0) {
          mesh.setMatrixAt(i, hiddenMat)
          continue
        }
        s.vy -= (s.gravity ?? 11) * dt
        s.x += s.vx * dt
        s.y += s.vy * dt
        s.z += s.vz * dt
        const k = clamp(s.life / s.maxLife, 0, 1)
        dummy.position.set(s.x, s.y, s.z)
        dummy.rotation.set(s.life * 6, s.life * 4, 0)
        dummy.scale.setScalar(k * 1.15)
        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)
      }
      if (dirty) mesh.instanceMatrix.needsUpdate = true
    },
    dispose() {
      scene.remove(mesh)
      geo.dispose()
      mat.dispose()
    },
  }
}

export function createStickOverlay(svgEl) {
  const ns = 'http://www.w3.org/2000/svg'
  const mk = (tag, attrs) => {
    const el = document.createElementNS(ns, tag)
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
    return el
  }

  svgEl.innerHTML = ''
  const outer = mk('circle', {
    fill: 'rgba(255, 241, 212, 0.14)',
    stroke: 'rgba(255, 214, 130, 0.72)',
    'stroke-width': '2.5',
    visibility: 'hidden',
  })
  const line = mk('line', {
    stroke: 'rgba(255, 209, 102, 0.85)',
    'stroke-width': '4',
    'stroke-linecap': 'round',
    visibility: 'hidden',
  })
  const arrow = mk('line', {
    stroke: '#ffd564',
    'stroke-width': '5',
    'stroke-linecap': 'round',
    visibility: 'hidden',
  })
  const nub = mk('circle', {
    r: '22',
    fill: 'rgba(255, 214, 120, 0.88)',
    stroke: '#4f2c18',
    'stroke-width': '2.5',
    visibility: 'hidden',
  })
  svgEl.append(outer, line, arrow, nub)

  return {
    showStick(ox, oy, cx, cy, maxR = 64) {
      const dx = cx - ox
      const dy = cy - oy
      const d = Math.hypot(dx, dy)
      const k = d > maxR ? maxR / d : 1
      const nx = ox + dx * k
      const ny = oy + dy * k

      outer.setAttribute('cx', ox)
      outer.setAttribute('cy', oy)
      outer.setAttribute('r', maxR)
      outer.setAttribute('visibility', 'visible')

      line.setAttribute('x1', ox)
      line.setAttribute('y1', oy)
      line.setAttribute('x2', nx)
      line.setAttribute('y2', ny)
      line.setAttribute('visibility', 'visible')

      arrow.setAttribute('visibility', 'hidden')

      nub.setAttribute('cx', nx)
      nub.setAttribute('cy', ny)
      nub.setAttribute('r', '22')
      nub.setAttribute('visibility', 'visible')
    },
    showSling(ox, oy, cx, cy, maxR = 88) {
      const dx = cx - ox
      const dy = cy - oy
      const d = Math.hypot(dx, dy)
      const k = d > maxR ? maxR / d : 1
      const px = ox + dx * k
      const py = oy + dy * k
      const ax = ox - dx * k * 1.15
      const ay = oy - dy * k * 1.15

      outer.setAttribute('cx', ox)
      outer.setAttribute('cy', oy)
      outer.setAttribute('r', maxR)
      outer.setAttribute('visibility', 'visible')

      line.setAttribute('x1', ox)
      line.setAttribute('y1', oy)
      line.setAttribute('x2', px)
      line.setAttribute('y2', py)
      line.setAttribute('visibility', 'visible')

      arrow.setAttribute('x1', ox)
      arrow.setAttribute('y1', oy)
      arrow.setAttribute('x2', ax)
      arrow.setAttribute('y2', ay)
      arrow.setAttribute('visibility', 'visible')

      nub.setAttribute('cx', px)
      nub.setAttribute('cy', py)
      nub.setAttribute('r', '18')
      nub.setAttribute('visibility', 'visible')
    },
    hide() {
      outer.setAttribute('visibility', 'hidden')
      line.setAttribute('visibility', 'hidden')
      arrow.setAttribute('visibility', 'hidden')
      nub.setAttribute('visibility', 'hidden')
    },
  }
}
