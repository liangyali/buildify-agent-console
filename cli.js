#!/usr/bin/env node
import {parseArgs} from 'node:util'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {closeSync,existsSync,fstatSync,mkdirSync,openSync,realpathSync,readFileSync,readSync,statSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {serve,status,stop} from './src/runtime/service.js'
import {normalizeListenHost,studioUrl} from './src/runtime/listen.js'

import {cliText as tr,cliChinese,help} from './src/runtime/messages.js'
import {formatStatus,formatStartHint,formatEngines,formatNotice} from './src/runtime/cli-ui.js'

function show(info,dir,json){
 const url=info.running?studioUrl(info.port,info.host||'127.0.0.1'):null
 if(json)return console.log(JSON.stringify({running:info.running,starting:!!info.starting,url,dir,
  pid:info.running?info.pid:null,cwd:info.cwd,port:info.port,host:info.host||'127.0.0.1',started:info.running?info.started:null}))
 console.log(formatStatus(info,dir,{url}))
}
function logs(file){
 if(!existsSync(file))return console.log(formatNotice(tr('暂无后台日志'),{chinese:cliChinese()}))
 const fd=openSync(file,'r')
 try{
  const size=fstatSync(fd).size
  const buf=Buffer.alloc(Math.min(size,128*1024))
  readSync(fd,buf,0,buf.length,size-buf.length)
  console.log(buf.toString().trimEnd().split(/\r?\n/).slice(-80).join('\n'))
 }finally{closeSync(fd)}
}
async function start(dir,port,host,cwd,log){
 const fd=openSync(log,'a',0o600)
 let child
 try{
  child=spawn(process.execPath,[fileURLToPath(import.meta.url),'run','--data-dir',dir,'--port',String(port),'--host',host,'--cwd',cwd],
   {cwd,detached:true,windowsHide:true,env:{...process.env,HOST:host,AGENT_STUDIO_BACKGROUND:'1'},stdio:['ignore',fd,fd]})
 }finally{closeSync(fd)}
 let error
 child.once('error',e=>{error=e})
 child.unref()
 for(let i=0;i<150;i++){
  await delay(100)
  if(error)throw error
  const info=status(dir)
  if(info.running&&info.pid===child.pid)return info
  if(child.exitCode!==null||child.signalCode)break
 }
 throw Error(tr('后台启动失败，请检查端口 ')+port+tr(' 是否已占用，或运行 buildify-agent-console logs --data-dir ')+JSON.stringify(dir))
}
async function main(){
 const {values:v,positionals}=parseArgs({allowPositionals:true,options:{
  lang:{type:'string'},port:{type:'string',short:'p'},host:{type:'string'},'data-dir':{type:'string'},cwd:{type:'string'},
  json:{type:'boolean'},help:{type:'boolean',short:'h'},version:{type:'boolean',short:'v'}
 }})
 if(v.lang!==undefined){
  if(!['en','zh-CN'].includes(v.lang))throw Error('--lang: en | zh-CN')
  process.env.AGENT_STUDIO_LANG=v.lang
 }
 const [command]=positionals
 const version=JSON.parse(readFileSync(new URL('./package.json',import.meta.url))).version
 if(v.version)return console.log(version)
 if(v.help||!command||command==='help')return console.log(help(version))
 if(positionals.length!==1||!['start','stop','run','status','restart','logs','engines'].includes(command))throw Error(tr('未知命令，请运行 buildify-agent-console --help'))
 const dir=resolve(v['data-dir']||process.env.AGENT_STUDIO_HOME||join(homedir(),'.agent-studio'))
 const log=join(dir,'service.log')
 if(command==='logs')return logs(log)
 const previous=status(dir)
 if(command==='status')return show(previous,dir,v.json)
 if(command==='stop'){
  const stopped=await stop(dir)
  if(v.json)return show(status(dir),dir,true)
  return console.log(formatNotice(stopped?tr('服务已停止'):tr('服务未运行'),{chinese:cliChinese()}))
 }
 const envFile=join(dir,'.env')
 if(existsSync(envFile))process.loadEnvFile(envFile)
 const port=Number(v.port??process.env.PORT??previous.port??8787)
 if(!Number.isInteger(port)||port<1||port>65535)throw Error(tr('端口应为 1 到 65535 的整数'))
 const host=normalizeListenHost(v.host??process.env.HOST??previous.host??'127.0.0.1')
 process.env.HOST=host
 const target=resolve(v.cwd||process.env.AGENT_CWD||previous.cwd||process.cwd())
 if(!existsSync(target)||!statSync(target).isDirectory())throw Error(tr('工作目录不可用，请指定 --cwd'))
 const cwd=realpathSync(target)
 process.env.AGENT_CWD=cwd
 if(command==='engines'){
  const {agents}=await import('./config.js')
  const {inspectEngines}=await import('./src/runtime/engines.js')
  console.log(formatEngines(inspectEngines(agents)))
  return
 }
 if(command==='start'&&previous.running){
  if(v.port&&port!==previous.port||v.host&&host!==(previous.host||'127.0.0.1')||v.cwd&&cwd!==previous.cwd)throw Error(tr('服务已运行，请用 restart 修改启动参数'))
  return show(previous,dir,v.json)
 }
 mkdirSync(dir,{recursive:true,mode:0o700})
 if(command==='run'){
  process.chdir(cwd)
  const {createStudioServer}=await import('./server.js')
  return serve(dir,port,createStudioServer)
 }
 if(command==='restart')await stop(dir)
 show(await start(dir,port,host,cwd,log),dir,v.json)
 if(!v.json){
  const flags=v['data-dir']?' --data-dir '+JSON.stringify(dir):''
  console.log(formatStartHint({chinese:cliChinese(),flags,setup:!existsSync(join(dir,'access.json'))}))
 }
}
main().catch(e=>{console.error(formatNotice(e.message,{chinese:cliChinese(),tone:'error'}));process.exitCode=1})
