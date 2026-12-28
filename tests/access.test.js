import {rm} from 'node:fs/promises'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {Readable,Writable} from 'node:stream'
import {once} from 'node:events'
import {bridge} from '../server.js'

function workspace(t,env={}){
 const dir=mkdtempSync(join(tmpdir(),'studio-login-'))
 const engine={command:process.execPath,args:[resolve('fixtures/agent.js')],cwd:dir}
 const start=()=>bridge({agents:{codex:engine,dsh:engine},studioFile:join(dir,'registry.json'),...env})
 let server=start()
 t.after(()=>{server.shutdown();return rm(dir,{recursive:true,force:true,maxRetries:8})})
 async function call(url,body,headers={},onChunk){
  const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[])
  Object.assign(req,{url,method:body?'POST':'GET',headers:{host:'localhost','content-type':'application/json','x-studio':'1',...headers}})
  let status,result='',cookie
  const res=new Writable({write(chunk,enc,next){result+=chunk;onChunk?.(String(chunk),()=>res.destroy());next()}})
  res.setHeader=(k,v)=>{if(k==='Set-Cookie')cookie=v}
  res.writeHead=n=>{status=n}
  const done=once(res,'close')
  server.emit('request',req,res)
  await done
  return {status,cookie,data:!result||result.startsWith('data:')?result:JSON.parse(result)}
 }
 return {call,restart(){server.shutdown();server=start()},file:join(dir,'access.json')}
}
const path='/api/studio/access'
const account={user:'operator',password:'test-password-only'}
const session=r=>({cookie:r.cookie.split(';')[0]})
test('administrator setup, cookie, password change and logout',async t=>{
 const {call}=workspace(t,{adminToken:'initial'})
 assert.equal((await call('/api/studio')).status,401)
 assert.equal((await call('/api/agents')).status,401)
 assert.equal((await call(path+'/setup',account)).status,401)
 const first=await call(path+'/setup',{...account,token:'initial'})
 assert.match(first.cookie,/HttpOnly; SameSite=Strict/)
 assert.equal((await call(path+'/setup',account)).status,409)
 assert.equal((await call(path+'/login',{...account,password:'bad'})).status,401)
 const old=session(first)
 assert.equal((await call('/api/studio',null,old)).status,200)
 assert.equal((await call('/api/studio',null,{...old,origin:'https://example.org'})).status,403)
 assert.equal((await call('/api/agents',null,{...old,'x-studio':''})).status,401)
 const next=session(await call(path+'/password',{current:account.password,password:'new-temp-password'},old))
 assert.equal((await call('/api/studio',null,old)).status,401)
 assert.equal((await call('/api/studio',null,next)).status,200)
 await call(path+'/logout',{},next)
 assert.equal((await call('/api/studio',null,next)).status,401)
 assert.equal((await call(path+'/login',account)).status,401)
})
test('API key scope, expiry, persistence, disable and revocation',async t=>{
 const {call,restart,file}=workspace(t)
 let admin=session(await call(path+'/setup',account))
 const agentId=(await call('/api/studio/agents',{name:'Scoped',engine:'codex'},admin)).data.agentId
 const keys=path+'/keys'
 const {data:k}=await call(keys,{action:'create',agentId,days:7,name:'integration'},admin)
 const headers={authorization:'Bearer '+k.secret}
 assert.ok(k.secret.startsWith('ast_'))
 const saved=readFileSync(file,'utf8')
 assert.ok(!saved.includes(k.secret)&&!saved.includes(account.password))
 assert.doesNotMatch(JSON.stringify((await call(keys,null,admin)).data),/secret|hash/)
 restart()
 assert.equal((await call('/api/studio',null,admin)).status,401)
 admin=session(await call(path+'/login',account))
 assert.equal((await call('/api/studio',null,headers)).status,401)
 assert.equal((await call(keys,null,headers)).status,401)
 assert.deepEqual((await call('/api/agents',null,headers)).data.agents.map(a=>a.agentId),[agentId])
 assert.equal((await call('/ag-ui/options',{threadId:'test',forwardedProps:{agent:'codex'}},headers)).status,403)
 assert.equal((await call('/ag-ui/options',{threadId:'test',forwardedProps:{agentId}},headers)).status,200)
 for(const action of ['disable','enable','revoke']){
  assert.equal((await call(keys,{action,id:k.id},admin)).status,204)
  assert.equal((await call('/api/agents',null,headers)).status,action==='enable'?200:401)
 }
 const short=(await call(keys,{action:'create',days:7,name:'short'},admin)).data
 const original=Date.now
 try{
  Date.now=()=>short.expires+1
  assert.equal((await call('/api/agents',null,{authorization:'Bearer '+short.secret})).status,401)
 }finally{Date.now=original}
})

test('interactive API decisions require the issuing key and a live, explicit grant',async t=>{
 const {call}=workspace(t)
 const admin=session(await call(path+'/setup',account))
 const agentId=(await call('/api/studio/agents',{name:'Approve',engine:'codex'},admin)).data.agentId
 const keys=path+'/keys'
 const create=async(name,canApprove)=>(await call(keys,{action:'create',agentId,days:7,name,canApprove},admin)).data
 const key=await create('primary')
 const other=await create('other',true)
 const bearer={authorization:'Bearer '+key.secret}
 const header={'x-api-key':key.secret}
 const grant=async canApprove=>assert.equal((await call(keys,{action:'permissions',id:key.id,canApprove},admin)).status,204)
 const input={threadId:'demo',runId:'one',interactivePermissions:true,forwardedProps:{agentId},messages:[{role:'user',content:'confirm-demo'}]}
 assert.equal(key.canApprove,false)
 assert.equal((await call('/ag-ui',input,bearer)).status,403)
 assert.equal((await call('/health',null,{...header,...bearer})).status,400)
 assert.equal((await call('/api/agents',null,header)).data.agents.length,1)
 await grant(true)
 for(const decision of [0,'reject']){
  const {promise,resolve}=Promise.withResolvers()
  const run=call('/ag-ui',{...input,runId:String(decision),...(decision===0?{interactivePermissions:undefined,permissionMode:'ask'}:{})},header,line=>{
   if(!line.startsWith('data: '))return
   const event=JSON.parse(line.slice(6))
   if(event.name==='acp.permission_request')resolve(event.value.permission)
  })
  const {requestId,choices}=await Promise.race([promise,run.then(()=>null)])
  assert.equal(choices.length,1)
  const decide=async (headers,value=decision)=>(await call('/ag-ui/permissions',{requestId,decision:value},headers)).status
  assert.equal(await decide({}),401)
  assert.equal(await decide({'x-api-key':other.secret}),403)
  assert.equal(await decide(bearer,1),422)
  assert.equal((await call('/ag-ui/permissions',{requestId,decision:0,allowRemaining:true},bearer)).status,403)
  assert.equal((await call('/api/studio/permissions',{requestId,decision},admin)).status,403)
  await grant(false)
  assert.equal(await decide(bearer),403)
  await grant(true)
  assert.equal(await decide(bearer),204)
  assert.equal(await decide(bearer),409)
  assert.match((await run).data,decision===0?/acp.permission_granted/:/acp.permission_denied/)
 }
})

test('permissionMode is per turn and never selects permanent authorization',async t=>{
 const {call}=workspace(t)
 const admin=session(await call(path+'/setup',account))
 const agentId=(await call('/api/studio/agents',{name:'Mode',engine:'codex'},admin)).data.agentId
 const keys=path+'/keys'
 const {data:key}=await call(keys,{action:'create',agentId,days:7,name:'test',canApprove:true},admin)
 const headers={'x-api-key':key.secret}
 let runId=0
 const run=(permissionMode,extra={},content='confirm-demo')=>call('/ag-ui',{
  threadId:'same',runId:String(++runId),forwardedProps:{agentId},permissionMode,...extra,messages:[{role:'user',content}]
 },headers)
 assert.equal((await run('allow')).status,403)
 for(const mode of [null,'always',false,{}])assert.equal((await run(mode)).status,422)
 assert.equal((await run('allow',{interactivePermissions:false})).status,422)
 const grant=async canAutoApprove=>assert.equal((await call(keys,{action:'permissions',id:key.id,canAutoApprove},admin)).status,204)
 await grant(true)
 const allowed=await run('allow')
 assert.match(allowed.data,/acp.permission_granted/)
 assert.match(allowed.data,/"delta":"once"/)
 assert.doesNotMatch(allowed.data,/acp.permission_request/)
 for(const denied of [await run('deny'),await run(),await run('allow',{},'permanent-confirm-demo')]){
  assert.match(denied.data,/acp.permission_denied/)
  assert.match(denied.data,/"delta":"cancelled"/)
  assert.doesNotMatch(denied.data,/acp.permission_request/)
 }
 await grant(false)
 assert.equal((await run('allow')).status,403)
})

test('Agent concurrency spans keys, preserves live turns on edits and releases idle slots',async t=>{
 const {call,restart}=workspace(t)
 const admin=session(await call(path+'/setup',account))
 const url='/api/studio/agents'
 const create=async maxConcurrency=>call(url,{engine:'codex',name:'Limited',maxConcurrency},admin)
 for(const value of [0,-1,1.5,Number.MAX_SAFE_INTEGER+1,'2'])assert.equal((await create(value)).status,422)
 const profile=(await create(2)).data
 const {agentId}=profile
 const edit=async maxConcurrency=>call(url+'/'+agentId,{...profile,maxConcurrency},admin)
 const auth=async name=>({'x-api-key':(await call(path+'/keys',{action:'create',agentId,days:7,name},admin)).data.secret})
 const a=await auth('A'),b=await auth('B')
 const props={agentId}
 const run=(headers,threadId,content='hello',forwardedProps=props)=>call('/ag-ui',{threadId,runId:'demo',messages:[{role:'user',content}],forwardedProps},headers)
 const cancel=headers=>call('/ag-ui/cancel',{threadId:'one',forwardedProps:props},headers)
 const first=run(a,'one','hang'),second=run(b,'one','hang')
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal((await run(a,'one')).status,409)
 const blocked=await run(admin,'new')
 assert.equal(blocked.status,429)
 assert.equal(blocked.data.code,'AGENT_CONCURRENCY_LIMIT')
 assert.equal(blocked.data.active,2)
 const other=(await call(url,{engine:'codex',name:'Other'},admin)).data.agentId
 assert.equal((await run(admin,'other','hello',{agentId:other})).status,200)
 assert.equal((await edit(1)).status,200)
 assert.equal((await run(admin,'new')).data.active,2)
 await cancel(a)
 await first
 assert.equal((await run(a,'new')).status,429)
 await cancel(b)
 await second
 assert.equal((await run(a,'new')).status,200)
 assert.equal((await run(b,'fresh')).status,200)
 assert.equal((await edit(undefined)).data.maxConcurrency,1)
 restart()
 assert.equal((await call('/api/agents',null,a)).data.agents[0].maxConcurrency,1)
})

test('Agent chats can exceed eight, switch to unlimited and preserve saved limits',async t=>{
 const {call,restart}=workspace(t)
 let admin=session(await call(path+'/setup',account))
 const url='/api/studio/agents'
 const profile=(await call(url,{engine:'codex',name:'Parallel'},admin)).data
 const {agentId}=profile
 assert.equal(profile.maxConcurrency,null)
 const edit=async maxConcurrency=>call(url+'/'+agentId,{...profile,maxConcurrency},admin)
 assert.equal((await edit(9)).data.maxConcurrency,9)
 restart()
 admin=session(await call(path+'/login',account))
 const run=i=>call('/ag-ui',{threadId:String(i),runId:'demo',messages:[{role:'user',content:'hang'}],forwardedProps:{agentId}},admin)
 const pending=Array.from({length:9},(_,i)=>run(i))
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal((await call('/health',null,admin)).data.sessions,9)
 assert.equal((await run(9)).data.active,9)
 assert.equal((await edit(null)).data.maxConcurrency,null)
 pending.push(run(9))
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal((await call('/health',null,admin)).data.sessions,10)
 await Promise.all(pending.map((_,i)=>call('/ag-ui/cancel',{threadId:String(i),forwardedProps:{agentId}},admin)))
 await Promise.all(pending)
 assert.equal((await edit(100000)).data.maxConcurrency,100000)
})

test('Studio background turns survive disconnect, retain approvals and support targeted stop',async t=>{
 const {call}=workspace(t)
 const admin=session(await call(path+'/setup',account))
 const agentId=(await call('/api/studio/agents',{name:'Background',engine:'codex'},admin)).data.agentId
 const root='/api/studio/sessions'
 const get=async url=>(await call(url,null,admin)).data
 const disconnect=(text,runId,background=true)=>call('/ag-ui',{
  threadId:runId,runId,forwardedProps:{agentId},permissionMode:'ask',background,
  messages:[{role:'user',content:text}]
 },admin,(chunk,close)=>{if(chunk.includes(text==='confirm-demo'?'acp.permission_request':'RUN_STARTED'))close()})
 async function waitForStatus(id,status){
  for(let i=0;i<100;i++){
   const item=(await get(root)).items.find(s=>s.id===id)
   if(item?.status===status)return
   await new Promise(resolve=>setTimeout(resolve,20))
  }
  assert.fail('Expected '+status)
 }
 await disconnect('confirm-demo','approval')
 const overview=await get(root+'?running=1')
 assert.equal(overview.running,1)
 const [item]=overview.items
 assert.equal(item.owner,'agents/'+agentId)
 assert.equal(item.waiting,true)
 const live=root+'/'+item.id
 assert.equal((await call(live)).status,401)
 const [request]=(await get(live)).requests
 assert.ok(request.requestId)
 assert.equal(request.canAllowRemaining,true)
 assert.equal((await call('/api/studio/permissions',{requestId:request.requestId,decision:'reject'},admin)).status,204)
 await waitForStatus(item.id,'completed')
 assert.deepEqual(await get(live),{running:false})
 const detail=await get('/api/studio/agents/'+agentId+'/history/'+item.id)
 assert.equal(detail.items[0].answer,'no')
 assert.ok(!JSON.stringify(detail).includes(request.requestId))
 await disconnect('hang','stop')
 const active=(await get(root+'?running=1')).items[0]
 assert.equal((await call(root+'/'+active.id,{action:'stop',runId:'stale'},admin)).status,409)
 assert.equal((await call(root+'/'+active.id,{action:'stop',runId:'stop'},admin)).status,204)
 await waitForStatus(active.id,'cancelled')
 assert.equal((await get(root+'?running=1')).items.length,0)
 assert.equal((await get(root+'?q=confirm')).items.length,1)
 await disconnect('hang','normal',false)
 await waitForStatus((await get(root)).items[0].id,'cancelled')
})
