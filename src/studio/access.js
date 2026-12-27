import {randomBytes,randomUUID,createHash,timingSafeEqual,scrypt} from 'node:crypto'
import {promisify} from 'node:util'
import {readFileSync,writeFileSync,renameSync} from 'node:fs'
import {dirname,join} from 'node:path'

const derive=promisify(scrypt)
const digest=value=>createHash('sha256').update(value).digest('hex')
const equal=(a,b)=>timingSafeEqual(Buffer.from(digest(a)),Buffer.from(digest(b)))
const hash=async(p,salt)=>(await derive(p,salt,64,{N:131072,r:8,p:1,maxmem:192*1024*1024})).toString('hex')
const ttl=12*3600
const root='/api/studio/access'
const publicKey=({hash,...key})=>key

export function accessStore(studioFile,adminToken,token){
 const file=join(dirname(studioFile),'access.json')
 let state={keys:[]}
 try{state=JSON.parse(readFileSync(file,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
 const sessions=new Map()
 let attempts=[],working=false
 function save(next){
  const tmp=file+'.'+randomUUID()+'.tmp'
  writeFileSync(tmp,JSON.stringify(next),{flag:'wx',mode:0o600})
  renameSync(tmp,file)
  state=next
 }
 function authenticate(req,admin,preview=false){
  const cookie='studio_'+(req.socket?.localPort||'local')
  const sid=req.headers.cookie?.split(/;\s*/).find(x=>x.startsWith(cookie+'='))?.slice(cookie.length+1)
  // Browser image loads and same-origin links cannot set X-Studio.
  const localPreview=preview&&req.method==='GET'&&['same-origin','none'].includes(req.headers['sec-fetch-site'])
  const session=!req.headers.authorization&&!!sid&&sessions.get(sid)>Date.now()&&(localPreview||req.headers['x-studio']==='1')&&(!req.headers.origin||req.headers.origin==='http://'+req.headers.host)
  const auth=req.headers.authorization
  const bearer=auth?.startsWith('Bearer ')?auth.slice(7):''
  const env=admin?adminToken:token
  let key
  if(!admin&&bearer.startsWith('ast_')){
   const fingerprint=digest(bearer)
   key=state.keys.find(k=>k.hash===fingerprint&&k.enabled&&(!k.expires||k.expires>Date.now()))
  }
  return {cookie,sid,session,key,ok:auth?!!key||!!env&&equal(env,bearer):session}
 }
 async function handle(req,res,reply,identity,registry){
  const path=req.url.slice(root.length)
  const {session,cookie,sid}=identity
  const info=(logged,expires)=>({setup:!state.user,requiresToken:!state.user&&!!adminToken,user:logged?state.user:null,expires:logged?expires:undefined})
  const setCookie=(id,age)=>res.setHeader('Set-Cookie',cookie+'='+id+'; HttpOnly; SameSite=Strict; Path=/; Max-Age='+age)
  if(req.method==='GET'&&path==='')return reply(200,info(session,sessions.get(sid)))
  if(path!=='/login'&&path!=='/setup'&&!session)return reply(401,'请先登录管理台')
  if(req.method==='GET'&&path==='/keys')return reply(200,{items:state.keys.map(publicKey),legacy:!!token})
  if(req.method!=='POST')return reply(405,'Method not allowed')
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return reply(415,'Expected application/json')
  let body
  try{
   let size=0
   const chunks=[]
   for await(const chunk of req){
    if((size+=chunk.length)>8192)return reply(413,'提交内容过长')
    chunks.push(chunk)
   }
   body=JSON.parse(Buffer.concat(chunks).toString())
  }catch{return reply(400,'无效请求')}
  if(!body||typeof body!=='object')return reply(400,'无效请求')
  if(path==='/logout'){
   sessions.delete(sid)
   setCookie('',0)
   return reply(200,info(false))
  }
  if(['/login','/setup','/password'].includes(path)){
   const setup=path==='/setup',change=path==='/password'
   if(setup===!!state.user)return reply(409,'账号状态已变化，请刷新页面')
   const user=change?state.user:typeof body.user==='string'?body.user.trim():''
   const password=body.password
   if(!user||user.length>48||typeof password!=='string'||password.length>256||((setup||change)&&password.length<12))
    return reply(422,'账号最长 48 字符，新密码需要 12 到 256 个字符')
   attempts=attempts.filter(t=>Date.now()-t<60000)
   if(working||attempts.length>=6)return reply(429,'尝试过于频繁，请稍后重试')
   working=true
   attempts.push(Date.now())
   try{
    if(setup&&adminToken&&!equal(adminToken,String(body.token||'')))return reply(401,'管理令牌不正确')
    if(!setup){
     const current=change?body.current:password
     if(typeof current!=='string'||!equal(await hash(current,state.salt),state.password)||user!==state.user)
      return reply(401,'账号或密码不正确')
    }
    if(setup||change){
     const salt=randomBytes(16).toString('hex')
     const passwordHash=await hash(password,salt)
     save({...state,user,salt,password:passwordHash})
     sessions.clear()
    }
    attempts=[]
    for(const [id,expires] of sessions)if(Date.now()>=expires)sessions.delete(id)
    sessions.delete(sid)
    const id=randomBytes(32).toString('hex')
    sessions.set(id,Date.now()+ttl*1000)
    setCookie(id,ttl)
    return reply(200,info(true,sessions.get(id)))
   }finally{working=false}
  }
  if(path!=='/keys')return reply(404,'Unknown endpoint')
  const {action,id,days,agentId}=body
  const keys=state.keys.slice()
  if(action==='create'){
   const name=typeof body.name==='string'?body.name.trim():''
   if(!name||name.length>60||![0,7,30,90,365].includes(days)||agentId&&!registry.find(agentId))return reply(422,'请检查密钥名称、有效期和 Agent')
   if(keys.length>=100)return reply(409,'最多保留 100 个密钥')
   const secret='ast_'+randomBytes(32).toString('base64url')
   const created=Date.now()
   const key={id:randomUUID(),name,canAutoApprove:body.canAutoApprove===true,canApprove:body.canApprove===true,agentId:agentId||'',created,expires:days?created+days*86400000:null,enabled:true,prefix:secret.slice(0,11),hash:digest(secret)}
   save({...state,keys:[key,...keys]})
   return reply(201,{...publicKey(key),secret})
  }
  const i=keys.findIndex(k=>k.id===id)
  if(i<0)return reply(404,'密钥不存在')
  if(action==='revoke')keys.splice(i,1)
  else if(action==='permissions'&&typeof body.canApprove==='boolean')keys[i]={...keys[i],canApprove:body.canApprove}
  else if(action==='permissions'&&typeof body.canAutoApprove==='boolean')keys[i]={...keys[i],canAutoApprove:body.canAutoApprove}
  else if(action==='enable'||action==='disable')keys[i]={...keys[i],enabled:action==='enable'}
  else return reply(422,'不支持的操作')
  save({...state,keys})
  return reply(204,null)
 }
 return {authenticate,handle}
}
