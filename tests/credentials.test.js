import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,unlinkSync,rmdirSync,statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {studio} from '../src/studio/studio.js'
import {failure} from '../src/bridge/diagnostics.js'

function setup(t,engines=['dsh']){
 const dir=mkdtempSync(join(tmpdir(),'auth-'))
 const file=join(dir,'registry.json'),key=join(dir,'credentials.key')
 t.after(()=>{unlinkSync(file);unlinkSync(key);rmdirSync(dir)})
 const load=()=>studio(file,Object.fromEntries(engines.map(id=>[id,{cwd:dir,command:process.execPath}])),()=>{})
 let db=load()
 async function call(path,body,status=200){
  let result
  await db.handle({method:body?'POST':'GET',url:'/api/studio'+path},body,(code,data)=>{assert.equal(code,status);result=data})
  assert.doesNotMatch(JSON.stringify(result),/fake-secret|sealed/)
  return result
 }
 return {call,reload(){
  assert.doesNotMatch(readFileSync(file,'utf8'),/fake-secret/)
  if(process.platform!=='win32')assert.equal(statSync(key).mode&0o777,0o600)
  return db=load()
 }}
}
test('MCP credentials are write-only, endpoint-bound and passed to ACP',async t=>{
 const {call,reload}=setup(t)
 const m=await call('/mcp',{name:'docs',authType:'bearer',url:'https://example.org/mcp',credential:'fake-secret'})
 assert.ok(m.hasCredential)
 await call('')
 const db=reload()
 const config=()=>db.runtime({skills:[],mcp:[m.id],engine:'dsh'}).mcpServers[0]
 assert.deepEqual(config().headers,[{name:'Authorization',value:'Bearer fake-secret'}])
 const path='/mcp/'+m.id
 await call(path,{...m,name:'renamed'})
 await call(path,{...m,url:'https://example.org/new'},422)
 await call('/mcp/test',{...m,url:'https://example.org/new'},422)
 await call(path,{...m,authType:'header',headerName:'Host',credential:'fake-secret'},422)
 await call(path,{...m,authType:'header',headerName:'X-API-Key',credential:'fake-secret2'})
 assert.deepEqual(config().headers,[{name:'X-API-Key',value:'fake-secret2'}])
 await call(path,{...m,authType:'none'})
 assert.deepEqual(config().headers,[])
})
test('DeepSeek key can be tested, kept, rotated and removed without exposing it',async t=>{
 const {call,reload}=setup(t)
 const a=await call('/agents',{name:'Test',engine:'dsh',apiKey:'fake-secret'})
 assert.equal(a.hasApiKey,true)
 await call('')
 const db=reload(),path='/agents/'+a.agentId
 const key=()=>db.agentKey(db.find(a.agentId))
 await call(path,{...a,apiKey:''})
 assert.equal(key(),'fake-secret')
 await call(path,{...a,apiKey:'fake-secret2'})
 assert.equal(key(),'fake-secret2')
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(url,'https://api.deepseek.com/models')
  assert.equal(init.headers.Authorization,'Bearer fake-secret2')
  return Response.json({data:[{}]})
 })
 assert.equal((await call('/dsh/test',{agentId:a.agentId})).count,1)
 await call(path,{...a,clearApiKey:true})
 assert.equal(key(),undefined)
})
test('distinguish subscription and provider credentials from generic ACP failures',()=>{
 const err={code:-32603,data:{details:'Authentication failed: api key is invalid'}}
 assert.match(failure('session/prompt',err,{isDsh:true}),/DeepSeek API Key/)
 assert.match(failure('session/prompt',{code:-32603,message:'Internal error: turn failed: Not Found'},{isDsh:true}),/ACP_MODEL_UNAVAILABLE/)
 assert.match(failure('session/prompt',{code:-32000},{subscriptionDenied:true}),/ACP_SUBSCRIPTION_REQUIRED/)
})

test('DSH direct connection is scoped to selected HTTP services and separate from ACP payload',async t=>{
 const {call,reload}=setup(t)
 const m=await call('/mcp',{name:'docs',authType:'bearer',url:'https://example.org/mcp',credential:'fake-secret'})
 const db=reload()
 const config=(engine='dsh')=>db.runtime({skills:[],mcp:[m.id],cwd:process.cwd(),engine})
 assert.deepEqual(config().directEndpoints,[])
 await call('/mcp/'+m.id,{...m,dshDirect:true})
 assert.deepEqual(config().directEndpoints,['example.org:443'])
 assert.deepEqual(config('codex').directEndpoints,[])
 assert.equal(config().mcpServers[0].dshDirect,undefined)
 assert.equal(config().mcpServers[0].headers[0].value,'Bearer fake-secret')
 await call('/mcp/'+m.id,{...m,dshDirect:true,url:'http://*,other.example:80',authType:'none'},422)
 await call('/mcp/'+m.id,{...m,dshDirect:false})
 assert.deepEqual(config().directEndpoints,[])
})

test('DSH model proxy bypass follows the agent and its selected provider only',async t=>{
 const {call,reload}=setup(t)
 const create=name=>call('/providers',{name,baseUrl:'https://'+name+'.example:8443/v1',protocol:'chat',apiKey:'fake-secret'})
 const p=await create('first'),other=await create('second')
 const m=await call('/mcp',{name:'docs',url:'https://docs.example/mcp',dshDirect:true})
 const a=await call('/agents',{name:'DSH',engine:'dsh',providerId:p.id,model:'test',mcp:[m.id]})
 const path='/agents/'+a.agentId
 const direct=()=>{const db=reload();return db.runtime(db.find(a.agentId)).directEndpoints}
 assert.deepEqual(direct(),['docs.example:443'])
 await call(path,{...a,modelDirect:'false'},422)
 await call(path,{...a,modelDirect:true})
 assert.deepEqual(direct(),['docs.example:443','first.example:8443'])
 await call(path,{...a,name:'renamed'})
 assert.deepEqual(direct(),['docs.example:443','first.example:8443'])
 await call(path,{...a,modelDirect:false})
 assert.deepEqual(direct(),['docs.example:443'])
 await call(path,{...a,modelDirect:true})
 await call(path,{...a,providerId:other.id})
 assert.deepEqual(direct(),['docs.example:443'])
 assert.match(failure('session/prompt',{data:'connection error'},{providerEngine:'dsh',isDsh:true}),/模型请求绕过代理/)
})

test('DSH MCP startup checks only the failed direct endpoint, without leaking credentials',async()=>{
 const {createServer}=await import('node:net')
 const {once}=await import('node:events')
 const {explainMcpFailure}=await import('../src/bridge/diagnostics.js')
 const {probe}=await import('../adapters/mcp/probe.js')
 const server=createServer()
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const endpoint='127.0.0.1:'+server.address().port
 await new Promise(resolve=>server.close(resolve))
 const mcp={name:'test',type:'http',url:'http://'+endpoint+'/private',headers:[]}
 const session={isDsh:true,providerEngine:'dsh',mcpServers:[{name:'other'},mcp],directEndpoints:[endpoint]}
 const error={code:-32603,data:{details:'mcp-client(test): initial connection or tool synchronization failed'}}
 const msg=failure('session/new',error,session)
 const hint=await explainMcpFailure(error,session,msg)
 assert.match(hint,/^ACP_MCP_FAILED: .*ECONNREFUSED.* · test$/)
 assert.doesNotMatch(hint,/private|127\.0\.0\.1/)
 await assert.rejects(probe(mcp),/ECONNREFUSED/)
 assert.equal(await explainMcpFailure(error,{...session,directEndpoints:[]},msg),msg+' · test')
 assert.match(failure('session/new',{message:'MCP HTTP 401 secret'},session),/^ACP_MCP_FAILED: MCP 授权失败/)
 assert.equal(failure('session/prompt',{message:'HTTP 401'},session),'模型服务认证失败，请检查 API Key')
})

test('model proxy bypass is opt-in and scoped to the engine and provider',async t=>{
 const {protocols}=await import('../src/runtime/providers.js')
 const {call,reload}=setup(t,Object.keys(protocols))
 const providers=new Map()
 for(const [engine,supported] of Object.entries(protocols)){
  if(!supported.length)continue
  const protocol=supported[0]
  if(!providers.has(protocol))providers.set(protocol,await call('/providers',{
   name:protocol,baseUrl:'https://proxy-test.example:8443/v1',protocol,apiKey:'fake-secret'
  }))
  const a=await call('/agents',{engine,name:'test-'+engine,model:'fixture',providerId:providers.get(protocol).id})
  const path='/agents/'+a.agentId
  const direct=()=>{const db=reload();return db.runtime(db.find(a.agentId)).directEndpoints}
  assert.deepEqual(direct(),[])
  const saved=await call(path,{...a,modelDirect:true})
  assert.equal(saved.modelDirect,true)
  assert.deepEqual(direct(),[['codex','opencode'].includes(engine)?'proxy-test.example':'proxy-test.example:8443'])
  if(engine==='piagent'){
   await call(path,{...a,engine:'opencode'})
   assert.deepEqual(direct(),[])
  }
  await call(path,{...a,modelDirect:false})
  assert.deepEqual(direct(),[])
 }
 const network=direct=>failure('session/prompt',{message:'ECONNRESET'},{providerEngine:'piagent',modelDirect:direct})
 assert.match(network(false),/模型请求绕过代理/)
 assert.doesNotMatch(network(true),/开启/)
})

test('child proxy settings keep existing exclusions and reject wildcard injection',async()=>{
 const {proxyEndpoint,addProxyExceptions}=await import('../src/runtime/proxy.js')
 const parent={no_proxy:'internal, localhost',NO_PROXY:'other,internal',HTTPS_PROXY:'http://proxy.invalid:1087'}
 const child={...parent}
 addProxyExceptions(child,['example.org:443','localhost'])
 assert.equal(child.NO_PROXY,'internal,localhost,other,example.org:443')
 assert.equal(child.NO_PROXY,child.no_proxy)
 assert.equal(child.HTTPS_PROXY,parent.HTTPS_PROXY)
 assert.equal(parent.NO_PROXY,'other,internal')
 const wildcard={NO_PROXY:'*'}
 addProxyExceptions(wildcard,['example.org:443'])
 assert.equal(wildcard.no_proxy,'*')
 assert.equal(proxyEndpoint('https://Example.org/v1'),'example.org:443')
 assert.equal(proxyEndpoint('http://[::1]:8000/v1'),'[::1]:8000')
 assert.throws(()=>proxyEndpoint('https://*,example.org/v1','codex'))
})
