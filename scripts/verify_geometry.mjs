import {strict as assert} from 'node:assert'
import {writeFileSync,mkdirSync,readFileSync} from 'node:fs'
import {Box3,Vector3,ShapeUtils,Vector2,Matrix4} from 'three'
import {stage,sheetPath} from '../src/cad/stages.js'
import {THICKNESS,pathData} from '../src/cad/shapes.js'
import {extrude} from '../src/cad/extrude.js'
const eps=1e-7,issues=[]
function check(ok,msg){if(!ok)issues.push(msg)}
const rings=p=>[p.outer,...p.holes]
const edges=r=>r.slice(1).map((b,i)=>[r[i],b])
const cross=([x,y],[a,b],[c,d])=>(a-x)*(d-y)-(b-y)*(c-x)
function intersects(a,b,c,d){
  return cross(a,b,c)*cross(a,b,d)<-eps && cross(c,d,a)*cross(c,d,b)<-eps
}
function inside([x,y],r){
  let odd=false
  for(let i=1;i<r.length;i++){
    const [a,b]=r[i-1],[c,d]=r[i]
    if(Math.abs(cross([a,b],[c,d],[x,y]))<eps && (x-a)*(x-c)+(y-b)*(y-d)<eps)return false
    if((b>y)!=(d>y)&&x<(c-a)*(y-b)/(d-b)+a)odd=!odd
  }
  return odd
}
const solid=(p,s)=>inside(p,s.outer)&&!s.holes.some(r=>inside(p,r))
const crossing=(r,s)=>edges(r).some(a=>edges(s).some(b=>intersects(...a,...b)))
function valid(p,key){
  for(const [i,r] of rings(p).entries()){
    assert.deepEqual(r[0],r.at(-1))
    const e=edges(r)
    check(Math.abs(ShapeUtils.area(r.map(a=>new Vector2(...a))))>.001,key+' area '+i)
    check(e.every(([[a,b],[c,d]])=>Math.hypot(c-a,d-b)>eps),key+' edge '+i)
    check(!e.some((a,j)=>e.some((b,k)=>k>j+1&&intersects(...a,...b))),key+' self intersection '+i)
    if(i)check(inside(r[0],p.outer),key+' hole outside '+i)
    for(let j=0;j<i;j++){
      const other=rings(p)[j]
      check(!crossing(r,other)&&(!j||(!inside(r[0],other)&&!inside(other[0],r))),key+' crossing '+i+' / '+j)
    }
  }
}
const readOnly=process.argv.includes('--check')
import {placed,collision,seated,obstruction,approach,liftDistance} from '../src/cad/clearance.js'
const pos=m=>new Vector3().setFromMatrixPosition(m)
const point=(m,x=0,y=0,z=0)=>new Vector3(x,y,z).applyMatrix4(m)
const near=(a,b,label)=>assert.ok(Math.abs(a-b)<1e-6,label+' '+a+' != '+b)
const angles=Array.from({length:24},(_,i)=>Math.PI*i/12)
function mechanics(s,a){
  const get=k=>s.solids.find(o=>o.name===k)
  const mat=k=>get(k).pose(a)
  const center=k=>pos(mat(k))
  const local=(k,p)=>p.clone().applyMatrix4(mat(k).clone().invert())
  const rotation=k=>Math.atan2(mat(k).elements[1],mat(k).elements[0])
  const flatAngle=k=>Math.atan2(-mat(k).elements[2],mat(k).elements[0])
  const phase=(actual,expected,key)=>near(Math.cos(actual-expected),1,key)
  function keyed(shaft,part){
    const bore=get(part).profile.holes[0]
    const r=Math.max(...bore.map(v=>Math.hypot(...v)))
    assert.ok(Math.min(...bore.map(v=>Math.hypot(...v)))<r-.1||bore.length===5||
      Math.hypot((bore[0][0]+bore.at(-2)[0])/2,(bore[0][1]+bore.at(-2)[1])/2)<r*.8,part+' key')
    const offset=local(shaft,center(part))
    near(Math.hypot(offset.x,offset.y),0,shaft+' axis')
    assert.ok(Math.abs(offset.z)+1<=get(shaft).length/2+eps,shaft+' engagement')
  }
  for(const {a:u,b:v,distance,m,n,k,internal} of s.pairs){
    near(distance,(n+(internal?-k:k))*m/2,'pitch')
    near(center(u).distanceTo(center(v)),distance,u+' / '+v)
    for(const [name,count] of [[u,n],[v,k]]){
      const cut=get(name).profile
      const teeth=internal&&name===u?cut.holes[0]:cut.outer
      const radii=teeth.slice(0,-1).map(x=>Math.hypot(...x))
      const pitch=m*count/2
      assert.equal(radii.filter((r,i)=>r>pitch&&radii[(i+1)%radii.length]<=pitch).length,count,name+' teeth')
    }
  }
  if(s.id===1){
    phase(rotation('pinion'),-16/10*a,'drive')
    phase(rotation('reverse1'),-rotation('reverse-1'),'opposition')
    for(const sign of [-1,1]){
      const shaft='shoulder'+sign
      keyed(shaft,'reverse'+sign)
      keyed(shaft,'hinge'+sign)
      phase(rotation(shaft),rotation('reverse'+sign),'shoulder')
      phase(rotation(sign===1?'wing-R':'P1'),rotation(shaft),'wing')
    }
    keyed('shoulder1','lever')
    phase(rotation('lever')+Math.PI/2,rotation('reverse1'),'lever')
    near(center('eccentric').z-center('pinion').z,THICKNESS,'flush eccentric')
    for(const k of ['eccentric','pinion']){
      keyed('cam-shaft',k)
      const p=local('cam-pin',point(mat(k),4.5))
      near(Math.hypot(p.x,p.y),0,'cam drive')
      assert.ok(Math.abs(p.z)+1<=get('cam-pin').length/2+eps)
    }
    for(const [pin,y] of [['cam-pin',0],['link-pin',37]]){
      const p=local(pin,point(mat('pushrod'),0,y))
      near(Math.hypot(p.x,p.y),0,pin+' linkage')
    }
  }else if(s.id===2){
    keyed('D-flat','crank')
    keyed('D-flat','P1')
    phase(rotation('crank'),rotation('D-flat'),'keyed crank')
    phase(rotation('P2'),-1.5*a,'driven pinion')
    for(const k of ['guide52','guide64','cam-pin']){
      const p=local('P3',center(k))
      const guide=k!=='cam-pin'
      assert.ok(inside([p.x,p.y],get('P3').profile.holes[guide?1:0]),k+' misses slot')
      assert.ok(Math.abs(p.z)+1<=get(k).length/2+eps)
      if(guide){
        near(p.x,0,k+' alignment')
        near(center(k).z-get(k).length/2,center('cheek1').z-1,'guide anchor')
      }else near(p.y,0,'cam follower')
    }
  }else{
    keyed('input','crank')
    keyed('input','input-wheel')
    keyed('square','crown-wheel')
    keyed('square','P3')
    const pinAxis=k=>new Vector3(0,0,1).transformDirection(mat(k))
    near(pinAxis('input-wheel').dot(pinAxis('crown-wheel')),0,'right angle')
    phase(rotation('input-wheel'),a-Math.PI/2,'pin wheel')
    phase(flatAngle('crown-wheel'),a-Math.PI/2+Math.PI/14,'crown')
    for(const [wheel,y] of [['input',-3],['crown',3]]){
      for(let i=0;i<14;i++){
        const peg=wheel+'-peg'+i,p=local(wheel+'-wheel',center(peg))
        near(Math.hypot(p.x,p.y),12,'peg pitch')
        assert.ok(Math.abs(p.z-y)<get(peg).length/2,'peg engagement')
      }
    }
    near(center('input-wheel').y-12,center('crown-wheel').y+3,'pitch Y')
    near(center('input-wheel').z-3,center('crown-wheel').z+12,'pitch Z')
    phase(flatAngle('P3'),a,'sun')
    const c=a*16/52
    phase(flatAngle('P4'),c,'Willis carrier')
    phase(flatAngle('P5'),c-(a-c)*16/10,'sun mesh')
    phase(flatAngle('P5')-c,-c*36/10,'ring mesh')
    phase(flatAngle('fixed-ring'),0,'stationary ring')
    near(point(mat('P4'),26,0,-4).distanceTo(center('P5')),0,'bearing')
    keyed('planet-key','P5')
    keyed('planet-key','socket-keyway')
    for(const s of [-1,1]){
      const pin='turret-pin'+s
      for(const plate of ['socket-keyway','planet-socket']){
        const p=local(plate,center(pin))
        assert.ok(Math.hypot(p.x,p.y)>5,pin+' off-axis')
        assert.ok(get(plate).profile.holes.some(h=>inside([p.x,p.y],h)),pin+' misses '+plate)
        assert.ok(Math.abs(p.z)+1<=get(pin).length/2+eps,pin+' depth in '+plate)
      }
      const twisted=mat('planet-socket').clone().multiply(new Matrix4().makeRotationZ(.05))
      assert.ok(collision(placed(get('planet-socket'),twisted),placed(get(pin),mat(pin))),pin+' fails torque lock')
    }
    for(const x of [-3,2.5]){
      const p=local('planet-socket',point(mat('P7'),x,-1))
      near(p.z,0,'mortise depth')
      assert.ok(get('planet-socket').profile.holes.some(h=>inside([p.x,p.y],h)),'mortise')
    }
  }
}
function sweep(s){
  const poses=s.id===3?[...angles,...angles.map(t=>t*52/16+.013)]:angles
  for(const a of poses){
    const all=s.solids.map(o=>placed(o,seated(o,a)))
    for(const [j,o] of all.entries())for(let k=0;k<j;k++)
      assert.ok(!collision(o,all[k]),'Stage '+s.id+' @ '+a+' '+o.o.name+' intersects '+all[k].o.name)
    mechanics(s,a)
  }
}
function insertions(s){
  for(const p of s.parts){
    // Maximal legal predecessor set includes every optional independent
    // branch (notably the crown). Smaller subsets only remove obstacles.
    const installed=new Set()
    for(const q of s.parts)if(q!==p&&q.requires.every(k=>installed.has(k)))installed.add(q.name)
    s.driveState.installed=installed
    const view=new Vector3(Math.sin(s.yaw)*Math.cos(s.elev),Math.sin(s.elev),Math.cos(s.yaw)*Math.cos(s.elev))
    for(const a of angles){
      const teeth=s.id===2&&p.name==='P1'?18:s.id===3&&p.name==='P5'?16:0
      const seat=teeth?Math.round(a*teeth/(2*Math.PI))*2*Math.PI/teeth:a
      p.turn=0
      assert.equal(obstruction(s,p,seat,installed),undefined,'insertion '+s.id+' '+p.name+' @ '+seat)
      if(a===0)for(let turn=0;turn<4;turn+=4/p.sym){
        p.turn=turn
        assert.ok(approach(s,p,seat,installed,view.clone().multiplyScalar(liftDistance)),p.name+' approach')
      }
    }
    p.turn=0
  }
  s.driveState.installed=null
}
assert.equal(THICKNESS,2)
if(!readOnly)mkdirSync('output/laser_sheets',{recursive:true})
for(let i=1;i<=3;i++){
  const s=stage(i),key='Stage '+i+' '
  assert.equal(s.parts.length,3*i-2)
  const [w,h]=s.sheet,paths=s.parts.map(sheetPath)
  for(const [j,p] of paths.entries()){
    check(p.outer.every(([x,y])=>x>0&&x<w&&y<0&&y>-h),key+'sheet bounds P'+(j+1))
    for(const q of paths.slice(0,j))check(!crossing(p.outer,q.outer)&&!inside(p.outer[0],q.outer)&&!inside(q.outer[0],p.outer),key+'sheet overlap P'+(j+1))
  }
  assert.deepEqual(s.parts.map(p=>p.sym),[[],[1],[1,1,1,1],[1,1,4,1,2,2,1]][i])
  for(const o of s.solids){
    valid(o.profile,key+o.name)
    const g=extrude(o.profile,o.length)
    assert.equal(g.groups[0].materialIndex,0)
    assert.equal(g.groups[1].materialIndex,1)
    if(!o.stock)assert.equal(g.boundingBox.max.z-g.boundingBox.min.z,2)
    g.dispose()
  }
  sweep(s)
  insertions(s)
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'mm" height="'+h+'mm" viewBox="0 0 '+w+' '+h+'" data-thickness-mm="2.0" fill="none" stroke="#000" stroke-width="0.01">\n'+paths.map((p,j)=>'<path id="P'+(j+1)+'" d="'+pathData(p)+'"/>').join('\n')+'\n</svg>\n'
  const file='output/laser_sheets/stage'+i+'.svg'
  if(!readOnly)writeFileSync(file,svg)
  const saved=readFileSync(file,'utf8')
  assert.equal(saved,svg,file+' stale')
  assert.ok(saved.includes('width="'+w+'mm" height="'+h+'mm"')&&saved.includes('data-thickness-mm="2.0"'))
  assert.deepEqual([...saved.matchAll(/ d="([^"]+)"/g)].map(m=>m[1]),paths.map(pathData))
  console.log(key+s.parts.length+' fret cuts, '+s.solids.length+' solids, pitch '+s.pairs[0].distance+'mm')
}
assert.deepEqual(issues,[])
console.log('PASS · CAD contours, thickness, 24 crank poses per stage, full carrier orbit, continuous insertions, keyed couplings, mesh pitch and SVG parity')
