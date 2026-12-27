// Optional integration test. Runs a real ACP CLI against a loopback model, with synthetic credentials.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {createServer} from 'node:http'
import {homedir,tmpdir} from 'node:os'
import {join} from 'node:path'
import {agents} from '../config.js'
import {bridge} from '../server.js'
import {cliPath,inspectEngine} from '../src/runtime/engines.js'
import {protocols} from '../src/runtime/providers.js'

const engine=process.argv[2]||'dsh'
const protocol=process.argv[3]||'chat'
const smokeEngines=['dsh','opencode','claude','codex','piagent','kimi','qoder','workbuddy','trae','grok']
assert.ok(smokeEngines.includes(engine)&&
  protocols[engine].includes(protocol)&&protocol!=='deepseek','Unsupported smoke test combination')
const config={...agents[engine]}
assert.equal(inspectEngine(engine,config)?.state,'installed','Install the selected CLI first')
const root=mkdtempSync(join(tmpdir(),'studio-wire-'))
const work=join(root,'sample.txt')
writeFileSync(work,'fixture-result-5947')
process.env.PATH=cliPath()
const realHome=homedir()
for(const name of Object.keys(process.env)){
  if(/KEY|TOKEN|PASSWORD|SECRET|PROXY|AUTH|ANTHROPIC|OPENAI|GOOGLE|CLAUDE|KIMI|CODEX/.test(name))delete process.env[name]
}
if(!['qoder','workbuddy'].includes(engine))
  Object.assign(process.env,{HOME:root,USERPROFILE:root,XDG_CONFIG_HOME:root,XDG_DATA_HOME:root})
Object.assign(process.env,{
  DSH_HOME:join(root,'dsh'),KIMI_CODE_HOME:join(root,'kimi'),CODEX_HOME:root,
  OPENCODE_DISABLE_DEFAULT_PLUGINS:'true',OPENCODE_DISABLE_MODELS_FETCH:'true',
  OPENCODE_DISABLE_AUTOUPDATE:'true',CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1'})
if(engine==='qoder')process.env.QODER_CONFIG_DIR=join(realHome,'.qoder')
const model=engine==='opencode'?'example/studio-test':'studio-test'
const expected={chat:'/v1/chat/completions',responses:'/v1/responses',anthropic:'/v1/messages'}[protocol]
const checkTool=engine==='dsh'&&protocol==='chat'
let calls=0,readBack=false,failure
function sendChat(res,read){
  function chunk(delta,finish_reason=null){
    res.write('data: '+JSON.stringify({id:'chatcmpl-demo',object:'chat.completion.chunk',created:1760000000,model,
      choices:[{index:0,delta,finish_reason}],usage:finish_reason?{prompt_tokens:2,completion_tokens:3,total_tokens:5}:undefined})+'\n\n')
  }
  if(read){
    chunk({role:'assistant',tool_calls:[{index:0,id:'call_demo',type:'function',
      function:{name:read.function.name,arguments:JSON.stringify({file_path:work})}}]})
    chunk({},'tool_calls')
  }else{
    chunk({role:'assistant',content:''})
    chunk({content:'wire-ok'})
    chunk({},'stop')
  }
  res.end('data: [DONE]\n\n')
}
function sendMessages(event){
  event('message_start',{message:{id:'msg_abc',type:'message',role:'assistant',model,content:[],usage:{input_tokens:2,output_tokens:0}}})
  event('content_block_start',{index:0,content_block:{type:'text',text:''}})
  event('content_block_delta',{index:0,delta:{type:'text_delta',text:'wire-ok'}})
  event('content_block_stop',{index:0})
  event('message_delta',{delta:{stop_reason:'end_turn'},usage:{output_tokens:3}})
  event('message_stop',{})
}
function sendResponses(event){
  const text='wire-ok'
  const item={id:'msg_demo',type:'message',status:'completed',role:'assistant',content:[{type:'output_text',text,annotations:[]}]}
  const response={id:'resp_123',object:'response',model,created_at:1760000000,status:'in_progress',output:[]}
  const position={output_index:0,content_index:0,item_id:item.id}
  event('response.created',{response})
  event('response.output_item.added',{output_index:0,item:{...item,status:'in_progress',content:[]}})
  event('response.content_part.added',{...position,part:{type:'output_text',text:'',annotations:[]}})
  event('response.output_text.delta',{...position,delta:text})
  event('response.output_text.done',{...position,text})
  event('response.output_item.done',{output_index:0,item})
  event('response.completed',{response:{...response,status:'completed',output:[item],usage:{input_tokens:2,output_tokens:3,total_tokens:5}}})
}
const upstream=createServer(async(req,res)=>{
  try{
    if(req.method!=='POST')return res.end(JSON.stringify({data:[{id:model}]}))
    let body=''
    for await(const part of req)body+=part
    const data=JSON.parse(body)
    assert.equal(req.url.split('?')[0],expected)
    assert.equal(data.model,model)
    assert.ok(req.headers.authorization==='Bearer test-only'||req.headers['x-api-key']==='test-only','Credential mismatch')
    const tools=data.tools||[]
    if(tools.length)calls++
    if(!data.stream){
      res.setHeader('content-type','application/json')
      return res.end(JSON.stringify({model,id:'msg_title',type:'message',role:'assistant',
        choices:[{message:{role:'assistant',content:'Fixture'},finish_reason:'stop'}],
        content:[{type:'text',text:'Fixture'}],output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'Fixture',annotations:[]}]}],
        usage:{input_tokens:2,output_tokens:1,total_tokens:3}}))
    }
    const read=checkTool&&calls===1?tools.find(t=>/^read(_file)?$/i.test(t.function?.name)):null
    if(checkTool&&calls===1)assert.ok(read,'Missing read tool')
    if(checkTool&&calls>1)readBack=body.includes('fixture-result-5947')
    res.writeHead(200,{'content-type':'text/event-stream'})
    if(protocol==='chat')return sendChat(res,read)
    const event=(type,fields)=>res.write('event: '+type+'\ndata: '+JSON.stringify({type,...fields})+'\n\n')
    if(protocol==='anthropic')sendMessages(event)
    else sendResponses(event)
    res.end()
  }catch(e){
    failure=e
    res.statusCode=400
    res.end()
  }
})
async function listen(server){
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  return 'http://127.0.0.1:'+server.address().port
}
const proxyTest=process.argv.includes('--proxy-test')
// Separate listeners ensure late retries by the control process cannot be
// attributed to the agent that opted into bypass.
const proxies=[]
async function installTestProxy(){
  const hits=[]
  function record(req){
    const host=(openCodeProxy?'localhost':'127.0.0.1')+':'+upstream.address().port
    if(req.url===host||req.url.startsWith('http://'+host+'/'))hits.push(req.method)
  }
  const proxy=createServer((req,res)=>{
    record(req)
    res.writeHead(403).end()
  })
  proxy.on('connect',(req,socket)=>{
    record(req)
    socket.on('error',()=>socket.destroy())
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
  })
  proxies.push(proxy)
  process.env.HTTP_PROXY=process.env.HTTPS_PROXY=await listen(proxy)
  return hits
}
// The normal OpenCode loopback exception would bypass our mock proxy in both arms.
// Keep the internal server on 127.0.0.1 and use a separate localhost name for the model.
const openCodeProxy=engine==='opencode'&&proxyTest
if(openCodeProxy){
  config.localHttp=false
  config.args=[...config.args,'--print-logs','--log-level','ERROR']
}
const gateway=bridge({agents:{[engine]:{...config,cwd:root}},studioFile:join(root,'registry.json'),token:'local-test',timeout:60000})
try{
  const url=await listen(gateway)
  const upstreamUrl=await listen(upstream)
  const baseUrl=(openCodeProxy?upstreamUrl.replace('127.0.0.1','localhost'):upstreamUrl)+(protocol==='anthropic'?'':'/v1')
  async function post(path,body){
    const res=await fetch(url+path,{method:'POST',headers:{'X-Studio':'1',authorization:'Bearer local-test',
      'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(70000)})
    assert.equal(res.status,200)
    return path==='/ag-ui'?res.text():res.json()
  }
  const provider=await post('/api/studio/providers',{name:'Fixture',baseUrl,protocol,apiKey:'test-only'})
  const profile={name:'Example',engine,providerId:provider.id,model}
  let proxyHits
  if(proxyTest){
    for(const k of Object.keys(process.env))if(/proxy/i.test(k))delete process.env[k]
    if(openCodeProxy)process.env.NO_PROXY='127.0.0.1'
    const controlHits=await installTestProxy()
    const control=await post('/api/studio/agents',profile)
    await post('/ag-ui',{threadId:'control',runId:'probe',forwardedProps:{agentId:control.agentId},
      messages:[{role:'user',content:'Connectivity check'}]})
    console.log(engine,'control proxy hits',controlHits,'direct tool requests',calls)
    assert.ok(controlHits.length>0&&calls===0,'Control did not use the test proxy exclusively')
    // Codex retries for several seconds. End the control session so its late
    // attempts cannot reach the next proxy and count against the bypass check.
    const released=await fetch(url+'/ag-ui/cancel',{method:'POST',headers:{authorization:'Bearer local-test','content-type':'application/json'},
      body:JSON.stringify({threadId:'control',forwardedProps:{agentId:control.agentId}})})
    assert.equal(released.status,204)
    await new Promise(resolve=>setTimeout(resolve,500))
    proxyHits=await installTestProxy()
  }
  const {agentId}=await post('/api/studio/agents',{...profile,name:'Direct',modelDirect:proxyTest})
  const result=await post('/ag-ui',{threadId:'wire',runId:'one',forwardedProps:{agentId},
    messages:[{role:'user',content:'Read the fixture and reply briefly.'}]})
  if(failure)throw failure
  if(proxyTest){
    console.log(engine,'bypass proxy hits',proxyHits,'direct tool requests',calls)
    assert.deepEqual(proxyHits,[])
  }
  assert.match(result,/RUN_FINISHED/)
  assert.match(result,/wire-ok/)
  if(!['workbuddy','trae','grok','qoder'].includes(engine))
    assert.ok(calls>0,'Expected engine tools on the upstream request')
  if(checkTool){
    assert.ok(readBack,'Missing tool result in the second request')
    assert.match(result,/acp\.tool_call/)
  }
  console.log(engine,protocol,'passed',calls,'requests with tools')
}finally{
  gateway.shutdown()
  for(const proxy of proxies){proxy.closeAllConnections();proxy.close()}
  upstream.closeAllConnections()
  upstream.close()
  rmSync(root,{recursive:true,force:true,maxRetries:5})
}
