import * as T from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { createBirchFoley } from '../audio/birchFoley.js'
import { VERSION_ID, FIXED_DT, createSim, stepSim } from './sim.js'

const TAU = Math.PI * 2, { sin, cos, PI } = Math
const clamp = x => Math.min(1, Math.max(0, x))
const smooth = x => clamp(x) ** 2 * (3 - 2 * clamp(x))
const toast = 0x422116, honey = 0xca884d, cream = 0xffdfab, cedar = 0x8b512e
const light = new T.Color(4.9, 2.4, .52)
const lantern = new T.Color(3.5, 1.31, .13)
const seasons = [
  [0x14192d, 0x5b4351, 0xffdc97, 0xffcf8b, 0xff992e],
  [0x070f23, 0x21325b, 0x928ab1, 0x729aca, 0xffad57],
  [0x362440, 0xc36a62, 0xffdfa5, 0xff9e6d, 0xff7532],
  [0x0a1832, 0x236274, 0xb3e8c4, 0x70b5b5, 0x87fff2]
].map(colors => colors.map(c => new T.Color(c)))

// A single repeatable veneer for the theatre, aircraft, and key.
function veneer() {
  const c = document.createElement('canvas')
  c.width = c.height = 512
  const ctx = c.getContext('2d'), pixels = ctx.createImageData(512, 512)
  let seed = 45952
  const rand = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296
  const rows = Array.from({ length: 512 }, () => rand() - .5)
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
    const u = TAU * x / 512, v = TAU * y / 512
    const q = v + .043 * sin(2 * u + v) + .009 * cos(4 * u - 3 * v)
    const grain = rows[(Math.round(q * 512 / TAU) + 512) % 512]
    const ring = (.5 + .5 * cos(20 * q + 2 * sin(3 * q + u))) ** 10
    const k = 209 + 24 * grain + 23 * (rand() - .5) + 6 * sin(99 * q + u) - 14 * ring
    pixels.data.set([k, k, k, 255], (y * 512 + x) * 4)
  }
  ctx.putImageData(pixels, 0, 0)
  const map = new T.CanvasTexture(c)
  map.wrapS = map.wrapT = T.RepeatWrapping
  return map
}

function skyMaterial(uniforms) {
  return new T.ShaderMaterial({
    uniforms, depthWrite: false,
    vertexShader: `
      varying vec2 v;
      void main(){ v=uv; gl_Position=vec4(position.xy,.999,1.); }
    `,
    fragmentShader: `
      varying vec2 v;
      uniform vec3 zenith, dusk, sun;
      uniform float clock, aurora, aspect, moonY;
      float hash(vec2 p){ return fract(52.982 * fract(dot(p,vec2(.06711056,.00583715)))); }
      void main(){
        vec2 p=vec2((v.x-.54)*aspect,v.y-.435);
        float h=abs(p.y)+.18*p.x*p.x;
        vec3 col=mix(sqrt(zenith),sqrt(dusk),1.-smoothstep(.32,.54,h));
        col=mix(col,sqrt(sun),1.-smoothstep(.0,.35,h));
        col+=vec3(.10,.13,.13)*exp(-length(p*vec2(4.,9.)));
        float halo=length((v-vec2(.75,moonY))*vec2(aspect,1.));
        col+=vec3(.26,.17,.085)*exp(-halo*22.);
        float fold=.76+.04*sin(14.*p.x+clock*.32)+.045*cos(30.*p.x+clock*.19);
        col+=aurora*vec3(.03,.41,.28)*exp(-13.*abs(v.y-fold))*(.8+.2*sin(p.x*165.+clock));
        vec2 grid=p*60.;
        float star=hash(floor(grid));
        col+=smoothstep(.65,.91,v.y)*step(.94,star)*(1.-smoothstep(.01,.08,length(fract(grid)-.5)))
          *(.46+.23*cos(15.*star+clock));
        float glint=.5+.5*sin(v.y*1012.+sin(v.x*29.+clock)+clock*.9);
        col+=vec3(.05,.035,.012)*glint*(1.-smoothstep(.11,.4,v.y));
        col+=.036*(hash(gl_FragCoord.xy)-.5);
        col*=1.-.22*dot(v-.5,v-.5);
        gl_FragColor=vec4(col*col,1.);
      }
    `
  })
}

function woodMaterial(uniforms) {
  return new T.ShaderMaterial({
    uniforms, vertexColors: true,
    vertexShader: `
      varying vec3 pigment, world, n;
      varying vec2 grain;
      void main(){
        vec4 p=instanceMatrix*vec4(position,1.);
        world=p.xyz;
        n=normalize(mat3(instanceMatrix)*normal);
        pigment=color*instanceColor;
        grain=(position.xy+vec2(position.z*.45,position.z*.08))/vec2(17.,11.);
        gl_Position=projectionMatrix*modelViewMatrix*p;
      }
    `,
    fragmentShader: `
      uniform sampler2D veneer;
      uniform vec3 mist, lamp;
      varying vec3 pigment,world,n;
      varying vec2 grain;
      void main(){
        float fiber=texture2D(veneer,grain).r;
        vec3 c=pigment*(.53+.69*max(0.,dot(n,normalize(vec3(-.4,.78,.65)))))*
          (1.+2.4*(fiber-.80));
        float depth=smoothstep(6.,96.,-world.z);
        float valley=exp(-abs(world.y+16.)*.088);
        c=mix(c*mix(vec3(1.),mist*.88+.2,depth),mist*(.39+.45*valley),depth*.76);
        if(world.z < -7.) c+=mist*.042*valley;
        if(world.z < -40. && world.z > -94.){
          float water=smoothstep(13.,24.,-world.y);
          float ripple=.09*sin(world.y*18.+sin(world.x*2.));
          c=mix(c,mist*vec3(1.15,1.05,.94)*(1.+ripple),water*.95);
        }
        if(pigment.r>1.06){
          c=pigment*(.68+.4*fiber);
          if(world.z < -7. && world.z > -90.) c*=lamp*vec3(1.,2.1,4.);
        }
        gl_FragColor=vec4(c,1.);
      }
    `
  })
}

const polygon = points => new T.Shape(points.map(([x,y]) => new T.Vector2(x,y)))
function annulus(r, inner = 0) {
  const shape = new T.Shape()
  shape.absarc(0, 0, r, 0, TAU, false)
  if (inner) {
    const hole = new T.Path()
    hole.absarc(0, 0, inner, 0, TAU, true)
    shape.holes.push(hole)
  }
  return shape
}

// Cut and bevel parts once. Bake every plate, charred edge and inlay of a
// mechanism into one vertex-colored buffer before allocating instance slots.
function workshop(build) {
  const pos = [], colors = [], normals = []
  function cut(path, color, x = 0, y = 0, z = 0, depth = 2, tilt = 0, turn = 0, spin = 0, bevel = .055) {
    bevel = Math.min(bevel, depth * .22)
    const shape = Array.isArray(path) ? polygon(path) : path
    const geo = new T.ExtrudeGeometry(shape, { depth: depth - 2 * bevel, curveSegments: 18,
      bevelEnabled: bevel > 0, bevelSegments: 1, bevelSize: bevel, bevelThickness: bevel })
    geo.translate(0, 0, bevel - depth / 2)
    const p = geo.attributes.position, n = geo.attributes.normal
    const base = new T.Color(color)
    for (let i = 0; i < n.count; i++) {
      const nz = Math.abs(n.getZ(i))
      const f = nz < .1 ? .21 : nz < .95 ? .62 : 1
      colors.push(base.r * f, base.g * f * (.76 + .24*f), base.b * f * (.64 + .36*f))
    }
    geo.rotateX(tilt).rotateY(turn).rotateZ(spin).translate(x,y,z)
    for (let i = 0; i < p.array.length; i++) {
      pos.push(p.array[i])
      normals.push(n.array[i])
    }
    geo.dispose()
  }
  function bar(x,y,w,h,z,c,d=.35,a=0) {
    cut([[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]],c,x,y,z,d,0,0,a,Math.min(.035,w*.16,h*.16))
  }
  function beam(x,y,X,Y,w,z,c,d=.4) {
    bar((x+X)/2,(y+Y)/2,Math.hypot(x-X,y-Y),w,z,c,d,Math.atan2(Y-y,X-x))
  }
  function disc(x,y,r,z,c,d=.35,hole=0) {
    cut(annulus(r,hole),c,x,y,z,d,0,0,0,.025)
  }
  build({cut,bar,beam,disc})
  const geo = new T.BufferGeometry()
  for (const [k,v] of [['position',pos],['normal',normals],['color',colors]])
    geo.setAttribute(k,new T.Float32BufferAttribute(v,3))
  return geo
}

function cog({cut,disc,bar}, r=1, teeth=12, color=honey, open=false) {
  const tooth = []
  for (let i=0; i<teeth*4; i++) {
    const a = TAU*i/(4*teeth), rad = i%4 < 2 ? r : .83*r
    tooth.push([cos(a)*rad,sin(a)*rad])
  }
  const shape = polygon(tooth)
  const hole = new T.Path()
  hole.absarc(0,0,r*(open?.65:.35),0,TAU,true)
  shape.holes.push(hole)
  cut(shape,color,0,0,0,r*.24,0,0,0,.018)
  if (open) for(let i=0;i<3;i++) bar(0,0,r*1.48,.12*r,0,color,.22*r,PI*i/3)
  disc(0,0,r*.21,r*.12,toast,.14*r)
}

function rotor(parts) {
  const {bar,disc} = parts
  cog(parts,2.25,18,honey,true)
  for(let i=0;i<4;i++) {
    const a=PI*i/2
    const plank=(x,y,w,h,z,c)=>bar(x*cos(a)-y*sin(a),y*cos(a)+x*sin(a),w,h,z,c,.32,a)
    plank(3.35,0,6.7,.25,.55,cedar)
    plank(4.3,-1.05,4.85,.12,.43,cedar)
    plank(4.3,-.55,4.85,.085,.43,cedar)
    for(let j=0;j<7;j++) plank(1.94+.79*j,-.55,.11,1.07,.44,cedar)
  }
  disc(0,0,.59,.77,honey)
  disc(0,0,.24,1,toast)
}
function mill({beam,bar,cut,disc}) {
  for(const sign of [-1,1]) beam(sign*.65,0,sign*2.1,-11,.41,0,cedar,1.5)
  for(let i=0;i<4;i++) {
    const y=-2.7*i, w=.6+.35*i
    beam(w,y,-w-.35,y-2.7,.22,0,cedar)
    beam(-w,y,w+.35,y-2.7,.22,0,cedar)
    bar(0,y,2*w+.5,.24,.1,cedar)
  }
  cut([[-2.8,-11.9],[-2.5,-10.6],[2.45,-10.6],[2.8,-11.9]],honey)
  disc(0,-2.65,.35,.53,lantern)
}

function bridge({cut,bar,beam}) {
  const arch=[]
  for(const r of [1,.92]) for(let i=0;i<=28;i++) {
    const a=(r===1 ? i : 28-i)*PI/28
    arch.push([9*r*cos(a),-6+5.35*r*sin(a)])
  }
  cut(arch,cedar,0,0,0,1)
  bar(0,0,20,.58,0,cedar,2)
  bar(0,1.1,20,.15,.45,honey)
  for(let i=-9;i<=9;i+=1.5) {
    bar(i,.68,.17,1.33,.54,cedar)
    const h=6-5.35*Math.sqrt(1-(i/9)**2)
    bar(i,-h/2,.17,h,0,cedar)
  }
  for (const sign of [-1,1]) {
    const x=sign*9.4
    bar(x,-3,.66,7,0,cedar,1.8)
    beam(x,-3,x-sign*2,0,.23,.23,cedar)
    bar(x,1.28,.9,1.25,.53,toast)
    bar(x,1.28,.55,.85,.89,lantern)
    cut([[-.86,0],[0,.79],[.86,0]],cedar,x,1.92,.48,.8)
  }
}

function lookout({bar,beam,cut,disc}) {
  for (const sign of [-1,1]) {
    beam(sign*1.15,0,sign*.83,6,.27,0,cedar,1.1)
    beam(sign*1.15,.4,-sign*.85,3.9,.2,0,cedar)
  }
  bar(0,4,2.7,.6,0,cedar,1)
  cut([[-1.71,0],[0,1.43],[1.71,0]],cedar,0,6,0,1)
  bar(0,5,1.33,1.33,-.42,lantern)
  bar(0,5,.18,1.6,.35,cedar)
  disc(0,7.5,.19,0,honey)
}

function citadel(parts) {
  const {bar,cut,disc,beam}=parts
  for (let i=-1; i<=1;i++) {
    const x=4*i, h=i===0 ? 17 : i===1 ? 10 : 13
    bar(x,h/2,3.65,h,0,cedar,2)
    cut([[-2.3,0],[0,4],[2.3,0]],toast,x,h,0,2)
    for(let j=0;j<3;j++) bar(x+j-1,h-2,.42,1.4,1.15,lantern)
    for(let j=0;j<3;j++) bar(x,h-j*3,4.22,.38,1.25,honey)
    bar(x,h+4,.1,3,0,honey)
  }
  disc(0,10,3,1.7,toast)
  disc(0,10,2.5,2,lantern)
  for (let i=0;i<12;i++) bar(2*cos(i*PI/6),10+2*sin(i*PI/6),.51,.12,2.3,toast,.15,i*PI/6)
  beam(0,10,0,11.75,.19,2.36,toast)
  beam(0,10,1,9.25,.21,2.36,toast)
}


function pine({cut,bar}) {
  const side = [[0,7],[1.1,4.7],[.61,4.78],[1.55,3],[.87,3.1],[1.96,1.2],[.3,1.4]]
  bar(0,.9,.39,2,0,cedar,1.15)
  cut([...side,...side.slice(1).reverse().map(([x,y])=>[-x,y])],0xa56b42)
}

function ridgeHeight(x) {
  const a=(x+40)*TAU/80
  return 2.9*cos(3*a)+.67*sin(8*a)-4.6*cos(a)
}

function terrace(layer) {
  return ({cut,beam})=>{
    const ridge = [], points=80
    for(let i=0;i<=points;i++) {
      const x=i-40, a=i*TAU/points
      const y=layer===0 ? 3.3*sin(2*a)+1.85*cos(5*a)+.45*sin(12*a)
        : layer===1 ? ridgeHeight(x)
        : 1.5*cos(a*3)+.5*sin(9*a)
      ridge.push([x,y])
    }
    cut([...ridge,[40,-50],[-40,-50]],[0xc08c65,0xb77a4d,0x7d4f35][layer])
    for(let i=0;i<points;i++) {
      const [x,y]=ridge[i], [X,Y]=ridge[i+1]
      beam(x,y,X,Y,.098,1.035,0x472b20,.07)
    }
  }
}

function cliff({cut,bar,beam}) {
  cut([[-25,-29],[-25,5.7],[-24,6],[-16,3],[-12,2],[-9.4,1],[-8.6,-.3],
    [-9.1,-4],[-7.9,-7],[-7.6,-13],[-5.5,-15],[-4,-29]],0xbe865a)
  cut([[-25,5.7],[-24,6],[-16,3],[-12,2],[-9.4,1],[-8.6,-.3],[-10,-1],
    [-17,0],[-23,2.5],[-25,2.35]],0xe0b587,0,0,1.18,.36)
  for(let i=0;i<3;i++) {
    beam(-10.9-3*i,-1,-13-3*i,-5,.09,1.15,cedar)
    beam(-13-3*i,-5,-12.4-3*i,-8,.1,1.15,cedar)
  }
  beam(-21,-4,-21.55,-10,.18,1.11,cedar)
  beam(-21.55,-10,-17,-13,.18,1.11,cedar)
}

function hanging({cut,beam,bar,disc}) {
  // The bottom of the suspended lantern is the collision edge.
  for(const sign of [-1,1]) {
    bar(3.2*sign,45,.58,80,0,toast,2)
    bar(3.2*sign,45,.15,80,1.06,honey,.14)
    beam(0,2,3.2*sign,5.6,.55,0,cedar,1.7)
  }
  for(let i=0; i<12;i++) {
    const y=5+i*6.5
    beam(-3.2,y,3.2,y+6.5,.34,0,toast)
    beam(3.2,y,-3.2,y+6.5,.34,0,toast)
    bar(0,y,7.8,.5,.75,cedar,1)
    for(const sign of [-1,1]) disc(3.2*sign,y,.18,1.3,honey,.25)
  }
  cut([[-4,5],[-3.6,4],[-2,3.7],[-1.4,2],[1.4,2],[2,3.7],[3.6,4],[4,5]],toast)
  bar(0,1.38,2.2,2.3,0,toast,2)
  bar(0,1.45,1.45,1.68,1.11,lantern,.23)
  bar(0,1.45,.12,1.78,1.34,cedar)
  for(const y of [.25,2.48]) bar(0,y,2.7,.4,1.15,honey)
}

function crag({cut,bar}) {
  cut([[-3.92,-82],[-3.92,-10],[-2.77,-8],[-3.1,-7],[-1.3,-5],[.85,-5],
    [3.7,-7.5],[3.28,-10],[3.89,-12],[3.89,-82]],0x673922)
  cut([[-3.5,-8],[-.5,-5.5],[2,-7],[3.85,-9],[3,-13],[.8,-10],[-3.5,-10.6]],cedar,0,0,1.16,.48)
  cut([[0,0],[-1.5,-2.7],[-.78,-2.6],[-2.25,-4.6],[-1.44,-4.45],[-3.04,-6.97],
    [3.04,-6.97],[1.44,-4.45],[2.25,-4.6],[.78,-2.6],[1.5,-2.7]],toast,0,0,1.13)
  bar(0,-6,5.7,.13,2.22,honey,.15)
}

function ring({disc}) {
  disc(0,0,1,0,toast,.51,.746)
  disc(0,0,.962,.272,honey,.053,.79)
  disc(0,0,.905,.325,light,.044,.849)
}

function airframe({cut,bar,beam,disc}) {
  // Local +X is the crankshaft, +Z runs along the wing spars.
  cut([[-5,.26],[-3,.49],[1,1.13],[3.2,.82],[3.38,-.66],[1,-1.06],[-4.8,-.3]],honey)
  cut([[-4,.19],[.65,.76],[2.76,.55],[2.8,-.5],[.44,-.61],[-3.95,-.16]],cream,0,0,1.02,.16)
  cut([[-5.1,0],[-5.13,1.85],[-4.82,2.37],[-4.3,2.32],[-3.2,.11]],cream,0,0,0,.4)
  bar(-4.68,1.16,.083,2.08,.241,cedar,.05)
  const wing = new T.Shape()
  wing.moveTo(-1,-5.27).bezierCurveTo(-1,-6.88,1.45,-6.88,1.45,-5.27)
  wing.lineTo(1.45,5.27).bezierCurveTo(1.45,6.88,-1,6.88,-1,5.27)
  wing.lineTo(-1,1).quadraticCurveTo(-.1,0,-1,-1).closePath()
  for(const y of [-.9,1.78]) {
    const x=y>0 ? .67 : .3
    cut(wing,y>0?cream:0xe4b17a,x,y,0,.24,PI/2)
    for(const sign of [-1,1]) {
      for(let k=1;k<=5;k++) cut([[-1,-.022],[1.44,-.022],[1.44,.022],[-1,.022]],
        cedar,x,y+.135,k*sign*1.04,.013,PI/2)
      cut(annulus(.38,.21),toast,x+.17,y+.15,sign*4.59,.055,PI/2)
      cut(annulus(.105),cedar,x+.17,y+.18,sign*4.59,.09,PI/2)
    }
  }
  for(const z of [-4.88,-1.5,1.5,4.88]) {
    beam(-.24,-.91,.19,1.73,.14,z,toast,.15)
    beam(1.23,-.91,1.71,1.73,.14,z,toast,.15)
    beam(-.24,-.9,1.71,1.74,.093,z,cedar,.14)
  }
  cut([[-1,-2],[-.6,-2.71],[.05,-2.71],[.97,-.52],[.97,.52],[.05,2.71],[-.6,2.71],[-1,2]],
    cream,-4,.03,0,.21,PI/2)
  for(const z of [-.96,.96]) {
    beam(.36,-.69,1.42,-1.79,.15,z,toast)
    disc(1.42,-1.81,.51,z,toast,.28)
    disc(1.42,-1.81,.32,z+.16,honey,.17,.11)
  }
  disc(-4.52,-.48,.24,0,toast,.24)
  for(const x of [2.7,3.18]) cut(annulus(1.1),cedar,x,0,0,.2,0,PI/2)
  disc(1.27,.12,.89,1.14,toast,.29)
  disc(1.27,.12,.76,1.34,cedar,.2,.6)
}
function heart({cut}) {
  const p = new T.Shape()
  p.moveTo(0,-.54).bezierCurveTo(-1,.11,-.39,.77,0,.32)
    .bezierCurveTo(.39,.77,1,.11,0,-.54)
  cut(p,light)
}
function propeller({cut,disc}) {
  const blade=[[-.17,0],[-.38,2.12],[-.21,2.67],[.09,2.76],[.32,2.39],[.11,0]]
  cut(blade,cream,0,0,0,.17)
  cut(blade,cream,0,0,0,.17,0,0,PI)
  disc(0,0,.37,0,toast,.7)
  disc(0,0,.25,.39,honey)
}
function moon({cut}) {
  const path=new T.Shape()
  path.absarc(0,0,3.1,PI*.62,PI*1.87,false)
  path.quadraticCurveTo(-1.1,-1.55,-1.14,2.88)
  cut(path,new T.Color(1.22,.79,.36),0,0,0,2)
}


function theatre(canvas) {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-24,24,42,-42,1,320)
  camera.position.z=120
  const renderer = new T.WebGLRenderer({canvas, alpha:false, antialias:false, powerPreference:'high-performance'})
  renderer.info.autoReset=false
  const target = new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,samples:4})
  const composer = new EffectComposer(renderer,target)
  const bloom = new UnrealBloomPass(new T.Vector2(1,1),.74,.38,1.04)
  const passes=[new RenderPass(scene,camera),bloom,new OutputPass()]
  for(const pass of passes) composer.addPass(pass)
  const map=veneer()
  const uniforms={ moonY:{value:0},clock:{value:0}, aurora:{value:0}, aspect:{value:.55}, veneer:{value:map} }
  const tint=['zenith','dusk','sun','mist','lamp']
  for(const key of tint) uniforms[key]={value:new T.Color()}
  const sky=new T.Mesh(new T.PlaneGeometry(2,2),skyMaterial(uniforms))
  sky.renderOrder=-10
  sky.frustumCulled=false
  scene.add(sky)
  const material=woodMaterial(uniforms)
  const pools=[], dummy=new T.Object3D(), matrix=new T.Matrix4(), white=new T.Color()
  function pool(build,capacity) {
    const mesh=new T.InstancedMesh(workshop(build),material,capacity)
    mesh.frustumCulled=false
    mesh.setColorAt(0,white)
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.instanceColor.setUsage(T.DynamicDrawUsage)
    scene.add(mesh)
    pools.push(mesh)
    return (x,y,z,sx=1,sy=sx,sz=1,a=0,color=white,parent=null,tilt=0,turn=0)=>{
      dummy.position.set(x,y,z)
      dummy.rotation.set(tilt,turn,a,parent ? 'YXZ' : 'ZYX')
      dummy.scale.set(sx,sy,sz)
      dummy.updateMatrix()
      if(parent) dummy.matrix.premultiply(parent)
      mesh.setColorAt(mesh.count,color)
      mesh.setMatrixAt(mesh.count++,dummy.matrix)
      return dummy.matrix
    }
  }
  const crescent=pool(moon,1), mountains=[0,1,2].map(i=>pool(terrace(i),4))
  const bank=pool(cliff,8), viaduct=pool(bridge,6), fir=pool(pine,150)
  const tower=pool(mill,12), sail=pool(rotor,16), fort=pool(lookout,20), city=pool(citadel,6)
  const gantry=pool(hanging,12), rock=pool(crag,12)
  const plane=pool(airframe,1), gear=pool(p=>cog(p),30), screw=pool(propeller,1), motor=pool(heart,1)
  const hoop=pool(ring,18)
  const sparks=pool(({cut})=>cut([[-.1,0],[0,.38],[.1,0],[0,-.38]],0xffffff,0,0,0,.05,0,0,0,0),440)
  const trail=pool(({bar})=>bar(0,0,1,.14,0,light,.04),88)
  const trailHistory=[], particles=Array.from({length:350},()=>({ttl:0}))
  const dark=new T.Color(.25,.21,.23), faded=new T.Color(.72,.68,.69)
  const fever=new T.Color(1.4,.76,.35), heartTint=new T.Color(), dim=new T.Color(.44,.46,.53)
  const gold=new T.Color(5.4,2.66,.63), ash=new T.Color(.51,.22,.079), wakeTint=new T.Color()
  let width=48, left=-10, cursor=0, shake=0, warm=0
  function resize(w,h) {
    if (!w || !h) return
    const scale=Math.min(devicePixelRatio,1.7,1400/h)
    renderer.setSize(Math.round(w*scale),Math.round(h*scale),false)
    composer.setSize(canvas.width,canvas.height)
    bloom.setSize(Math.ceil(canvas.width*.6),Math.ceil(canvas.height*.6))
    width=84*w/h
    left=-width*.21
    camera.left=-width/2
    camera.right=width/2
    camera.updateProjectionMatrix()
    uniforms.aspect.value=w/h
  }

  function burst(count, x, y, splinter=false) {
    for(let i=0;i<Math.min(count,particles.length);i++) {
      const p=particles[cursor++%particles.length]
      const a=i*2.39996, v=4+(i*37%21)
      p.x=x
      p.y=y
      p.vx=v*cos(a)
      p.vy=v*sin(a)+3
      p.ttl=.47+(i*11%17)*.026
      p.a=a
      p.wood=splinter && i%3!==0
    }
  }
  function update(s,dt) {
    shake=Math.max(0,shake-dt*1.9)
    warm+=(Number(s.feverTimer>0)-warm)*(1-Math.exp(-6*dt))
    for(const e of s.events) {
      if(e.type==='hit' || e.type==='smash') {
        shake=e.type==='hit'?.51:.21
        burst(48,e.x,e.y,true)
      } else if(e.type!=='gameover') burst(e.type==='fever_ring'?56:e.type==='ring'?19:9,e.x,e.y)
    }
    for(const p of particles) if (p.ttl>0) {
      p.ttl-=dt
      p.x+=p.vx*dt
      p.y+=p.vy*dt
      p.vy-=19*dt
      p.a+=dt*6
    }
    const g=s.glider
    if(!trailHistory.length || g.x-trailHistory[0].x>.22) {
      if(trailHistory.length>=40) trailHistory.pop()
      trailHistory.unshift({x:g.x,y:g.y,pitch:g.pitch})
    }
  }
  function landscape(s,t) {
    const dist=s.distance
    const transit=s.time<2.5 ? 1 : smooth(((s.time+2.5)%36)/5)
    const destination=Math.floor((s.time+2.5)/36)%4
    const origin=(destination+3)%4
    for(let i=0;i<tint.length;i++)
      uniforms[tint[i]].value.lerpColors(seasons[origin][i],seasons[destination][i],transit)
    const influence=i=>(origin===i ? 1-transit : 0)+(destination===i ? transit : 0)
    const sunset=influence(0), night=influence(1), copper=influence(2), north=influence(3)
    uniforms.clock.value=t
    uniforms.aurora.value=north
    uniforms.moonY.value=.5+(29+night*2)/84
    crescent(width*.25,29+night*2,-97,1.06,1.06,1,-.28)
    // Repeat complete sheets at their own speeds, with 2 mm relief at each cut.
    for (let layer=0;layer<3;layer++) {
      const offset=(dist*[.085,.21,1.31][layer])%80
      const y=[5,-5,-38][layer], z=[-85,-55,26][layer]
      for(let j=-1;j<3;j++) {
        const x=j*80-offset
        if(Math.abs(x)<width/2+41) mountains[layer](x,y,z)
      }
    }
    for(let j=-2;j<=4;j++){
      const x=j*23-13-(dist*.21)%46
      if(Math.abs(x)>width/2+12) continue
      const h=1.11-(j&1)*.42
      if(sunset+copper>.005) {
        const foot=-5+ridgeHeight(x+dist*.21)
        const y=foot+10.6*h-(1-sunset-copper)*18
        tower(x,y,-59,h,h,1)
        sail(x,y,-57,h,h,1,t*.34+PI*.24+j,dark)
      }
      if(night>.005) fort(x+6,-6+ridgeHeight(x+6+dist*.21)-13*(1-night),-58,1.34,1.34)
      if (copper>.005 && !(j&1)) {
        const base=-8+ridgeHeight(x+7+dist*.21)-24*(1-copper)
        city(x+7,base,-64)
        gear(x+7,base+14,-60,1.95,1.95,1,t*.42)
      }
    }
    for(let j=-2;j<=4;j++) {
      const x=3+j*50-(dist*.46)%50
      if (Math.abs(x)>width/2+32) continue
      const y=-16
      bank(x,y,-28)
      bank(x,y,-30,-1,1)
      viaduct(x,y+.5,-25)
      fort(x+11,y+1.4,-24,.89+night*.72,.89+night*.72)
      if (night>.01) fort(x-12,y+1,-24,1+night,1+night)
      for(let i=0;i<14;i++) {
        const u=i%7, sign=i<7?-1:1, off=sign*(12+u*2.12)
        const h=(.5+.22*cos(i*7.4)+u*.068)*(1+north*.91)
        fir(x+off,y+1+u*.55,-31,h,h,1,0,faded)
      }
    }
    for(let j=-3;j<7;j++){
      const x=j*17-7-(dist*.73)%34
      if(Math.abs(x)<width/2+11) {
        const scale=.64+.26*sin(j*4+1)
        fir(x,-39,-12,scale*1.36,scale*1.36,1,0,faded)
        fir(x+3,-38,-14,scale,scale,1,0,faded)
      }
    }
    for(let i=-1;i<32;i++){
      const x=-width/2+i*3.3-(dist*1.31)%6.6
      const h=.55+.21*cos(i*PI)+.105*sin(i*2)
      if(h>.3 && x<width/2+3) fir(x,-40.6,27,h,h,1,0,dark)
    }
  }
  function aircraft(s,t) {
    const g=s.glider, blink=s.invulnTimer>0 && sin(t*30)>.2
    const body=blink ? dim : white
    matrix.copy(plane(left,g.y,7,1.28,1.28,1.28,g.pitch,body,null,.39+g.roll*.68,.72))
    gear(-.19,-.02,1.26,.78,.78,1,t*2.7,body,matrix)
    gear(-1.32,-.12,1.25,.49,.49,1,-t*4.29,body,matrix)
    screw(3.81,0,0,1,1,1,s.time===0?t*16:g.propAngle,body,matrix,0,PI/2)
    heartTint.setScalar(.39+s.windup*.67+warm+.09*sin(t*6))
    motor(1.27,.12,1.55,1,1,.11,0,heartTint,matrix)
    for(const sign of [-1,1]){
      let x=left-1.85+sign*1.07, y=g.y+sign*.66-1.9*sin(g.pitch)
      for(let i=1;i<=40;i++){
        const f=i/40, p=trailHistory[i]
        const X=left-1.85+sign*1.07+(p ? p.x-g.x : -i*.225)
        const Y=(p?.y??g.y)+sign*(.66+f*1.4)-1.9*sin(p?.pitch??g.pitch)+
          sin(f*7-t*4+sign)*f*.62
        const a=Math.atan2(y-Y,x-X)
        wakeTint.setScalar((1-f)*(.78+warm)+.03)
        trail((x+X)/2,(y+Y)/2,4,Math.hypot(X-x,Y-y)+.05,(1-f)*1.3+.16,1,a,wakeTint)
        if((i+sign+Math.floor(t*13))%6===0) sparks(X,Y+sin(i+t*3)*.46,4.2,.49,.47,1,a+1,gold)
        x=X
        y=Y
      }
    }
  }
  function draw(s,t) {
    for(const m of pools) m.count=0
    camera.position.x=shake*cos(t*66)
    camera.position.y=shake*sin(t*85)
    landscape(s,t)
    const offset=left-s.distance
    for(const o of s.obstacles) {
      const x=o.x+offset
      if(o.smashed || Math.abs(x)>width/2+9) continue
      const w=o.w/8
      gantry(x,o.passMaxY,0,w,1)
      rock(x,o.passMinY,0,w,1)
      if (o.kind==='windmill_blade') sail(x,o.passMinY-5.7,2.8,.74,.74,1,-t*1.3,dark)
      if (o.kind==='breakable_gate') {
        viaduct(x,o.passMaxY+2.1,1.45,o.w*.055,.29,1,0,dark)
        gear(x,o.passMinY-3,2.6,2.3,2.3,1,t)
      }
      if (o.kind==='ceiling_beam') gear(x,o.passMaxY+6,2.31,3,3,1,t*.49)
    }
    for(const r of s.ringsList){
      const x=r.x+offset, special=r.kind==='fever'
      if(r.collected || Math.abs(x)>width/2+r.r+2) continue
      const k=r.r*(1+.025*sin(t*3+r.id))
      hoop(x,r.y,1,k*.88,k,3,0,special?fever:white,null,0,.19*cos(t+r.id))
      if(special) gear(x,r.y,1.5,1.58,1.58,1,t*2,gold)
      for(let i=0;i<6;i++) {
        const f=i/6
        sparks(x-f*3-1,r.y+sin(t*2+i*4.72)*.82,1.2,.56,.44,1,-1.32,gold)
      }
    }
    aircraft(s,t)
    for(const p of particles) if(p.ttl>0) {
      const k=clamp(p.ttl*3)
      sparks(p.x+offset,p.y,14,k*(p.wood?1.9:1),k*(p.wood?2:.86),1,p.a,p.wood?ash:gold)
    }
    for(const m of pools) {
      m.visible=m.count>0
      m.instanceMatrix.needsUpdate=true
      m.instanceColor.needsUpdate=true
    }
    renderer.info.reset()
    bloom.strength=.39+.19*warm
    composer.render(0)
  }
  return {
    draw,resize,update,burst,
    metrics:()=>({calls:renderer.info.render.calls,triangles:renderer.info.render.triangles}),
    reset(){
      trailHistory.length=0
      for(const p of particles) p.ttl=0
      shake=warm=0
    },
    destroy(){
      for(const m of pools) { m.geometry.dispose(); m.dispose() }
      sky.geometry.dispose()
      sky.material.dispose()
      material.dispose()
      map.dispose()
      for(const pass of passes) pass.dispose()
      composer.dispose()
      renderer.dispose()
    }
  }
}


function soundtrack() {
  let ctx,duck,muted=false
  const Audio = window.AudioContext || window.webkitAudioContext
  const host = {document, navigator, AudioContext:function() {
    ctx=new Audio()
    duck=ctx.createGain()
    duck.connect(ctx.destination)
    return ctx
  }}
  const foley=createBirchFoley(host)
  function note(hz,delay=0) {
    if(muted || ctx?.state!=='running') return
    const t=ctx.currentTime+delay
    for(const [factor,volume,duration] of [[1,.16,.56],[3.99,.041,.17],[6.11,.016,.07]]) {
      const source=ctx.createOscillator(), gain=ctx.createGain()
      source.frequency.value=hz*factor
      gain.gain.setValueAtTime(0,t)
      gain.gain.linearRampToValueAtTime(volume,t+.006)
      gain.gain.exponentialRampToValueAtTime(.0001,t+duration)
      source.connect(gain).connect(duck)
      source.start(t)
      source.stop(t+duration+.02)
      source.onended=()=>{ source.disconnect(); gain.disconnect() }
    }
  }
  return {
    unlock(){ if(Audio) foley.unlock() },
    toggleMute(){
      muted=!muted
      foley.setMuted(muted)
      if(duck && ctx && ctx.state!=='closed') duck.gain.setTargetAtTime(muted?0:1,ctx.currentTime,.01)
      return muted
    },
    isMuted:()=>muted,
    play(s) {
      if(muted || !ctx) return
      foley.gearTick(s.holding && s.alive ? 35 : 0,8)
      for(const e of s.events) {
        if(e.type==='ring' || e.type==='fever_ring') {
          const index=(s.streak+9)%10
          note(392*2**(([0,2,4,7,9][index%5]+(index>=5?12:0))/12))
          if(e.type==='fever_ring') { note(784,.064); note(1174.66,.135) }
        }
        if(e.type==='chapter' || e.type==='heal') foley.awakenChord()
        if(e.type==='graze') foley.slideWood(.51)
        if(e.type==='hit' || e.type==='smash') {
          const t=ctx.currentTime
          duck.gain.cancelScheduledValues(t)
          duck.gain.setTargetAtTime(.12,t,.009)
          duck.gain.setTargetAtTime(1,t+.14,.2)
          foley.popFromSheet(e.type==='hit'?3.7:1.2)
        }
        if(e.type==='gameover') foley.seatMortise(3,1)
      }
    },
    destroy(){ foley.setMuted(true); duck?.disconnect(); ctx?.close().catch(()=>{}) }
  }
}

function inlays(frame,sound) {
  const hud=document.createElement('div')
  hud.style.cssText='position:absolute;inset:0;z-index:4;pointer-events:none;user-select:none'
  frame.append(hud)
  const keyPath='M-4 13V4C-14 7-19-8-10-12Q-5-15 0-9Q5-15 10-12C19-8 14 7 4 4V13ZM-10-5a3 3 0 1 0 6 0a3 3 0 1 0-6 0M4-5a3 3 0 1 0 6 0a3 3 0 1 0-6 0'
  hud.innerHTML=`
    <svg viewBox="0 0 90 40" style="position:absolute;top:max(2.6%,env(safe-area-inset-top));left:4%;width:min(24%,11.5dvh)">
      <path d="M9 14H81" stroke="#e2a467" stroke-width="1.2"/>
      ${[20,45,70].map(x=>`<path data-life transform="translate(${x} 15)" d="M0 8C-19-5-5-12 0-6C5-12 19-5 0 8" stroke="#f7c784" stroke-width="1.4"/>`).join('')}
      ${[21,33,45,57,69].map(x=>`<circle data-streak cx="${x}" cy="31" r="2.7" fill="#39211c" stroke="#c88d55" stroke-width="1"/>`).join('')}
    </svg>
    <button type="button" data-mute aria-label="Toggle sound">
      <svg viewBox="0 0 38 38" style="width:100%;height:100%">
        <circle cx="19" cy="20" r="16.5" fill="#482614" stroke="#2d150b" stroke-width="1.5"/>
        <circle cx="19" cy="19" r="15.5" fill="url(#birch5)" stroke="#5c311b" stroke-width="1.4"/>
        <path d="M11 16.5h4l5-4.2v13.4l-5-4.2h-4z" fill="#633219" stroke="#3c1b0c" stroke-width="1.2" stroke-linejoin="round"/>
        <path class="waves" d="M23 15q3.3 4 0 8M26 12.2q5.5 6.8 0 13.6" fill="none" stroke="#5b2c15" stroke-width="1.7" stroke-linecap="round"/>
        <path class="slash" d="M22.5 15.5l6.5 7M29 15.5l-6.5 7" fill="none" stroke="#6b2816" stroke-width="1.9" stroke-linecap="round"/>
      </svg>
    </button>
    <svg viewBox="-35 -35 70 70" style="position:absolute;right:4%;bottom:max(3%,env(safe-area-inset-bottom));width:min(22%,10dvh);filter:drop-shadow(1px 5px 5px #1c0e0dcc)">
      <defs>
        <linearGradient id="birch5" x2=".3" y2="1">
          <stop stop-color="#ffe7b9"/><stop offset=".44" stop-color="#ddae7b"/><stop offset="1" stop-color="#9d6343"/>
        </linearGradient>
        <pattern id="fiber5" width="34" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-18)">
          <path d="M0 2Q17 .4 34 2M0 4L34 4M0 6Q17 4 34 6" stroke="#633518" stroke-width=".34" opacity=".35" fill="none"/>
        </pattern>
      </defs>
      <circle r="32" cy="1" fill="#8d5b36" stroke="#381a11" stroke-width="1.7"/>
      <circle r="29" fill="#482614"/>
      <circle data-spring r="28" fill="none" stroke="#ffcd6a" stroke-width="2.7" transform="rotate(-90)" pathLength="100"/>
      <circle r="25" fill="url(#birch5)" stroke="#311c13" stroke-width="1.3"/>
      <circle r="24" fill="url(#fiber5)"/>
      <path data-key d="${keyPath}" stroke="#441d0f" stroke-width="1.7" fill="#96582b" fill-rule="evenodd"/>
    </svg>
    <div data-end style="display:none;position:absolute;inset:0;place-items:center;background:#160b144d;backdrop-filter:blur(3px)">
      <svg viewBox="0 0 240 240" style="width:min(78%,45dvh);filter:drop-shadow(0 9px 10px #1b0e14aa)">
        <rect x="8" y="15" width="224" height="160" rx="25" fill="#452415"/>
        <rect x="8" y="8" width="224" height="160" rx="25" fill="url(#birch5)" stroke="#4e2817" stroke-width="3"/>
        <rect x="10" y="10" width="220" height="156" rx="24" fill="url(#fiber5)"/>
        <path data-best d="M120 19l6 12 14 2-10 10 2 14-12-7-12 7 2-14-10-10 14-2Z" stroke="#68371c" stroke-width="2"/>
        ${Array.from({length:12},(_,i)=>`<circle data-pip cx="${37.5+15*i}" cy="77" r="5.4" fill="#68371c" stroke-width="3"/>`).join('')}
        <path d="M36 102H204" stroke="#532b16" stroke-width="8" stroke-linecap="round"/>
        <path data-range d="M36 102H204" stroke="#ffd77d" stroke-width="4" pathLength="100"/>
        <circle cx="120" cy="166" r="48" stroke="#3b1f12" stroke-width="4" fill="#7e4524"/>
        <circle cx="120" cy="162" r="45" stroke="#5f331d" stroke-width="2" fill="url(#birch5)"/>
        <circle cx="120" cy="162" r="44" fill="url(#fiber5)"/>
        <path d="M141 143a29 29 0 1 1-31-8" stroke="#5d2c19" stroke-width="5" fill="none" stroke-linecap="round"/>
        <path d="M105 126L120 133 106 144Z" fill="#5d2c19"/>
        <path d="${keyPath}" fill-rule="evenodd" fill="#64351d" transform="translate(120 163) rotate(38) scale(1.14)"/>
      </svg>
    </div>`
  const first=k=>hud.querySelector('[data-'+k+']')
  const key=first('key'), spring=first('spring'), end=first('end'), muteBtn=first('mute')
  const lives=hud.querySelectorAll('[data-life]')
  const streaks=hud.querySelectorAll('[data-streak]')
  muteBtn.addEventListener('pointerdown',e=>{e.stopPropagation()})
  muteBtn.addEventListener('click',e=>{e.stopPropagation();sound.unlock();muteBtn.classList.toggle('off',sound.toggleMute())})
  let previous=-1, best=-1, angle=41, lastStreak=-1, lastFever=false
  return (s,dt)=>{
    if(s.holding && s.alive) angle=(angle+dt*147)%360
    key.setAttribute('transform','rotate('+angle+')')
    spring.setAttribute('stroke-dasharray',(s.windup*100)+' 100')
    const feverNow=s.feverTimer>0
    if(s.streak!==lastStreak || feverNow!==lastFever) {
      lastStreak=s.streak; lastFever=feverNow
      const mod=s.streak>0 && s.streak%5===0 ? 5 : s.streak%5
      streaks.forEach((p,i)=>p.setAttribute('fill',feverNow?'#ffe89a':i<mod?'#ffc66d':'#39211c'))
    }
    if(previous===s.lives) return
    previous=s.lives
    lives.forEach((l,i)=>l.setAttribute('fill',s.lives>i?'#ffc66d':'#39211c'))
    end.style.display=s.alive?'none':'grid'
    if(!s.alive) {
      first('best').setAttribute('fill',s.score>=best?'#ffe18a':'#a56c42')
      best=Math.max(s.score,best)
      first('range').setAttribute('stroke-dasharray',Math.min(100,s.distance/5.2)+' 100')
      hud.querySelectorAll('[data-pip]').forEach((p,i)=>p.setAttribute('stroke',s.rings>i?'#ffe481':'#986137'))
    }
  }
}

export function mountGlider(rootEl,opts={}) {
  const frame=document.createElement('div'), canvas=document.createElement('canvas')
  frame.style.cssText='position:relative;height:100dvh;overflow:hidden;touch-action:none;user-select:none;cursor:pointer;margin:auto;isolation:isolate'
  canvas.style.cssText='display:block;width:100%;height:100%'
  frame.append(canvas)
  rootEl.append(frame)
  const view=theatre(canvas), sound=soundtrack(), hud=opts.canvasOnly ? ()=>{} : inlays(frame,sound)
  const events=new AbortController(), keys=new Set(), pointers=new Set()
  const listen=(el,name,fn)=>el.addEventListener(name,fn,{signal:events.signal})
  let s=createSim(opts.initialSeed??1), running=false, pausedForTest=false, holding=false
  let destroyed=false, raf=0, last=performance.now(), carry=0, clock=0
  function render(dt=0) { view.draw(s,clock); hud(s,dt) }
  function resize(){
    frame.style.width=innerWidth>innerHeight?'min(100vw,60dvh)':'100vw'
    view.resize(frame.clientWidth,frame.clientHeight)
    render()
  }
  function restart(seed=1) {
    s=createSim(seed)
    holding=false
    keys.clear()
    pointers.clear()
    carry=clock=0
    view.reset()
    render()
  }
  function advance(seconds) {
    carry+=seconds
    while(carry+1e-10>=FIXED_DT && s.alive) {
      stepSim(s,holding)
      sound.play(s)
      view.update(s,FIXED_DT)
      carry-=FIXED_DT
      clock+=FIXED_DT
    }
    if(!s.alive) carry=0
  }
  function loop(now) {
    const dt=Math.min(.075,(now-last)/1000)
    last=now
    if(!pausedForTest && !document.hidden && s.alive) {
      if(running) advance(dt)
      else clock+=dt
      render(dt)
    }
    raf=requestAnimationFrame(loop)
  }
  function begin(){
    sound.unlock()
    if(!s.alive) restart(s.seed+1)
    running=true
    holding=true
  }
  const release=()=>{ holding=keys.size+pointers.size>0 }
  listen(frame,'pointerdown',e=>{
    e.preventDefault()
    frame.setPointerCapture(e.pointerId)
    begin()
    pointers.add(e.pointerId)
  })
  for(const event of ['pointerup','pointercancel','lostpointercapture']) listen(frame,event,e=>{
    pointers.delete(e.pointerId)
    release()
  })
  listen(window,'keydown',e=>{
    if(e.code!=='Space' && e.code!=='ArrowUp') return
    e.preventDefault()
    if(!e.repeat) { begin(); keys.add(e.code) }
  })
  listen(window,'keyup',e=>{ if(keys.delete(e.code)) release() })
  listen(window,'blur',()=>{ pointers.clear(); keys.clear(); release() })
  listen(window,'resize',resize)
  function destroy() {
    if(destroyed) return
    destroyed=true
    cancelAnimationFrame(raf)
    events.abort()
    sound.destroy()
    view.destroy()
    frame.remove()
    if(window.__GLIDER_TEST__===hook) delete window.__GLIDER_TEST__
  }
  const hook=window.__GLIDER_TEST__={
    version:VERSION_ID,
    state:()=>structuredClone({...s,holding,pausedForTest,drawCalls:view.metrics().calls,triangles:view.metrics().triangles}),
    metrics:view.metrics,
    setHolding(flag){ pausedForTest=true; holding=!!flag },
    stepFrames(n,dt=1/60){
      pausedForTest=true
      if(Number.isFinite(n*dt) && n>0 && dt>0) advance(Math.floor(n)*dt)
      render(n*dt)
    },
    restart(seed=1){ pausedForTest=true; restart(seed) },
    triggerStressBurst(count=200){ view.burst(count,s.distance,s.glider.y,true); render() },
    destroy
  }
  resize()
  raf=requestAnimationFrame(loop)
  return {destroy}
}



