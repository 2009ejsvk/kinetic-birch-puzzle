import {PI,TAU,circle,rect,rounded,arc,shape,move,repeat,sector,gear,internalGear,dBore,curve,wing,yoke,finial,rib,crown,carrier,armillary,sockets,bounds,symmetry} from './shapes.js'
import {Matrix4,Vector3} from 'three'

const T=(...p)=>new Matrix4().makeTranslation(...p)
const X=a=>new Matrix4().makeRotationX(a),Y=a=>new Matrix4().makeRotationY(a),Z=a=>new Matrix4().makeRotationZ(a)
const at=(x,y,z,a=0)=>T(x,y,z).multiply(Z(a))
const flat=(x,y,z,a=0)=>T(x,y,z).multiply(Y(a)).multiply(X(-PI/2))
const disk=(r,b)=>shape(circle(r),b?[circle(b)]:[])
const shoe=shape(rounded(13,5,.8),sockets())
const span=(r,l)=>shape([...arc(r,PI,TAU,24),...arc(r,0,PI,24,0,l)],[circle(1.6),circle(1.6,0,l)])
const pair=(a,b,m,n,k)=>({a,b,m,n,k,distance:m*(n+k)/2})

export function stage(id){
  const solids=[],parts=[],pairs=[]
  function add(name,profile,matrix,options={}){
    const item={name,profile,pose:typeof matrix==='function'?matrix:()=>matrix,...options}
    solids.push(item)
    return item
  }
  function part(profile,matrix,x,y,opts={}){
    const name='P'+(parts.length+1)
    const p=add(name,profile,matrix,{part:name,x,y,requires:[],step:0,sym:symmetry(profile),axis:[0,1,0],...opts})
    parts.push(p)
    return p
  }
  // Turned dowels are stock hardware. All laser-cut pieces use the default sheet gauge.
  function axle(name,r,length,matrix,part,profile= disk(r)){
    return add(name,profile,matrix,{length,part,stock:true})
  }
  const post=(name,r,y0,y1,x=0,z=0,part)=>axle(name,r,y1-y0,flat(x,(y0+y1)/2,z),part)
  const rod=(name,r,z0,z1,x,y)=>axle(name,r,z1-z0,at(x,y,(z1+z0)/2))
  const holes=(x,y,w,h)=>[-1,1].map(s=>rect(w,h,x*s,y))
  // A missing link leaves its driven train at the assembly datum.
  // The input can be indexed to the next mating tooth before engaging it.
  const driveState={installed:null,index:0}
  const has=k=>!driveState.installed||driveState.installed.has(k)
  const a2=a=>has('P1')?-1.5*(a-driveState.index):0
  function crank(x,y,z,s=1){
    const rot=a=>at(x,y,z,a+(id===2?0:2.22))
    const handle=span(4,16)
    handle.holes[0]=shape(move(dBore([0,2.12,2.9,1.92][id]),0,0,id===2?0:-2.22)).outer
    add('crank',handle,rot)
    axle('grip',1.52,12,a=>rot(a).multiply(T(0,16,s*5)))
    for(let i=1;i<=4;i++)add('handle'+i,disk(i===1||i===4?3.6:3.1,1.55),a=>rot(a).multiply(T(0,16,s*(2*i+.2))))
  }
  let sheet,focus,view,yaw,elev
  if(id<3){
    const bird=id===1,h=bird?23:49,w=bird?39:43,d=bird?10:12
    const gx=bird?-13.2:-17,px=bird?18:19,gy=bird?24:32
    const r=bird?2.1:2.8
    // A pair of pierced arch cheeks with keyed cross rails.
    const arch=[[-w,2],[-w,h],...arc(w,PI,0,90,0,h).map(([x,y])=>[x,h+(y-h)*(bird?.74:1)]),[w,2]]
    const cut=[...holes(w-4,10,2.15,6.2),...holes(w-4,h+1,2.15,4.2),
      circle(r+.12,gx,gy),circle(2.15,px,gy)]
    if(bird){
      cut.push(circle(1.54,8,48),circle(1.54,2,48),rounded(62,7,2,0,10),...[-1,1].map(s=>move(rounded(9,13,3),s*5.6,25)),
        ...[-1,1].map(s=>move(rounded(8,13,3),s*26,25)),rounded(33,6,2,0,40))
    }else {
      cut.push(rounded(68,10,3,0,12),...[-1,1].map(s=>move(rounded(11,20,3),s*7,32)),
        ...[-1,1].map(s=>move(rounded(10,20,3),s*29,32)),
        move(sector(6,37,PI/2+.11,PI-.11),0,h),circle(2,0,h),
        rounded(11,25,4,9,65),rounded(9,14,3,27,59),circle(1.1,19,52),circle(1.1,19,64))
    }
    const depth=bird?-11:-8
    for(const [i,z] of [depth-d,depth+d].entries())add('cheek'+i,shape(arch,cut),at(0,0,z))
    for(const s of [-1,1]){
      for(const [y,l] of [[10,6],[h+1,4]]){
        const a=d-1,b=d+1,q=l/2
        const edge=[[0,-q-2],[a,-q-2],[a,-q],[b,-q],[b,q],[a,q],[a,q+2],[0,q+2]]
        add('rail'+s+'-'+y,shape([...edge,...edge.slice(1,-1).reverse().map(([x,y])=>[-x,y])]),T(s*(w-4),y,depth).multiply(Y(PI/2)))
      }
    }
    const board=shape(rounded(2*w+13,2*d+22,5),[-d,d].map(z=>rect(2*w+.2,2.14,0,z)))
    add('plinth',board,flat(0,1,depth))
    for(const z of [-d,d])add('foot'+z,shape(rect(2*w,2)),at(0,1,depth+z))
    const drive=gear(bird?16:18,2.4,bird?dBore(2.12):dBore(2.9))
    const pinion=gear(bird?10:12,2.4,bird?dBore(2.1):circle(2.13),PI/(bird?10:12),!bird)
    if(bird){
      axle('main-shaft',2.05,37,a=>at(gx,gy,-4.5,a),null,shape(dBore(2.05)))
      axle('cam-shaft',2,32,a=>at(px,gy,-7,-1.6*a),null,shape(dBore(2)))
      pinion.holes=[pinion.holes[0],disk(1.55).outer.map(([x,y])=>[x+4.5,y])]
      add('drive',drive,a=>at(gx,gy,6,a))
      const pin=a=>at(px,gy,6,-1.6*a)
      add('pinion',pinion,pin)
      pairs.push(pair('drive','pinion',2.4,16,10))
      crank(gx,gy,12)
      for(const [i,x] of [gx,px].entries()){
        for(const [k,z] of [1,3,-23].entries())add('hub'+i+k,disk(5.5,2.17),at(x,gy,z))
      }
      add('eccentric',shape(circle(7.5),[dBore(2.1),circle(1.55,4.5)]),a=>pin(a).multiply(T(0,0,2)))
      axle('cam-pin',1.48,11,a=>pin(a).multiply(T(4.5,0,4.5)))
      const cam=a=>[px+4.5*Math.cos(-1.6*a),gy+4.5*Math.sin(-1.6*a)]
      const angle=a=>{
        const [x,y]=cam(a),dx=x-6,dy=y-61,L=Math.hypot(dx,dy)
        return Math.atan2(dy,dx)+Math.acos((L*L+144-37**2)/(24*L))
      }
      add('pushrod',span(2.85,37),a=>{
        const [x,y]=cam(a),t=angle(a)
        return at(x,y,15,Math.atan2(x-6-12*Math.cos(t),61+12*Math.sin(t)-y))
      })
      const lever=span(3.1,12)
      lever.holes[0]=shape(move(dBore(1.56),0,0,PI/2)).outer
      add('lever',lever,a=>at(6,61,18,angle(a)-PI/2))
      axle('link-pin',1.46,6,a=>at(6,61,17,angle(a)).multiply(T(12,0,0)))
      const body=curve([-2,49],[-10,46,-24,35,-35,36],[-24,43],[-34,42],[-17,51,-13,64,-6,65],
        [2,64,8,64,12,72],[17,81,29,81,32,72],[55,65],[32,68],[29,56,22,47,8,46],[5,43],[-1,46])
      add('hummingbird',shape(body,[circle(1.85,24,73),circle(1.62,6,61),circle(1.62,-6,61),circle(1.62,8,48),circle(1.62,2,48)]),at(0,0,3))
      add('plumage',shape(curve([-1,53],[14,50,23,60,28,66],[23,49,14,45,-1,53]),[circle(1.1,15,52)]),at(0,0,5.05))
      axle('eye',1.75,2.3,at(24,73,3),null, disk(1.75)).dark=true
      for(const x of [2,8]){
        rod('mount'+x,1.5,-22,4,x,48)
        add('stand-off'+x,disk(3,1.58),at(x,48,1))
      }
      const shoulder=(a,s,z)=>at(s*6,61,z,s*angle(a))
      for(const s of [-1,1]){
        const z=s===1?-1:11,mat=a=>shoulder(a,s,z).multiply(T(0,4.5,0))
        const lo=s===1?-2:2,hi=s===1?19:12
        axle('shoulder'+s,1.5,hi-lo,a=>shoulder(a,s,(lo+hi)/2),null,shape(dBore(1.5)))
        add('reverse'+s,gear(8,1.5,dBore(1.56),s===1?0:PI/8),a=>shoulder(a,s,7))
        add('saddle'+s,s===1?shoe:shape(rounded(13,5,.8),sockets().map(r=>r.map(([x,y])=>[-x,y]))),a=>shoulder(a,s,z).multiply(T(0,3.5,0)).multiply(X(-PI/2)))
        add('hinge'+s,shape(rounded(9,5,.8),[dBore(1.56)]),a=>shoulder(a,s,z))
        if(s===1)add('wing-R',wing(1),mat)
        else part(wing(-1),mat,38,27,{localAxis:true})
      }
      pairs.push(pair('reverse1','reverse-1',1.5,8,8))
      sheet=[76,53];focus=[4,54,0];view=141;yaw=.31;elev=.28
    }else{
      axle('D-flat',r,39,a=>at(gx,gy,-7.5,a),null,shape(dBore(r)))
      rod('journal',2,-22,14,px,gy)
      crank(gx,gy,-26,-1)
      for(const y of [52,64])rod('guide'+y,1.04,3,17.5,px,y)
      for(const [i,x] of [gx,px].entries())for(const [j,z] of [6,8,-22].entries())
        add('bushing'+i+j,disk(5.1,i?2.14:2.92),at(x,gy,z))
      const front={axis:[0,0,1]}
      part(drive,a=>at(gx,gy,10,a),27,27,{...front,step:3})
      part(pinion,a=>at(px,gy,10,a2(a)),72,26,{...front})
      axle('cam-pin',1.19,9,a=>at(px,gy,13.5,a2(a)).multiply(T(6,0,0)),'P2')
      pairs.push(pair('P1','P2',2.4,18,12))
      const rocker=a=>at(px,gy+6*Math.sin(has("P2")?a2(a):0),16)
      part(yoke(),rocker,111,42,{...front,requires:['P2']})
      add('finial-socket',shoe,a=>rocker(a).multiply(T(0,50,0)).multiply(X(-PI/2)),{part:'P3'})
      part(finial(),a=>rocker(has('P3')?a:driveState.index).multiply(T(0,51,0)),53,68,{requires:['P3']})
      sheet=[130,87];focus=[0,51,-3];view=128;yaw=.42;elev=.29
    }
  }else{
    const oct=repeat(8,t=>[56*Math.cos(t+PI/8)/Math.cos(PI/8),56*Math.sin(t+PI/8)/Math.cos(PI/8)])
    const footHoles=[-1,1].flatMap(s=>sockets().map(r=>r.map(([x,y])=>[(x+47)*s,y])))
    const cut=[circle(3.8),...footHoles,...repeat(8,t=>sector(26,37,t+.09,t+PI/4-.09)),
      ...repeat(8,t=>move(rect(7,2.2),48*Math.cos(t+PI/8),48*Math.sin(t+PI/8),t+PI/8))]
    add('base',shape(oct,cut),flat(0,5,0))
    for(let i=0;i<8;i++){
      const t=(i+.5)*PI/4
      add('foot'+i,shape([[-6,0],[6,0],[6,4],[3.4,4],[3.4,6],[-3.4,6],[-3.4,4],[-6,4]]),
        T(48*Math.cos(t),0,48*Math.sin(t)).multiply(Y(-t)))
    }
    // Equal 14-pin face wheels. Their pitch circles meet at (0,11,12).
    // Short pegs overlap the crossing by .2 mm, without touching the disks.
    const sunY=39,R=12,N=14
    const pins=repeat(N,t=>circle(1.345,R*Math.cos(t),R*Math.sin(t),32))
    axle('input',1.83,48,a=>at(0,23,38,a),null,shape(dBore(1.83)))
    axle('square',2.5,42,a=>flat(0,25,0,a),null,shape(rect(5,5)))
    for(const z of [22,46]){
      add('bearing'+z,shape(rounded(11,22,2),[circle(1.94,0,6)]),at(0,17,z))
    }
    crank(0,23,61)
    const input=a=>at(0,23,15,a-PI/2)
    const output=a=>flat(0,8,0,a-PI/2+PI/N)
    add('input-wheel',shape(circle(13.8),[move(dBore(1.91),0,0,PI/2),...pins]),input)
    add('crown-wheel',shape(circle(13.8),[move(rect(5.12,5.12),0,0,PI/2-PI/N),...pins]),output)
    for(let j=0;j<N;j++){
      const t=TAU*j/N,x=R*Math.cos(t),y=R*Math.sin(t)
      axle('input-peg'+j,1.315,4.2,a=>input(a).multiply(T(x,y,-1.1)))
      axle('crown-peg'+j,1.315,4.2,a=>output(a).multiply(T(x,y,1.1)))
    }
    for(let j=0;j<14;j++){
      const r=[8,7,6,5.5,5,5,5,5,5,5,5,6,7,8][j]
      add('pedestal'+j,shape(circle(r),[rect(5.12,5.12)]),a=>flat(0,10+2*j,0,a))
    }
    const ring=internalGear(36,2,41.5)
    add('fixed-ring',ring,flat(0,sunY,0))
    for(let j=0;j<8;j++){
      const t=(j+.5)*PI/4
      post('riser'+j,1.38,6,sunY-1,39.9*Math.cos(t),39.9*Math.sin(t))
    }
    const engaged=a=>has('P3')&&has('P4')&&has('P5')?a-driveState.index:0
    const spin=a=>engaged(a)*16/(16+36)
    const planet=a=>flat(0,sunY,0,spin(a)).multiply(T(26,0,0))
      .multiply(Z(-16/10*(engaged(a)-spin(a))))
    part(rib(-1),at(-47,6,0),12,37)
    part(rib(1),at(47,6,0),191,56)
    part(gear(16,2,rect(5.16,5.16)),a=>flat(0,sunY,0,a),43,22)
    for(const y of [41,43,45])add('sleeve'+y,shape(circle(3.77),[rect(5.06,5.06)]),a=>flat(0,y,0,a),{part:'P3'})
    part(carrier(),a=>flat(0,sunY+4,0,spin(a)),44,56,{requires:['P3']})
    add('thrust',disk(6,3.88),a=>flat(0,sunY+2,0,spin(a)),{part:'P4'})
    part(gear(10,2,rect(4.12,4.12),PI/10),planet,51,85,{requires:['P4']})
    const hub=(name,profile,h)=>add(name,profile,a=>planet(a).multiply(T(0,0,h)),{part:'P5'})
    hub('boss',shape(circle(4.3),[rect(4.12,4.12)]),2)
    for(const [h,r] of [[4,11.99],[6,13.2]]){
      hub('bearing-flange'+h,shape(circle(r,0,0,128),[rect(4.12,4.12),
        ...repeat(6,t=>sector(5.2,10,t+.19,t+PI/3-.19))]),h)
    }
    axle('planet-key',2,10,a=>planet(a).multiply(T(0,0,4)),'P5',shape(rect(4,4)))
    const pinHoles=[-7,7].map(x=>circle(.92,x,0))
    hub('socket-keyway',shape(rounded(18.4,6,1.2),[rect(4.1,4.1),...pinHoles]),8)
    hub('planet-socket',shape(rounded(18.4,6,1.2),[...sockets(),...pinHoles]),10)
    for(const s of [-1,1])axle('turret-pin'+s,.85,4,a=>planet(a).multiply(T(s*7,0,9)),'P5')
    part(crown(),flat(0,64,0),123,65,{requires:['P1','P2']})
    part(armillary(),a=>planet(a).multiply(T(0,0,11)).multiply(X(PI/2)),23,105,{requires:['P5']})
    pairs.push(pair('P3','P5',2,16,10),{a:'fixed-ring',b:'P5',n:36,k:10,m:2,distance:26,internal:true})
    sheet=[204,130];focus=[0,36,0];view=147;yaw=.45;elev=.54
  }
  return {id,solids,parts,pairs,sheet,focus,view,yaw,elev,driveState}
}

export function allowed(p,installed){
  return p.requires.every(k=>installed.has(k))
}
export function sheetPath(p){
  const {cx,cy}=bounds(p.profile)
  const turn=Z(p.step*PI/2)
  const ring=r=>r.map(([x,y])=>{
    const v=new Vector3(x-cx,y-cy,0).applyMatrix4(turn)
    return [p.x+v.x,v.y-p.y]
  })
  return {outer:ring(p.profile.outer),holes:p.profile.holes.map(ring)}
}
