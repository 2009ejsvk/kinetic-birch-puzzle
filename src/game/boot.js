const params=new URLSearchParams(location.search)
const modeParam=params.get('mode')
if(modeParam==='3d'||modeParam==='lab'){
  location.replace('./lab3d.html'+location.hash)
}else{
const puzzleMode=modeParam==='puzzle'||params.has('puzzle')||params.get('legacy')==='1'

if(puzzleMode){
  await import('./app.js')
}else{
  document.body.classList.add('glider-mode')
  const main=document.querySelector('main')
  if(main)main.hidden=true
  const root=document.createElement('div')
  root.id='glider-root'
  document.body.append(root)
  const {mountGlider}=await import('../glider/gliderApp.js')
  mountGlider(root)
}
}
