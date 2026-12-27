import {cliText as tr} from './messages.js'
import {normalizeListenHost,studioUrl} from './listen.js'
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {existsSync,mkdirSync,readFileSync,renameSync,unlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'

// The OS releases the SQLite writer lock even if the worker crashes.
// A stop request targets a single launch, never a potentially recycled PID.
function lock(dir){
 const db=new DatabaseSync(join(dir,'service.lock.sqlite'))
 try{db.exec('BEGIN IMMEDIATE');return db}
 catch(e){
  db.close()
  if(e.errcode===5||e.message==='database is locked')return null
  throw e
 }
}
function state(dir){
 try{return JSON.parse(readFileSync(join(dir,'service.json'),'utf8'))}
 catch(e){if(e.code==='ENOENT')return {};throw e}
}
export function status(dir){
 if(!existsSync(join(dir,'service.lock.sqlite')))return {running:false}
 const check=lock(dir)
 check?.close()
 const info=state(dir)
 return {...info,running:!check&&info.ready===true,starting:!check&&!info.ready}
}
function stopPath(dir,id){
 if(!/^[a-f0-9-]{36}$/.test(id))throw Error(tr('服务状态文件无效'))
 return join(dir,'stop-'+id)
}
export async function stop(dir){
 const current=status(dir)
 if(current.starting)throw Error(tr('服务正在启动或关闭，请稍后重试'))
 if(!current.running)return false
 writeFileSync(stopPath(dir,current.id),'stop',{mode:0o600})
 for(let i=0;i<120;i++){
  await delay(100)
  const next=status(dir)
  if(next.id!==current.id||(!next.running&&!next.starting))return true
 }
 throw Error(tr('服务未在 12 秒内退出，请查看日志'))
}
export async function serve(dir,port,createStudioServer){
 mkdirSync(dir,{recursive:true,mode:0o700})
 const guard=lock(dir)
 if(!guard)throw Error(tr('此数据目录已有运行实例'))
 const id=randomUUID()
 const marker=stopPath(dir,id)
 const listenHost=normalizeListenHost(process.env.HOST)
 process.env.HOST=listenHost
 const info={id,port,host:listenHost,pid:process.pid,cwd:process.cwd(),started:new Date().toISOString()}
 const save=ready=>{
  const tmp=join(dir,id+'.tmp')
  writeFileSync(tmp,JSON.stringify({...info,ready}),{mode:0o600,flag:'wx'})
  renameSync(tmp,join(dir,'service.json'))
 }
 let server,timer,closed=false
 const close=()=>{
  if(closed)return
  closed=true
  clearInterval(timer)
  try{
   server?.shutdown()
   if(existsSync(marker))unlinkSync(marker)
   save(false)
  }finally{guard.close()}
 }
 try{
  save(false)
  server=createStudioServer(dir)
  server.listen(port,listenHost)
  await once(server,'listening')
  info.port=server.address().port
  save(true)
  const bound=listenHost==='127.0.0.1'?'':' listen '+listenHost
  console.log(new Date().toISOString(),'Agent Console '+studioUrl(info.port,listenHost)+bound)
  const shutdown=()=>{
   close()
   console.log(new Date().toISOString(),tr('Agent Console 已停止'))
   setTimeout(()=>process.exit(0),3500).unref()
  }
  timer=setInterval(()=>{if(existsSync(marker))shutdown()},400)
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,shutdown)
 }catch(e){
  close()
  if(e.code==='EADDRINUSE')throw Error(tr('端口 ')+port+tr(' 已占用，请使用 --port 指定其他端口'))
  throw e
 }
}
