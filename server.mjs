import http from 'node:http'
import {createReadStream} from 'node:fs'
import {stat} from 'node:fs/promises'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {resolve,extname,sep} from 'node:path'

const paths={'/vendor/three/':'node_modules/three','/src/':'src','/output/':'output','/':'public'}
const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'}
export function serve(port=Number(process.env.PORT||8931)){
  const server=http.createServer(async(req,res)=>{
    try{
      const url=decodeURIComponent(new URL(req.url,'http://localhost').pathname)
      const prefix=Object.keys(paths).find(p=>url.startsWith(p))
      const root=fileURLToPath(new URL('./'+paths[prefix]+'/',import.meta.url))
      const path=resolve(root,url.slice(prefix.length)||'index.html')
      if(!path.startsWith(resolve(root)+sep)||!mime[extname(path)]||!(await stat(path)).isFile())throw Error()
      res.writeHead(200,{'Content-Type':mime[extname(path)],'Cache-Control':'no-cache'})
      createReadStream(path).pipe(res)
    }catch{res.writeHead(404).end()}
  })
  return server.listen(port,'127.0.0.1')
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
  const server=serve()
  server.on('listening',()=>console.log('http://127.0.0.1:'+server.address().port+'/'))
}

