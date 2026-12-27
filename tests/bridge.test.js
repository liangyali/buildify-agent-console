import test from 'node:test'
import assert from 'node:assert/strict'
import {Readable, Writable} from 'node:stream'
import {once} from 'node:events'
import {bridge} from '../server.js'
import {agents as engines} from '../config.js'

function setup(t, timeout=3000,limit=8) {
  const agent = {command:process.execPath,args:['fixtures/agent.js'],cwd:process.cwd()}
  const added=Object.fromEntries(['piagent','claude','cursor','grok','gemini','copilot','opencode','qoder','qwen','kimi','trae'].map(k=>[k,{...agent,args:[...agent.args,...engines[k].args]}]))
  const server = bridge({agents:{...added,test:agent,workbuddy:{...agent,args:['fixtures/agent.js','--acp']},dsh:{...agent,apiKey:'fake-default'}},token:'key',timeout,limit})
  t.after(server.shutdown)
  return async (text, threadId='a', headers={}, name="test",forwardedProps) => {
    const req = Readable.from([Buffer.from(JSON.stringify({threadId,forwardedProps,runId:'r',messages:[{role:'user',content:text}]}))])
    req.url = '/ag-ui' + (name ? '/' + name : '') + (text === null ? '/threads/' + threadId : '')
    req.method = text === null ? 'DELETE' : 'POST'
    req.headers = {host:'localhost',authorization:'Bearer key','content-type':'application/json',...headers}
    let body = '', status
    const res = new Writable({write(chunk,enc,done){body += chunk; done()}})
    res.writeHead = code => {status = code}
    const finished = once(res,'finish')
    server.emit('request',req,res)
    await finished
    return {status,body,events:body.split('\n').filter(l=>l.startsWith('data: ')).map(l=>JSON.parse(l.slice(6)))}
  }
}

test('stream, permission denial, isolation and reset',async t=>{
  const run = setup(t)
  const {events} = await run('你好')
  assert.deepEqual(events.map(e=>e.type),['RUN_STARTED','TEXT_MESSAGE_START','TEXT_MESSAGE_CONTENT',
    'TEXT_MESSAGE_CONTENT','TEXT_MESSAGE_END','CUSTOM','RUN_FINISHED'])
  assert.equal(events[2].delta,'你好')
  assert.equal(events[5].name,'acp.permission_denied')
  assert.equal((await run('next')).events[3].delta,'2')
  assert.equal((await run('next','b')).events[3].delta,'1')
  await run(null)
  assert.equal((await run('next')).events[3].delta,'1')
})
test('concurrency and cancellation',async t=>{
  const run = setup(t)
  const pending = run('hang')
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal((await run('next')).status,409)
  await run(null)
  assert.equal((await pending).events.at(-1).message,'CANCELLED')
})
test('timeout and crash',async t=>{
  const run = setup(t,500)
  assert.equal((await run('hang')).events.at(-1).message,'TIMEOUT')
  assert.equal((await run('exit')).events.at(-1).message,'AGENT_EXITED')
})
test('reject unsafe or malformed requests',async t=>{
  const run = setup(t)
  assert.equal((await run('hi','a',{authorization:''})).status,401)
  assert.equal((await run('hi','a',{origin:'https://example.org'})).status,403)
  assert.equal((await run('')).status,422)
})

import {configure,choices} from '../src/bridge/options.js'
test('grouped model alias, reasoning and rejected permissions',async ()=>{
  const model = JSON.stringify(['provider','pro'])
  const session = {id:'s',options:[
    {id:'model',currentValue:'old',options:[{options:[{value:model}]}]},
    {id:'mode',currentValue:'agent'},
    {id:'reasoning_effort',currentValue:'low',options:[{value:'high'}]}
  ],async request(method,{configId,value}){
    assert.equal(method,'session/set_config_option')
    if (configId === 'model') assert.equal(value,model)
    return {configOptions:this.options.map(o=>o.id===configId?{...o,currentValue:value}:o)}
  }}
  await configure(session,{model:'pro',reasoning_effort:'high',mode:'agent-full-access'})
  assert.deepEqual(choices(session).map(o=>o.currentValue),['pro','high'])
  assert.equal(session.options[1].currentValue,'agent')
  await assert.rejects(configure(session,{model:'bad'}),/Unsupported/)
})

test('DSH key override, default and thread isolation including delete',async t=>{
  const run = setup(t)
  const headers = {'x-deepseek-api-key':'fake-override'}
  assert.equal((await run('hi','a',headers)).status,400)
  const dsh = (text,h=headers)=>run(text,'a',h,'dsh')
  assert.equal((await dsh('hi',{'x-deepseek-api-key':''})).status,400)
  assert.equal((await dsh('expect-fake-override')).events[3].delta,'1')
  assert.equal((await dsh('expect-fake-default',{})).events[3].delta,'1')
  await dsh(null,{})
  const response = await dsh('hi')
  assert.equal(response.events[3].delta,'2')
  assert.ok(!JSON.stringify(response).includes('fake-override'))
})

test('unified routes reuse legacy sessions and isolate agents',async t=>{
  const run = setup(t)
  const call = (path='',agent='dsh') => run('hi','a',{},path,{agent})
  assert.equal((await run('hi','a',{},'')).status,422)
  assert.equal((await call('','unknown')).status,422)
  assert.equal((await call('test')).status,422)
  assert.equal(JSON.parse((await call('options')).body).agent,'dsh')
  assert.equal((await call()).events[3].delta,'1')
  assert.equal((await run('hi','a',{},'dsh')).events[3].delta,'2')
  assert.equal((await call('','test')).events[3].delta,'1')
  assert.equal((await call('cancel')).status,204)
  assert.equal((await call()).events[3].delta,'1')
  assert.equal((await call('','test')).events[3].delta,'2')
})

test('WorkBuddy unified API and legacy ACP model selection',async t=>{
  const run = setup(t)
  const props = {agent:'workbuddy'}
  const options = async () => JSON.parse((await run('','wb',{},'options',props)).body).options
  assert.equal((await options())[0].currentValue,'auto')
  const result = await run('hello','wb',{},'',{...props,model:'pro'})
  assert.equal(result.events.at(-1).type,'RUN_FINISHED')
  assert.equal((await options())[0].currentValue,'pro')
  assert.equal((await run('hi','wb',{'x-deepseek-api-key':'fake'},'',props)).status,400)
  assert.equal((await run('','wb',{},'cancel',props)).status,204)
})

test('QCoder alias shares Qoder thread; Qwen, Kimi and TRAE remain isolated',async t=>{
  const run=setup(t)
  for(const name of ['qcoder','qwen','kimi','trae']){
    const props={agent:name}
    const result=await run('hello','shared',{},'',props)
    assert.equal(result.events[3].delta,'1')
    assert.equal(result.events.at(-1).type,'RUN_FINISHED')
    assert.equal((await run('next','shared',{},name)).events[3].delta,'2')
  }
  assert.equal((await run('next','shared',{},'qoder')).events[3].delta,'3')
  assert.equal((await run(null,'shared',{},'qcoder')).status,204)
  assert.equal((await run('next','shared',{},'qoder')).events[3].delta,'1')
})

test('international CLI adapters use stdio and support both API routes',async t=>{
  const run=setup(t)
  const commands={claude:[],cursor:['--trust','acp'],grok:['agent','stdio'],gemini:['--acp'],copilot:['--acp','--stdio'],opencode:['acp']}
  for(const [agent,args] of Object.entries(commands)){
    assert.deepEqual(engines[agent].args,args)
    const result=await run('hello','shared',{},'',{agent})
    assert.equal(result.events[3].delta,'1')
    assert.equal(result.events.at(-1).type,'RUN_FINISHED')
    assert.equal((await run('again','shared',{},agent)).events[3].delta,'2')
    assert.equal((await run('hi','shared',{'x-deepseek-api-key':'fake'},agent)).status,400)
    assert.equal((await run(null,'shared',{},agent)).status,204)
  }
})

test('Pi alias, multipart user text and final unterminated ACP line',async t=>{
 const run=setup(t)
 const r=await run([{type:'text',text:'一'},{type:'text',text:'二'}],'pi',{},'',{agent:'pi'})
 assert.equal(r.events[2].delta,'一\n二')
 assert.equal((await run('again','pi',{},'piagent')).events[3].delta,'2')
 assert.equal((await run('last-line')).events.at(-1).type,'RUN_FINISHED')
})
test('idle model queries yield capacity to chats but real history is kept',async t=>{
 const run=setup(t,3000,2)
 await run('first')
 for(let i=0;i<4;i++)assert.equal((await run('','options'+i,{},'test/options')).status,200)
 assert.equal((await run('next','b')).status,200)
 assert.equal((await run('next','c')).status,429)
 assert.equal((await run('next')).events[3].delta,'2')
})
import {failure} from '../src/bridge/diagnostics.js'
test('provider failures are classified without returning raw credentials',()=>{
 for(const [text,code] of [['MCP connection failed','ACP_MCP_FAILED'],['HTTP 401','ACP_AUTH_REQUIRED'],['model_not_found','ACP_MODEL_UNAVAILABLE'],['CLI not configured','ACP_CLI_UNAVAILABLE'],['ETIMEDOUT','ACP_NETWORK_ERROR']]){
  const msg=failure('session/new',{code:-32603,message:'Internal error',data:{details:text+' sensitive'}},{mcpServers:[{}]})
  assert.ok(msg.startsWith(code),msg)
  assert.ok(!msg.includes('sensitive'))
 }
})
import {stream} from '../src/bridge/events.js'
test('slow SSE consumers pause ACP rather than dropping the response',async()=>{
 const source=new Readable({read(){}})
 const res=new Writable({highWaterMark:1,write(chunk,enc,next){setImmediate(next)}})
 res.writeHead=()=>{}
 const events=stream(res,'t','r',source)
 assert.ok(source.isPaused())
 await once(res,'drain')
 assert.ok(!source.isPaused())
 events.finish({stopReason:'end_turn'})
 await once(res,'finish')
})

test('OpenCode reports sanitized provider errors on empty end_turn and ignores recovered failures',async t=>{
 const call=setup(t)
 const run=text=>call(text,'open',{},'opencode')
 const recovered=await run('recovered')
 assert.equal(recovered.events.at(-1).type,'RUN_FINISHED')
 const empty=await run('empty-turn')
 assert.match(empty.events.at(-1).message,/ACP_EMPTY_RESPONSE/)
 const auth=await run('empty-auth')
 assert.equal(auth.events.at(-1).type,'RUN_ERROR')
 assert.match(auth.events.at(-1).message,/ACP_AUTH_REQUIRED.*OpenAI.*opencode auth login/)
 assert.doesNotMatch(auth.body,/sensitive/)
})

test('Grok Build aliases share ACP sessions and Cursor is not silently redirected',async t=>{
 const run=setup(t)
 assert.ok(engines.cursor)
 assert.equal(engines.grok.command,process.env.GROK_BIN||'grok')
 assert.equal((await run('first','g',{},'grok-build')).events[3].delta,'1')
 assert.equal((await run('second','g',{},'',{agent:'grok'})).events[3].delta,'2')
 assert.equal((await run('third','g',{},'grokbuild')).events[3].delta,'3')
 assert.equal((await run('old','g',{},'cursor')).events[3].delta,'1')
 assert.equal((await run('old again','g',{},'',{agent:'cursor'})).events[3].delta,'2')
 assert.equal((await run('continue','g',{},'grok')).events[3].delta,'4')
})
