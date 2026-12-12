let ctx,bus,noise,enabled=true
export function unlock(){
  if(!ctx){
    ctx=new AudioContext()
    bus=ctx.createGain()
    bus.gain.value=.42
    bus.connect(ctx.destination)
    noise=ctx.createBuffer(1,ctx.sampleRate*.13,ctx.sampleRate)
    const data=noise.getChannelData(0)
    for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1
  }
  if(ctx.state==='suspended')ctx.resume()
}
export function toggle(){
  enabled=!enabled
  bus.gain.setTargetAtTime(enabled?.42:0,ctx.currentTime,.015)
  if(enabled)sound('tick')
  return enabled
}
function note(f,d,g,t=0,grain=false){
  const start=ctx.currentTime+t,amp=ctx.createGain()
  const src=grain?ctx.createBufferSource():ctx.createOscillator()
  if(grain){
    src.buffer=noise
    const filter=ctx.createBiquadFilter()
    filter.type='bandpass';filter.frequency.value=f;filter.Q.value=.8
    src.connect(filter).connect(amp)
  }else{
    src.frequency.setValueAtTime(f*1.09,start)
    src.frequency.exponentialRampToValueAtTime(f,start+.014)
    src.connect(amp)
  }
  amp.gain.setValueAtTime(0,start)
  amp.gain.linearRampToValueAtTime(g,start+.002)
  amp.gain.exponentialRampToValueAtTime(.0001,start+d)
  amp.connect(bus);src.start(start);src.stop(start+d)
  src.onended=()=>{src.disconnect();amp.disconnect()}
}
export function sound(type){
  if(!enabled||!ctx)return
  if(type==='complete'){
    ;[392,493.88,587.33,784].forEach((f,i)=>{
      note(f,.76,.27,i*.084);note(f*3.95,.11,.06,i*.084)
    })
    return
  }
  const [base,len,strength,grain]={
    punch:[460,.096,.38,.77],tick:[920,.055,.27,.26],stop:[213,.155,.5,.36],
    snap:[156,.235,.68,.72],gear:[716,.03,.098,.085]
  }[type]
  note(base,len,strength)
  note(base*2.73,len*.59,strength*.47)
  note(base*5.4,.052,grain,0,true)
  if(type==='punch')for(const t of [.012,.031,.047])note(2600,.03,.53,t,true)
  if(type==='stop'||type==='tick')note(base*1.48,len*.5,strength*.56,.039)
}
