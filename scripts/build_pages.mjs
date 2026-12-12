import { rmSync, mkdirSync, cpSync, copyFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'

const dist = 'dist'
rmSync(dist, { recursive: true, force: true })
mkdirSync(dist, { recursive: true })

const FLAGSHIPS = ['biplane', 'theatre', 'gondola', 'tourbillon', 'lighthouse', 'orrery']
for (const name of readdirSync('public')) {
  if (name === 'puzzles') continue
  cpSync(join('public', name), join(dist, name), { recursive: true })
}
for (const id of FLAGSHIPS) {
  cpSync(join('public', 'puzzles', id), join(dist, 'puzzles', id), { recursive: true })
}
mkdirSync(join(dist, 'laser_sheets'), { recursive: true })
for (const svgName of ['stage1.svg', 'stage2.svg', 'stage3.svg', ...FLAGSHIPS.map(id => `${id}.svg`)]) {
  copyFileSync(join('output', 'laser_sheets', svgName), join(dist, 'laser_sheets', svgName))
}
cpSync('src', join(dist, 'src'), { recursive: true })

const vendorFiles = [
  ['node_modules/three/build/three.module.min.js', 'dist/vendor/three/build/three.module.min.js'],
  ['node_modules/three/build/three.core.min.js', 'dist/vendor/three/build/three.core.min.js'],
  ['node_modules/three/examples/jsm/environments/RoomEnvironment.js', 'dist/vendor/three/examples/jsm/environments/RoomEnvironment.js'],
]
for (const file of [
  'postprocessing/Pass','postprocessing/EffectComposer','postprocessing/MaskPass',
  'postprocessing/RenderPass','postprocessing/ShaderPass','postprocessing/OutputPass',
  'postprocessing/UnrealBloomPass','shaders/CopyShader','shaders/LuminosityHighPassShader',
  'shaders/OutputShader','utils/BufferGeometryUtils'
]) {
  const path='three/examples/jsm/'+file+'.js'
  vendorFiles.push([join('node_modules',path),join(dist,'vendor',path)])
}
for (const [src, dst] of vendorFiles) {
  mkdirSync(dirname(dst), { recursive: true })
  copyFileSync(src, dst)
}

writeFileSync(join(dist, '.nojekyll'), '')

let files = 0, bytes = 0
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    const st = statSync(p)
    if (st.isDirectory()) walk(p)
    else { files++; bytes += st.size }
  }
}
walk(dist)
console.log(`Built ${dist}/: ${files} files, ${bytes} bytes (${(bytes / 1024).toFixed(1)} KB)`)
