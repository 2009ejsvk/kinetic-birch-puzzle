// Millimetres. Rings are closed explicitly, including internal cut lines.
export const THICKNESS = 2, PI = Math.PI, TAU = PI*2
export const polar = (r,t,x=0,y=0) => [x+r*Math.cos(t),y+r*Math.sin(t)]
export const arc = (r,start,end,n,x=0,y=0) =>
  Array.from({length:n+1},(_,i)=>polar(r,start+(end-start)*i/n,x,y))
export const circle = (r,x=0,y=0,n=64) => arc(r,0,TAU,n,x,y).slice(0,-1)
export const move = (ring,x,y,t=0) => ring.map(([a,b])=>[x+a*Math.cos(t)-b*Math.sin(t),y+a*Math.sin(t)+b*Math.cos(t)])
export const rect = (w,h,x=0,y=0) => [[x-w/2,y-h/2],[x+w/2,y-h/2],[x+w/2,y+h/2],[x-w/2,y+h/2]]
export function rounded(w,h,r,x=0,y=0){
  return [[1,1],[-1,1],[-1,-1],[1,-1]].flatMap(([i,j],k)=>
    arc(r,k*PI/2,(k+1)*PI/2,7,x+i*(w/2-r),y+j*(h/2-r)))
}
export function sector(r,R,a,b){
  return [...arc(R,a,b,18),...arc(r,b,a,18)]
}
export const repeat = (n,f)=>Array.from({length:n},(_,i)=>f(TAU*i/n,i))
function close(points){
  const p=points.filter(([x,y],i)=>!i||Math.hypot(x-points[i-1][0],y-points[i-1][1])>1e-7)
  if(Math.hypot(p[0][0]-p.at(-1)[0],p[0][1]-p.at(-1)[1])<1e-7)p.pop()
  return [...p,p[0]]
}
export const shape=(outer,holes=[])=>({outer:close(outer),holes:holes.map(close)})
export function bounds({outer}){
  const x=outer.map(p=>p[0]), y=outer.map(p=>p[1])
  const l=Math.min(...x),r=Math.max(...x),b=Math.min(...y),t=Math.max(...y)
  return {w:r-l,h:t-b,cx:(l+r)/2,cy:(t+b)/2}
}
export const dBore = r=>arc(r,Math.acos(.65),TAU-Math.acos(.65),56)
// 25 degree involutes. Relief below the base circle clears the mating tip
// on the small pinions. Internal teeth grow wider towards the outer rim.
function teeth(n,m,phase,internal=false){
  const p=n*m/2, sign=internal?-1:1, base=p*Math.cos(25*PI/180)
  const root=p-sign*1.08*m, tip=p+sign*.86*m
  const inv=r=>{const a=Math.acos(Math.min(1,base/r));return Math.tan(a)-a}
  const half=r=>PI/(2*n)+sign*(inv(p)-inv(r))-.06/p
  const start=Math.max(root,base)
  return repeat(n,t=>{
    const c=t+phase, flank=Array.from({length:11},(_,i)=>start+(tip-start)*i/10)
    const foot=half(start)-(start-root)*.24/p
    return [polar(root,c-PI/n),polar(root,c-foot),
      ...flank.map(r=>polar(r,c-half(r))),
      ...arc(tip,c-half(tip),c+half(tip),4).slice(1,-1),
      ...flank.reverse().map(r=>polar(r,c+half(r))),
      polar(root,c+foot)]
  }).flat()
}
export function gear(n,m,bore,phase=0,pin=false){
  const hub=n>=16?6:4.1, rim=n*m/2-m*1.08-1.65, spokes=n===16?8:n>=16?6:4
  const holes=[bore]
  if(rim>hub+1)holes.push(...repeat(spokes,t=>sector(hub,rim,t+.27,t+TAU/spokes-.27)))
  if(pin)holes.push(circle(1.24,6,0))
  return shape(teeth(n,m,phase),holes)
}
export const internalGear=(n,m,r)=>shape(circle(r,0,0,192),[teeth(n,m,0,true)])
// Sampling the same cubic curves for cutters, face triangulation and the fret.
export function curve(start,...segments){
  const path=[start]
  for(const seg of segments){
    if(seg.length===2){path.push(seg); continue}
    const [x,y]=path.at(-1),[a,b,c,d,e,f]=seg
    for(let i=1;i<=20;i++){
      const t=i/20,u=1-t
      path.push([x*u**3+3*a*t*u*u+3*c*t*t*u+e*t**3,y*u**3+3*b*t*u*u+3*d*t*t*u+f*t**3])
    }
  }
  return path
}
export const tabs=[[-5,0],[-5,-2],[-1,-2],[-1,0],[1,0],[1,-2],[4,-2],[4,0]]
export const sockets=()=>[rect(4.14,2.14,-3),rect(3.14,2.14,2.5)]
export function wing(side){
  const outline=curve(...[...tabs].reverse(),[-5,0],[-2,19,20,32,49,40],
    [55,43,56,40,51,35],[44,28],[55,34,55,29,39,20],
    [52,25,46,17,33,13],[44,15,38,9,26,7],[34,7,28,2,19,2],[13,.3,10,.2,7,0])
  const slits=[
    curve([4,8],[13,22,31,31,49,39],[31,29,22,22,14,14],[8,7,6,6,4,8]),
    curve([13,9],[18,16,29,22,44,28],[26,17,21,12,13,9]),
    curve([14,6],[23,12,31,15,39,18],[31,13,22,8,14,6]),
    curve([10,2.4],[15,4.7,20,5.3,24,6.3],[19,4,16,2.5,10,2.4]),
    circle(1.35,1,4)]
  const flip=r=>r.map(([x,y])=>[x*side,y])
  return shape(flip(outline),slits.map(flip))
}
export function yoke(){
  return shape(curve([-4,49],[-3,12],[-3,5,-11,8,-12,3],[-12,-3],[-11,-9,11,-9,12,-3],[12,3],[11,8,3,5,3,12],[4,49]),
    [rounded(18,3,1.45),rounded(2.3,29,1.1,0,26),circle(1.2,0,45)])
}
export function finial(){
  const leaf=curve([5,0],[12,1,21,10,22,20],[12,18,6,16,4,11],[4,17,1,21,0,24])
  const slot=curve([6,5],[7,10,12,15,19,17],[16,10,10,6,6,5])
  const reflect=r=>r.map(([x,y])=>[-x,y]).reverse()
  return shape([...tabs,...leaf,...reflect(leaf)],[slot,reflect(slot),rounded(2.5,10,1.2,0,12)])
}
export function rib(side){
  const outer=curve(...tabs,[10,0],[10,10,5,13,7,27],[7,41,12,45,10,57],
    [2,57],[2,59],[-2,59],[-2,57],[-5,57],[-4.6,42],[-4.6,20],[-5,9,-5,9,-5,0])
  const panes=[curve([1,4],[-3,9,-2.4,14,-2.4,24],[-2.4,39],[-2,45,0,47,1,48],
    [3,44,4,42,4,35],[4,21],[4,13,5,9,1,4]),
    curve([6,4],[8,4],[7,10,6,10,5.8,13]),circle(2.25,2,52),
    curve([6,42],[8,46,9,50,8,54],[6,54])]
  const mirror=r=>r.map(([x,y])=>[x*side,y])
  return shape(mirror(outer),panes.map(mirror))
}
export function crown(){
  return shape(circle(54,0,0,144),[circle(41,0,0,144),rect(4.2,2.2,-47),rect(4.2,2.2,47),
    ...repeat(16,t=>sector(44,50.7,t+.07,t+PI/8-.07)),...repeat(16,(t,i)=>circle(i%2?1:1.6,47*Math.cos(t),47*Math.sin(t))).filter((_,i)=>i%8)])
}
export function armillary(){
  const moon=curve([3,30.8],[10,27,8,18,1,17],[-7,16,-10,24,-5,28],[-6,24,-2,21,2,23],[5,25,4,29,1,31])
  // The crescent hangs from the inside of the ring.
  const gap=[...arc(13,-PI/2,Math.acos(3/13),45,0,19),...moon,
    ...arc(13,Math.acos(1/13),3*PI/2,76,0,19).slice(0,-1)]
  const shrink=r=>r.map(([x,y])=>[x*.84,y*.84])
  return shape([...tabs,[5,0],[5,2.5],...shrink(arc(16.5,-Math.acos(5/16.5),TAU-PI+Math.acos(5/16.5),110,0,19)),[-5,2.5]], [shrink(gap)])
}
export function carrier(){
  const a=Math.acos(-7/14.25)
  return shape([...arc(7,PI/2,1.5*PI,36),...arc(14.25,-a,a,110,26)],
    [circle(3.87),rounded(5,3,1.4,8),circle(12.13,26,0,128)])
}
export const pathData=({outer,holes})=>[outer,...holes].map(r=>'M'+r.slice(0,-1).map(([x,y])=>x+','+(-y)).join('L')+'Z').join('')

// A rotation has to preserve every closed loop, including cutouts and
// off-axis pins. Cyclic shifts of a ring's first vertex are immaterial.
export function symmetry(profile){
  function signature(turn){
    const rotate=([x,y])=>turn===1?[-y,x]:turn===2?[-x,-y]:[x,y]
    return [profile.outer,...profile.holes].map(r=>{
      const vertices=r.slice(0,-1).map(v=>rotate(v).map(n=>Math.round(n*1e6)).join(','))
      const first=vertices.indexOf(vertices.reduce((a,b)=>a<b?a:b))
      return [...vertices.slice(first),...vertices.slice(0,first)].join('|')
    }).sort().join('/')
  }
  const original=signature(0)
  return signature(1)===original?4:signature(2)===original?2:1
}

