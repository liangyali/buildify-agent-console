import {rm} from 'node:fs/promises'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {Readable,Writable} from 'node:stream'
import {once} from 'node:events'
import {bridge} from '../server.js'

function setup(t){
 const dir=mkdtempSync(join(tmpdir(),'studio-history-'))
 const engine={command:process.execPath,args:[resolve('fixtures/agent.js')],cwd:dir}
 const start=()=>bridge({agents:{codex:engine,dsh:engine},studioFile:join(dir,'registry.json'),adminToken:'admin',token:'admin'})
 let server=start()
 t.after(()=>{server.shutdown();return rm(dir,{recursive:true,force:true,maxRetries:8})})
 async function call(url,method='GET',body,headers={},onChunk){
  const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[])
  Object.assign(req,{url,method,headers:{host:'localhost','content-type':'application/json','x-studio':'1',authorization:'Bearer admin',...headers}})
  let status,result=''
  const res=new Writable({write(chunk,enc,next){result+=chunk;onChunk?.(String(chunk));next()}})
  const responseHeaders={}
  res.setHeader=(k,v)=>{responseHeaders[k]=v}
  res.writeHead=n=>{status=n}
  const done=once(res,'finish')
  server.emit('request',req,res)
  await done
  return {status,headers:responseHeaders,data:result.startsWith('data:')?result:JSON.parse(result)}
 }
 const agent=async name=>(await call('/api/studio/agents','POST',{name,engine:'codex'})).data.agentId
 const send=(props,text,headers)=>call('/ag-ui','POST',{threadId:'same',runId:'turn',forwardedProps:props,messages:[{role:'user',content:text}]},headers)
 return {call,agent,send,dir,restart(){server.shutdown();server=start()}}
}
const history=id=>'/api/studio/agents/'+id+'/history'

test('SQLite history survives restart, scopes reads and deletes, and omits probes',async t=>{
 const {call,agent,send,restart,dir}=setup(t)
 const agentId=await agent('A'),other=await agent('B')
 const path=history(agentId)
 await call('/ag-ui/options','POST',{threadId:'same',forwardedProps:{agentId}})
 assert.equal((await call(path)).data.items.length,0)
 const first=await send({agentId},'你好')
 await send({agentId},'**Markdown**')
 await send({agentId:other},'不同 Agent')
 if(process.platform!=='win32')assert.equal(statSync(join(dir,'history.sqlite')).mode&0o777,0o600)
 restart()
 const list=(await call(path)).data.items
 assert.equal(list.length,1)
 assert.equal(list[0].turns,2)
 assert.equal(first.headers['X-Session-Id'],list[0].id)
 assert.deepEqual((await call(path+'?q='+list[0].id+'&offset=0')).data.items,list)
 assert.deepEqual((await call(path+'?offset=0&q=same')).data.items,list)
 assert.equal((await call(path+'?q=missing')).data.items.length,0)
 assert.equal((await call(path+'?q=%25')).data.items.length,0)
 const detail=path+'/'+list[0].id
 const wrong=history(other)+'/'+list[0].id
 assert.equal((await call(wrong)).status,404)
 assert.equal((await call(wrong,'DELETE')).status,404)
 assert.equal((await call(detail,'GET',null,{authorization:'Bearer other'})).status,401)
 assert.equal((await call(detail,'DELETE',null,{'x-studio':'0'})).status,403)
 const response=await call(detail)
 assert.deepEqual(response.data.session,{id:list[0].id,threadId:'same',turns:2})
 const messages=response.data.items
 assert.deepEqual(messages.map(x=>[x.question,x.answer,x.status]),[['你好','你好1','completed'],['**Markdown**','**Markdown**2','completed']])
 assert.equal((await call(detail,'DELETE')).status,200)
 restart()
 assert.equal((await call(detail)).status,404)
 assert.equal((await call(history(other))).data.items.length,1)
 await call('/api/studio/agents/'+other,'DELETE')
 assert.equal((await call(history(other))).data.items.length,0)
})
test('running turns cannot be deleted, cancelled and failed calls remain visible',async t=>{
 const {call,agent,send}=setup(t)
 const agentId=await agent('A'),path=history(agentId)
 const pending=send({agentId},'hang')
 await new Promise(resolve=>setImmediate(resolve))
 const item=(await call(path)).data.items[0]
 assert.equal(item.status,'running')
 assert.equal((await call(path+'/'+item.id,'DELETE')).status,409)
 assert.equal((await call(path+'/'+item.id+'/archive','PUT')).status,409)
 await call('/ag-ui/cancel','POST',{threadId:'same',forwardedProps:{agentId}})
 await pending
 await send({agentId},'exit')
 assert.deepEqual((await call(path)).data.items.map(x=>x.status),['failed','cancelled'])
})
test('saved chats can continue after the ACP process is released',async t=>{
 const {call,agent,send}=setup(t)
 const agentId=await agent('Resume'),path=history(agentId)
 const first=await send({agentId},'先记住蓝色')
 const historyId=first.headers['X-Session-Id']
 await call('/ag-ui/cancel','POST',{threadId:'same',forwardedProps:{agentId}})
 assert.equal((await call('/ag-ui','POST',{threadId:'same',runId:'bad',historyId:'not-a-uuid',forwardedProps:{agentId},messages:[{role:'user',content:'继续'}]})).status,422)
 assert.equal((await call('/ag-ui','POST',{threadId:'same',runId:'missing',historyId:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',forwardedProps:{agentId},messages:[{role:'user',content:'继续'}]})).status,404)
 const next=await call('/ag-ui','POST',{threadId:'same',runId:'resume',historyId,forwardedProps:{agentId},messages:[{role:'user',content:'刚才说的颜色'}]})
 assert.equal(next.status,200)
 assert.equal(next.headers['X-Session-Id'],historyId)
 assert.match(next.data,/先记住蓝色/)
 assert.match(next.data,/刚才说的颜色/)
 const list=(await call(path)).data.items
 assert.equal(list.length,1)
 assert.equal(list[0].id,historyId)
 assert.equal(list[0].turns,2)
 const detail=(await call(path+'/'+historyId)).data.items
 assert.deepEqual(detail.map(x=>x.question),['先记住蓝色','刚才说的颜色'])
 assert.equal(detail[1].answer.includes('以下是此前对话'),true)
})
test('direct engine records isolate credential scopes and deleting an idle thread resets its context',async t=>{
 const {call,send}=setup(t)
 const path='/api/studio/engines/dsh/history'
 const run=key=>send({agent:'dsh'},'hello',{'x-deepseek-api-key':key})
 await run('fake-a')
 await run('fake-b')
 const list=(await call(path)).data.items
 assert.equal(list.length,2)
 assert.doesNotMatch(JSON.stringify(list),/fake-/)
 await call(path+'/'+list[0].id,'DELETE')
 assert.match((await run('fake-b')).data,/"delta":"1"/)
 assert.match((await run('fake-a')).data,/"delta":"2"/)
})

test('public activity merges calls and plans without storing private content',async t=>{
 const {call,agent,send,restart}=setup(t)
 const agentId=await agent('Activity')
 const {data,headers}=await send({agentId},'activity-demo')
 assert.doesNotMatch(data,/private/)
 assert.equal(data.match(/acp.thinking/g)?.length,2)
 restart()
 const row=(await call(history(agentId)+'/'+headers['X-Session-Id'])).data.items[0]
 assert.doesNotMatch(JSON.stringify(row),/private/)
 assert.equal(row.answer,'activity-demo1')
 const [thought,plan,read,exec]=row.activity
 assert.equal(row.activity.length,4)
 assert.ok(thought.end>=thought.start)
 assert.equal(plan.entries[0].status,'completed')
 assert.equal(read.title,'README.md')
 assert.equal(read.summary,'7 字符输出')
 assert.equal(read.status,'completed')
 assert.equal(exec.status,'denied')
})

test('interactive approval is admin-only, one-shot and excluded from history metadata',async t=>{
 const {call,agent}=setup(t)
 const agentId=await agent('Confirm')
 const path='/api/studio/permissions'
 for(const decision of [0,'reject']){
  const {promise,resolve}=Promise.withResolvers()
  const run=call('/ag-ui','POST',{threadId:'approval',runId:'demo',interactivePermissions:true,
   forwardedProps:{agentId},messages:[{role:'user',content:'confirm-demo'}]}, {},line=>{
    if(line.startsWith('data: ')){
     const event=JSON.parse(line.slice(6))
     if(event.name==='acp.permission_request')resolve(event.value.permission)
    }
   })
  const {requestId,choices}=await Promise.race([promise,run.then(()=>{throw Error('missing permission')})])
  assert.deepEqual(choices,['Once'])
  const body={requestId,decision}
  assert.equal((await call(path,'POST',body,{authorization:'Bearer invalid'})).status,401)
  assert.equal((await call(path,'POST',{requestId,decision:'all'})).status,422)
  assert.equal((await call(path,'POST',body)).status,204)
  assert.equal((await call(path,'POST',body)).status,409)
  const {data,headers}=await run
  assert.ok(data.includes(decision===0?'acp.permission_granted':'acp.permission_denied'))
  const row=(await call(history(agentId)+'/'+headers['X-Session-Id'])).data.items.at(-1)
  assert.equal(row.answer,decision===0?'once':'no')
  assert.equal(row.activity[0].permission,decision===0?'allowed':'rejected')
  assert.ok(!JSON.stringify(row).includes(requestId))
 }
})

test('usage snapshots stay separate from prompt totals and summaries cover all pages',async t=>{
 const {call,agent,send,restart}=setup(t)
 const agentId=await agent('Metered')
 const path=history(agentId)
 const first=await send({agentId},'usage-demo')
 const events=first.data.trim().split('\n\n').map(line=>JSON.parse(line.slice(6)))
 assert.equal(events.filter(e=>e.name==='acp.context_usage').length,2)
 const {usage,sessionUsage}=events.at(-1).result
 assert.deepEqual(usage,{totalTokens:1024,inputTokens:700,outputTokens:24,cachedReadTokens:300,cachedWriteTokens:0,thoughtTokens:12,context:{used:1024,size:8192}})
 assert.equal(sessionUsage.totalTokens,1024)
 assert.ok(!first.data.includes('private'))
 for(let i=1;i<20;i++)await send({agentId},'usage-demo')
 const last=await send({agentId},'context-usage-demo')
 const result=JSON.parse(last.data.trim().split('\n\n').at(-1).slice(6)).result
 assert.deepEqual(result.usage,{context:usage.context})
 assert.equal(result.sessionUsage.totalTokens,20480)
 assert.equal(result.sessionUsage.reportedTurns,20)
 assert.equal(result.sessionUsage.turns,21)
 restart()
 const row=(await call(path)).data.items[0]
 assert.deepEqual(row.usage,result.sessionUsage)
 const detail=path+'/'+row.id
 assert.deepEqual((await call(detail)).data.items[0].usage,usage)
 const second=(await call(detail+'?offset=20')).data
 assert.deepEqual(second.session.usage,row.usage)
 assert.deepEqual(second.items[0].usage,result.usage)
})

test('resuming a history on another thread invalidates the first process context',async t=>{
 const {call,agent}=setup(t)
 const agentId=await agent('Thread switch')
 const ask=(threadId,content,historyId)=>call('/ag-ui','POST',{
  threadId,runId:content,historyId,forwardedProps:{agentId},messages:[{role:'user',content}]
 })
 const first=await ask('A','alpha')
 const id=first.headers['X-Session-Id']
 const warm=await ask('A','beta',id)
 assert.doesNotMatch(warm.data,/此前对话/)
 const moved=await ask('B','gamma',id)
 assert.match(moved.data,/用户：beta/)
 const resumed=await ask('A','delta',id)
 assert.match(resumed.data,/用户：gamma/)
 assert.equal(resumed.headers['X-Session-Id'],id)
 const next=await ask('A','epsilon',id)
 assert.doesNotMatch(next.data,/此前对话/)
})

test('restoring a long history retains the first task and boundaries of recent turns',async t=>{
 const {call,agent,send}=setup(t)
 const agentId=await agent('Long')
 const first=await send({agentId},'最初约束')
 const id=first.headers['X-Session-Id']
 await send({agentId},'很长的中间内容'+'Z'.repeat(26000))
 await send({agentId},'最新任务')
 await call('/ag-ui/cancel','POST',{threadId:'same',forwardedProps:{agentId}})
 const result=await call('/ag-ui','POST',{threadId:'same',runId:'last',historyId:id,forwardedProps:{agentId},messages:[{role:'user',content:'继续'}]})
 assert.match(result.data,/最初约束.*部分历史已省略.*用户：最新任务.*助手：最新任务.*当前请求/)
 assert.doesNotMatch(result.data,/ZZZZ/)
})

test('Codex rejection text is not a successful assistant answer on resume',async t=>{
 const {call,agent,send}=setup(t)
 const agentId=await agent('Rejected model')
 const first=await send({agentId},'reject-model-demo')
 assert.match(first.data,/RUN_ERROR.*ACP_MODEL_UNAVAILABLE/)
 const id=first.headers['X-Session-Id']
 const saved=(await call(history(agentId)+'/'+id)).data.items[0]
 assert.equal(saved.status,'failed')
 assert.equal(saved.answer,'')
 const next=await call('/ag-ui','POST',{threadId:'same',runId:'retry',historyId:id,forwardedProps:{agentId},messages:[{role:'user',content:'继续'}]})
 assert.match(next.data,/用户：reject-model-demo.*请求失败/)
 assert.doesNotMatch(next.data,/model_not_found/)
})

test('latest session follows the newest turn even when older running sessions are pinned',async t=>{
 const {call,agent,send}=setup(t)
 const agentId=await agent('Latest'),path=history(agentId)
 const pending=send({agentId},'hang')
 await new Promise(resolve=>setImmediate(resolve))
 try{
  const next=await call('/ag-ui','POST',{threadId:'other',runId:'new',forwardedProps:{agentId},messages:[{role:'user',content:'new'}]})
  const list=(await call(path)).data
  assert.equal(list.items[0].status,'running')
  assert.equal(list.latestId,next.headers['X-Session-Id'])
  assert.notEqual(list.latestId,list.items[0].id)
 }finally{
  await call('/ag-ui/cancel','POST',{threadId:'same',forwardedProps:{agentId}})
  await pending
 }
})

test('archive is scoped, persistent, reversible, and excluded from default chat selection',async t=>{
 const {call,agent,send,restart}=setup(t)
 const agentId=await agent('Archive'),other=await agent('Other')
 const base=history(agentId)
 const first=(await send({agentId},'first')).headers['X-Session-Id']
 const newest=(await call('/ag-ui','POST',{threadId:'newest',runId:'new',forwardedProps:{agentId},messages:[{role:'user',content:'second'}]})).headers['X-Session-Id']
 const route=base+'/'+newest+'/archive'
 assert.equal((await call(history(other)+'/'+newest+'/archive','PUT')).status,404)
 assert.equal((await call(route,'PUT',null,{'x-studio':'0'})).status,403)
 assert.equal((await call(route,'PUT')).status,200)
 restart()
 const inbox=(await call(base+'?archived=0')).data
 assert.equal(inbox.latestId,first)
 assert.deepEqual(inbox.items.map(row=>row.id),[first])
 assert.deepEqual((await call(base+'?archived=1')).data.items.map(row=>row.id),[newest])
 assert.equal((await call(base+'/'+newest)).data.items[0].question,'second')
 assert.equal((await call(route,'DELETE')).status,200)
 assert.equal((await call(base+'?archived=0')).data.latestId,newest)
 await call(route,'PUT')
 await call('/ag-ui','POST',{threadId:'newest',historyId:newest,runId:'resume',forwardedProps:{agentId},messages:[{role:'user',content:'continue'}]})
 assert.equal((await call(base+'?archived=1')).data.items.length,0)
 await call(route,'PUT')
 assert.equal((await call(base+'/'+newest,'DELETE')).status,200)
 assert.equal((await call(base+'?archived=1')).data.items.length,0)
})
