import { rmSync, mkdirSync, cpSync, copyFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'

const dist = 'dist'
rmSync(dist, { recursive: true, force: true })
mkdirSync(dist, { recursive: true })

for (const f of ['index.html', 'studio.css']) {
  copyFileSync(join('public', f), join(dist, f))
}
cpSync('src', join(dist, 'src'), { recursive: true })

const vendorFiles = [
  ['node_modules/three/build/three.module.min.js', 'dist/vendor/three/build/three.module.min.js'],
  ['node_modules/three/build/three.core.min.js', 'dist/vendor/three/build/three.core.min.js'],
  ['node_modules/three/examples/jsm/environments/RoomEnvironment.js', 'dist/vendor/three/examples/jsm/environments/RoomEnvironment.js'],
]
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
