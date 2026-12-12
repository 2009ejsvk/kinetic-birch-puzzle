const params=new URLSearchParams(location.search)
const puzzleMode=params.get('mode')==='puzzle'||params.has('puzzle')||params.get('legacy')==='1'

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
