import {rm} from 'node:fs/promises'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,existsSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {once} from 'node:events'
import {agents} from '../config.js'
import {bridge} from '../server.js'
import {configureProvider,prepareProvider,protocols,dshImageInput} from '../src/runtime/providers.js'
import {chatRequest} from '../src/runtime/codex-chat.js'
import {selectProviderModel} from '../src/bridge/options.js'

const key='dummy-provider-credential'
const baseUrl='https://example.invalid/v1'
const root='/api/studio/providers'
test('each configured engine declares supported protocols and keeps keys out of files and arguments',async()=>{
  for(const engine of Object.keys(agents)){
    assert.ok(Object.hasOwn(protocols,engine),engine)
    for(const protocol of protocols[engine]){
      const env={},args=[]
      const cleanup=configureProvider(await prepareProvider({engine,model:'test-v1',baseUrl,key,protocol}),env,args)
      const file=env.CODEX_HOME?join(env.CODEX_HOME,'config.toml'):
        env.PI_CODING_AGENT_DIR?join(env.PI_CODING_AGENT_DIR,'models.json'):
        env.QODER_CONFIG_DIR?join(env.QODER_CONFIG_DIR,'settings.json'):
        env.CODEBUDDY_CONFIG_DIR?join(env.CODEBUDDY_CONFIG_DIR,'models.json'):
        env.GROK_HOME?join(env.GROK_HOME,'config.toml'):
        env.TRAE_HOME?join(env.TRAE_HOME,'traecli.toml'):
        env.COPILOT_PROVIDERS_CONFIG||args.find(x=>x.endsWith('.yml'))
      try{
        assert.ok(Object.values(env).includes(key),engine)
        assert.ok(!JSON.stringify(args).includes(key))
        if(file)assert.ok(!readFileSync(file,'utf8').includes(key))
        if(engine==='codex'){
          const provider=JSON.parse(env.CODEX_CONFIG).model_providers.buildify
          assert.equal(provider.wire_api,'responses')
          assert.equal(provider.base_url.startsWith('http://127.0.0.1:'),protocol==='chat')
          const catalogPath=JSON.parse(env.CODEX_CONFIG).model_catalog_json
          assert.ok(readFileSync(file,'utf8').includes('model_catalog_json = '+JSON.stringify(catalogPath)))
          const [entry]=JSON.parse(readFileSync(catalogPath,'utf8')).models
          assert.equal(entry.slug,'test-v1')
          assert.equal(entry.context_window,131072)
          assert.ok(entry.base_instructions.startsWith('You are a coding agent running in the Codex CLI'))
          assert.ok(!readFileSync(catalogPath,'utf8').includes(key))
        }
        if(engine==='opencode')assert.equal(JSON.parse(env.OPENCODE_CONFIG_CONTENT).model,'buildify/test-v1')
        if(engine==='copilot'){
          const settings=JSON.parse(readFileSync(file,'utf8'))
          assert.deepEqual(settings,{providers:[],models:[]})
        }
        if(engine==='qoder'){
          const settings=JSON.parse(readFileSync(file,'utf8'))
          assert.equal(settings.providers.buildify.apiKey,'$BUILDIFY_MODEL_KEY')
          assert.equal(settings.providers.buildify.protocol,({chat:'openai',responses:'openai-responses',anthropic:'anthropic'})[protocol])
          assert.equal(settings.model.name,'buildify/test-v1')
          assert.ok(args.includes('--config-dir'))
        }
        if(engine==='workbuddy'){
          const models=JSON.parse(readFileSync(file,'utf8'))
          assert.equal(models.models[0].apiKey,'${BUILDIFY_MODEL_KEY}')
          assert.equal(models.models[0].id,'test-v1')
          assert.equal(env.CODEBUDDY_MODEL,'test-v1')
          if(protocol==='chat')assert.equal(models.models[0].url,baseUrl+'/chat/completions')
          else assert.equal(models.models[0].api,'openai-responses')
          assert.equal(env.CODEBUDDY_CONFIG_DIR.startsWith(tmpdir()),true)
        }
        if(engine==='grok'){
          const text=readFileSync(file,'utf8')
          assert.match(text,/env_key = "BUILDIFY_MODEL_KEY"/)
          assert.match(text,new RegExp('api_backend = "'+({chat:'chat_completions',responses:'responses',anthropic:'messages'})[protocol]+'"'))
        }
        if(engine==='trae'){
          const text=readFileSync(file,'utf8')
          assert.match(text,/env_key = "BUILDIFY_MODEL_KEY"/)
          assert.match(text,new RegExp('wire_api = "'+({chat:'chat_completions',responses:'responses',anthropic:'anthropic_messages'})[protocol]+'"'))
        }
      }finally{cleanup()}
      if(file)assert.equal(existsSync(file),false)
    }
  }
  assert.throws(()=>configureProvider({engine:'cursor',protocol:'chat'}, {},[]))
  assert.throws(()=>configureProvider({engine:'codex',protocol:'anthropic'}, {},[]))
})

test('Codex chat bridge converts requests and streams text, reasoning and tool calls back',async t=>{
  const {createServer}=await import('node:http')
  const seen=[]
  const upstream=createServer(async(req,res)=>{
    if(req.method==='GET')return res.end(JSON.stringify({data:[{id:'m',context_length:65536}]}))
    let body=''
    for await(const part of req)body+=part
    seen.push([req.url,req.headers.authorization,JSON.parse(body)])
    res.writeHead(200,{'content-type':'text/event-stream'})
    const chunk=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({choices:[{index:0,delta,finish_reason}]})+'\n\n')
    if(seen.length===1){
      chunk({reasoning_content:'先看文件'})
      chunk({tool_calls:[{index:0,id:'call_1',function:{name:'exec_command',arguments:'{"cmd":'}}]})
      chunk({tool_calls:[{index:0,function:{arguments:'"cat a.txt"}'}}]})
      chunk({},'tool_calls')
    }else{
      chunk({content:'wire-'})
      chunk({content:'ok'})
      chunk({},'stop')
    }
    res.end('data: [DONE]\n\n')
  })
  upstream.listen(0,'127.0.0.1')
  await once(upstream,'listening')
  t.after(()=>upstream.close())
  const provider=await prepareProvider({engine:'codex',protocol:'chat',model:'m',key,baseUrl:'http://127.0.0.1:'+upstream.address().port+'/v1'})
  t.after(()=>provider.bridge.close())
  const ask=input=>fetch(provider.bridge.baseUrl+'/responses',{method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},
    body:JSON.stringify({model:'m',stream:true,instructions:'sys',input,tools:[{type:'function',name:'exec_command',parameters:{type:'object'}},
      {type:'namespace',name:'multi_agent_v1',tools:[{type:'function',name:'wait_agent'}]},{type:'web_search'}]})})
  const events=async res=>(await res.text()).split('\n').filter(l=>l.startsWith('data:')).map(l=>JSON.parse(l.slice(5)))
  assert.equal((await fetch(provider.bridge.baseUrl+'/responses',{method:'POST',headers:{authorization:'Bearer wrong'}})).status,401)
  const first=await events(await ask([{type:'message',role:'developer',content:[{type:'input_text',text:'rules'}]},
    {type:'message',role:'user',content:[{type:'input_text',text:'read'}]}]))
  assert.deepEqual(first.map(e=>e.type).filter(x=>x!=='response.in_progress'),['response.created','response.output_item.added','response.reasoning_summary_text.delta',
    'response.output_item.done','response.output_item.added','response.function_call_arguments.delta','response.function_call_arguments.delta',
    'response.function_call_arguments.done','response.output_item.done','response.completed'])
  const call=first.at(-1).response.output.at(-1)
  assert.deepEqual([call.type,call.call_id,call.name,call.arguments],['function_call','call_1','exec_command','{"cmd":"cat a.txt"}'])
  assert.equal(first.at(-1).response.output[0].summary[0].text,'先看文件')
  const [url,auth,sent]=seen[0]
  assert.deepEqual([url,auth],['/v1/chat/completions','Bearer '+key])
  assert.deepEqual(sent.messages.map(m=>[m.role,m.content]),[['system','sys\n\nrules'],['user','read']])
  assert.deepEqual(sent.tools.map(x=>x.function.name),['exec_command','wait_agent'])
  const second=await events(await ask([{type:'function_call',call_id:'call_1',name:'exec_command',arguments:'{}'},
    {type:'function_call_output',call_id:'call_1',output:'fixture'}]))
  assert.equal(second.filter(e=>e.type==='response.output_text.delta').map(e=>e.delta).join(''),'wire-ok')
  assert.equal(second.at(-1).type,'response.completed')
  assert.equal(provider.contextWindow,65536)
  assert.deepEqual(seen[1][2].messages.map(m=>m.role),['system','assistant','tool'])
  assert.equal(seen[1][2].messages[2].tool_call_id,'call_1')
})

test('Codex context window comes from provider model data within safe bounds',async t=>{
  const {contextWindow}=await import('../src/runtime/providers.js')
  assert.equal(contextWindow(undefined),131072)
  assert.equal(contextWindow({context_length:1048576}),1048576)
  assert.equal(contextWindow({limit:{context_window:262144}}),262144)
  assert.equal(contextWindow({max_model_len:4096,context_length:2000000}),1048576)
  const {createServer}=await import('node:http')
  const server=createServer((req,res)=>{
    assert.equal(req.headers.authorization,'Bearer '+key)
    res.end(JSON.stringify({data:[{id:'other',context_length:8192},{id:'zai-org/GLM',context_length:202752}]}))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const ready=await prepareProvider({engine:'codex',protocol:'chat',model:'zai-org/GLM',key,baseUrl:'http://127.0.0.1:'+server.address().port+'/v1'})
  ready.bridge.close()
  assert.equal(ready.contextWindow,202752)
  assert.equal((await prepareProvider({engine:'codex',protocol:'responses',model:'missing',key,baseUrl:'http://127.0.0.1:9/v1'})).contextWindow,undefined)
})

test('chat request conversion keeps images and merges tool results',()=>{
  const body=chatRequest({model:'m',input:[
    {type:'message',role:'user',content:[{type:'input_text',text:'look'},{type:'input_image',image_url:'data:image/png;base64,AAAA'}]},
    {type:'function_call',call_id:'a',name:'x',arguments:'{}'},{type:'function_call',call_id:'b',name:'y',arguments:'{}'},
    {type:'function_call_output',call_id:'a',output:[{type:'input_text',text:'ra'}]}]})
  assert.deepEqual(body.messages[0].content.map(p=>p.type),['text','image_url'])
  assert.deepEqual(body.messages[1].tool_calls.map(c=>c.id),['a','b'])
  assert.deepEqual(body.messages[2],{role:'tool',tool_call_id:'a',content:'ra'})
})

test('model selection checks the ACP provider and rejects silent substitution',async()=>{
  for(const [engine,id] of [['piagent','buildify/test'],['qoder','buildify/test'],['kimi','__kimi_env_model__'],['dsh','["deepseek-official","test"]'],['claude','test'],['workbuddy','custom-local:test'],['trae','test'],['qwen','$runtime|openai|test(openai)']]){
    const session={providerProtocol:engine==='dsh'?'deepseek':'chat',options:[{id:'model',currentValue:id,options:[{value:id,name:'test'}]}]}
    await selectProviderModel(session,engine,'test')
    await assert.rejects(selectProviderModel(session,engine,'different'))
  }
  const nested={providerProtocol:'chat',options:[{id:'model',currentValue:'$runtime|openai|deepseek/deepseek-v4-flash(openai)',options:[{value:'$runtime|openai|deepseek/deepseek-v4-flash(openai)',name:'deepseek/deepseek-v4-flash'}]}]}
  await selectProviderModel(nested,'qwen','deepseek/deepseek-v4-flash')
  await assert.rejects(selectProviderModel(nested,'qwen','deepseek-v4-flash'))
  await assert.rejects(selectProviderModel({options:[]},'codex','missing'))
})

test('shared profiles are admin-only, bind compatible models and invalidate sessions after key rotation',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'studio-shared-'))
  const studioFile=join(dir,'registry.json')
  const mock={command:process.execPath,args:[resolve('fixtures/agent.js'),'--acp'],cwd:process.cwd()}
  const gateway=bridge({agents:{claude:mock,codex:mock},studioFile,token:'external',adminToken:'admin'})
  t.after(()=>{gateway.shutdown();return rm(dir,{recursive:true,force:true,maxRetries:8})})
  gateway.listen(0,'127.0.0.1')
  await once(gateway,'listening')
  async function call(path,body,status=200,token=path.startsWith('/api/studio')?'admin':'external'){
    const res=await fetch('http://127.0.0.1:'+gateway.address().port+path,{
      method:body===null?'DELETE':body?'POST':'GET',
      headers:{'X-Studio':'1',authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(6000)
    })
    const text=await res.text()
    assert.equal(res.status,status,text)
    assert.ok(!text.includes(key)&&!text.includes('sealedKey'))
    return text.startsWith('data:')?text:JSON.parse(text)
  }
  const input={name:'Example',baseUrl,protocol:'anthropic',apiKey:key}
  await call(root,input,401,'external')
  const saved=await call(root,input)
  assert.ok(saved.hasApiKey)
  assert.equal((await call('/api/studio')).providers[0].id,saved.id)
  assert.ok(!readFileSync(studioFile,'utf8').includes(key))
  const profile={name:'Test',providerId:saved.id,engine:'claude',model:'pro'}
  const path='/api/studio/agents'
  await call(path,{...profile,engine:'codex'},422)
  await call(path,{...profile,model:''},422)
  await call(path,{...profile,providerId:'missing'},422)
  const a=await call(path,profile)
  const b=await call(path,{...profile,name:'Another'})
  const url=root+'/'+saved.id
  await call(url,null,409)
  await call(url,{...saved,clearApiKey:true},422)
  await call(url,{...input,baseUrl:'https://another.invalid'},422)
  await call(root+'/models',{...saved,baseUrl:'https://another.invalid'},422)
  const args={threadId:'demo',forwardedProps:{agentId:a.agentId}}
  const result=await call('/ag-ui/options',args)
  assert.equal(result.options[0].currentValue,'pro')
  const answer=await call('/ag-ui',{...args,runId:'one',messages:[{role:'user',content:'hi'}]})
  assert.match(answer,/RUN_FINISHED/)
  assert.equal((await call('/health')).sessions,1)
  await call(url,{...input,apiKey:key+'-rotated'})
  assert.equal((await call('/health')).sessions,0)
  for(const agent of [a,b])await call(path+'/'+agent.agentId,null)
  await call(url,null)
  assert.deepEqual((await call('/api/studio')).providers,[])
})

test('model discovery uses the selected protocol, path and credential header',async t=>{
  const {createServer}=await import('node:http')
  const {listModels}=await import('../src/bridge/model-catalog.js')
  const calls=[]
  const provider=createServer((req,res)=>{
    calls.push([req.url,req.headers.authorization,req.headers['x-api-key'],req.headers['x-goog-api-key']])
    res.end(JSON.stringify({data:[{id:'sample'}],models:[{name:'models/sample'}]}))
  })
  provider.listen(0,'127.0.0.1')
  await once(provider,'listening')
  t.after(()=>provider.close())
  for(const protocol of ['chat','responses','deepseek','anthropic','gemini']){
    assert.deepEqual(await listModels('http://127.0.0.1:'+provider.address().port,key,protocol),{models:['sample']})
  }
  assert.deepEqual(calls,[
    ...Array(3).fill(['/models','Bearer '+key,undefined,undefined]),
    ['/v1/models',undefined,key,undefined],['/v1beta/models',undefined,undefined,key]
  ])
})

test('Anthropic model discovery falls back to the API root when the compatibility path has no model list',async t=>{
  const {createServer}=await import('node:http')
  const {listModels}=await import('../src/bridge/model-catalog.js')
  const calls=[]
  const provider=createServer((req,res)=>{
    calls.push(req.url)
    if(req.url!=='/v1/models'){res.statusCode=404;return res.end('{}')}
    res.end(JSON.stringify({data:[{id:'deepseek-flash'},{id:'deepseek-v4-pro'}]}))
  })
  provider.listen(0,'127.0.0.1')
  await once(provider,'listening')
  t.after(()=>provider.close())
  const origin='http://127.0.0.1:'+provider.address().port
  assert.deepEqual(await listModels(origin+'/anthropic',key,'anthropic'),{models:['deepseek-flash','deepseek-v4-pro']})
  assert.deepEqual(calls,['/anthropic/v1/models','/v1/models'])
  const rootOnly=createServer((req,res)=>{
    calls.push([req.url,req.headers.authorization,req.headers['x-api-key']])
    if(req.url!=='/models'){res.statusCode=404;return res.end('{}')}
    res.end(JSON.stringify({data:[{id:'deepseek-flash'}]}))
  })
  rootOnly.listen(0,'127.0.0.1')
  await once(rootOnly,'listening')
  t.after(()=>rootOnly.close())
  calls.length=0
  assert.deepEqual(await listModels('http://127.0.0.1:'+rootOnly.address().port+'/anthropic',key,'anthropic'),{models:['deepseek-flash']})
  assert.deepEqual(calls,[
    ['/anthropic/v1/models',undefined,key],
    ['/v1/models','Bearer '+key,key],
    ['/models','Bearer '+key,key]
  ])
  const missing=createServer((req,res)=>{calls.push(req.url);res.statusCode=404;res.end('{}')})
  missing.listen(0,'127.0.0.1')
  await once(missing,'listening')
  t.after(()=>missing.close())
  calls.length=0
  await assert.rejects(listModels('http://127.0.0.1:'+missing.address().port,key,'anthropic'),/请检查服务地址/)
  assert.deepEqual(calls,['/v1/models'])
})

test('DSH native profiles use the requested protocol, isolated from the official route',async()=>{
  for(const [protocol,api] of Object.entries({chat:'openai-completions',responses:'openai-responses',anthropic:'anthropic-messages',deepseek:null})){
    const args=[],env={}
    const model='deepseek-v4-pro'
    const cleanup=configureProvider({engine:'dsh',model,protocol,baseUrl,key},env,args)
    try{
      const [plugin,acp]=JSON.parse(readFileSync(args.at(-1),'utf8'))
      const route=api?'buildify':'deepseek-official'
      assert.equal(plugin.id,api?'llm-pi-ai':'llm-deepseek')
      const settings=api?plugin.config.providers.buildify:plugin.config
      assert.equal(settings.baseURL,baseUrl)
      assert.equal(env[settings.apiKeyEnv],key)
      if(!api){
        const official=[],officialEnv={}
        const done=configureProvider({engine:'dsh',model,protocol,baseUrl:'https://api.deepseek.com',key},officialEnv,official)
        try{
          assert.equal(JSON.parse(readFileSync(official.at(-1),'utf8'))[0].config.baseURL,'https://api.deepseek.com/anthropic')
        }finally{done()}
      }
      if(api)assert.equal(settings.api,api)
      assert.deepEqual(settings.models,[{id:model,name:model}])
      assert.deepEqual(acp.config,{provider:route,model})
      const other=JSON.stringify([api?'deepseek-official':'buildify',model])
      const target=JSON.stringify([route,model])
      const option={id:'model',currentValue:other,options:[{value:other}]}
      const session={providerProtocol:protocol,options:[option],request:async(method,params)=>{
        assert.equal(method,'session/set_config_option')
        assert.equal(params.value,target)
        return {configOptions:[{...option,currentValue:target}]}
      }}
      await assert.rejects(selectProviderModel(session,'dsh',model))
      option.options.push({value:target})
      await selectProviderModel(session,'dsh',model)
      assert.equal(session.options[0].currentValue,target)
    }finally{cleanup()}
  }
})

test('DSH provider catalogs declare image input except for known text-only DeepSeek models',()=>{
  assert.equal(dshImageInput('deepseek-flash'),true)
  assert.equal(dshImageInput('deepseek/deepseek-flash'),true)
  assert.equal(dshImageInput('deepseek-v4-pro'),false)
  assert.equal(dshImageInput('deepseek/deepseek-v4-flash'),false)
  for(const [protocol,model,image] of [
    ['deepseek','deepseek-flash',true],
    ['deepseek','deepseek-v4-flash',false],
    ['chat','gpt-4o',true],
    ['anthropic','claude-sonnet',true]
  ]){
    const args=[],env={}
    const cleanup=configureProvider({engine:'dsh',model,protocol,baseUrl,key},env,args)
    try{
      const [plugin]=JSON.parse(readFileSync(args.at(-1),'utf8'))
      const entry=protocol==='deepseek'?plugin.config.models[0]:plugin.config.providers.buildify.models[0]
      assert.equal(entry.id,model)
      if(protocol==='deepseek')assert.deepEqual(entry.inputModalities,image?['text','image']:undefined)
      else assert.deepEqual(entry.input,image?['text','image']:undefined)
    }finally{cleanup()}
  }
})

test('Pi and OpenCode resolve provider credentials via native environment references',()=>{
  for(const engine of ['piagent','opencode']){
    const env={}
    const cleanup=configureProvider({engine,model:'fixture',protocol:'anthropic',baseUrl,key},env,[])
    try{
      if(engine==='piagent'){
        const config=JSON.parse(readFileSync(join(env.PI_CODING_AGENT_DIR,'models.json'),'utf8'))
        assert.equal(config.providers.buildify.apiKey,'$BUILDIFY_MODEL_KEY')
      }else{
        const route=JSON.parse(env.OPENCODE_CONFIG_CONTENT).provider.buildify
        assert.equal(route.npm,'@ai-sdk/anthropic')
        assert.equal(route.options.baseURL,baseUrl+'/v1')
        assert.deepEqual(route.env,['BUILDIFY_MODEL_KEY'])
        assert.equal(route.options.apiKey,undefined)
      }
      assert.equal(env.BUILDIFY_MODEL_KEY,key)
    }finally{cleanup()}
  }
})

test('WorkBuddy, Grok and TRAE keep provider keys in the environment',()=>{
  for(const engine of ['workbuddy','grok','trae']){
    const env={},args=[]
    const cleanup=configureProvider({engine,model:'fixture/model',protocol:engine==='workbuddy'?'chat':'responses',baseUrl,key},env,args)
    try{
      const file=engine==='workbuddy'?join(env.CODEBUDDY_CONFIG_DIR,'models.json'):
        engine==='grok'?join(env.GROK_HOME,'config.toml'):join(env.TRAE_HOME,'traecli.toml')
      const text=readFileSync(file,'utf8')
      assert.equal(env.BUILDIFY_MODEL_KEY,key)
      assert.ok(!text.includes(key))
      assert.ok(!JSON.stringify(args).includes(key))
      if(engine==='workbuddy')assert.equal(JSON.parse(text).models[0].url,baseUrl+'/chat/completions')
      if(engine==='grok')assert.match(text,/\[model\."fixture\/model"\]/)
      if(engine==='trae')assert.match(text,/model_provider = "buildify"/)
    }finally{cleanup()}
  }
  for(const engine of ['grok','trae']){
    const env={}
    const cleanup=configureProvider({engine,model:'claude',protocol:'anthropic',baseUrl:'https://example.invalid',key},env,[])
    try{
      const text=readFileSync(engine==='grok'?join(env.GROK_HOME,'config.toml'):join(env.TRAE_HOME,'traecli.toml'),'utf8')
      assert.match(text,/base_url = "https:\/\/example.invalid\/v1"/)
    }finally{cleanup()}
  }
})

test('Qoder uses a session config directory and keeps the API key in the environment',()=>{
  const source=mkdtempSync(join(tmpdir(),'qoder-src-'))
  const env={QODER_CONFIG_DIR:source}
  const args=[]
  writeFileSync(join(source,'settings.json'),JSON.stringify({language:'Chinese',providers:{keep:{protocol:'openai'}}}))
  const cleanup=configureProvider({engine:'qoder',model:'fixture',protocol:'chat',baseUrl,key},env,args)
  try{
    const settings=JSON.parse(readFileSync(join(env.QODER_CONFIG_DIR,'settings.json'),'utf8'))
    assert.equal(settings.language,'Chinese')
    assert.equal(settings.providers.keep.protocol,'openai')
    assert.equal(settings.providers.buildify.baseUrl,baseUrl)
    assert.equal(settings.providers.buildify.apiKey,'$BUILDIFY_MODEL_KEY')
    assert.equal(settings.model.name,'buildify/fixture')
    assert.deepEqual(args,['--config-dir',env.QODER_CONFIG_DIR])
    assert.notEqual(env.QODER_CONFIG_DIR,source)
    assert.equal(env.BUILDIFY_MODEL_KEY,key)
    assert.ok(!readFileSync(join(env.QODER_CONFIG_DIR,'settings.json'),'utf8').includes(key))
    assert.equal(JSON.parse(readFileSync(join(source,'settings.json'),'utf8')).providers.buildify,undefined)
  }finally{
    cleanup()
    rmSync(source,{recursive:true,force:true})
  }
})

test('retired profiles require an explicit engine and keep their ID after editing',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'studio-retired-'))
  const studioFile=join(dir,'registry.json')
  const {writeFileSync}=await import('node:fs')
  const legacy={name:'Old',agentId:'agt_old',engine:'openai-compatible',enabled:true,skills:[],mcp:[],
    baseUrl,model:'old',responseMode:'json',sealedKey:'unreadable'}
  writeFileSync(studioFile,JSON.stringify({agents:[legacy],skills:[],mcp:[]}))
  const mock={command:process.execPath,args:[resolve('fixtures/agent.js'),'--acp'],cwd:process.cwd()}
  const gateway=bridge({agents:{codex:mock},studioFile,token:'external',adminToken:'admin'})
  t.after(()=>{gateway.shutdown();return rm(dir,{recursive:true,force:true,maxRetries:8})})
  gateway.listen(0,'127.0.0.1')
  await once(gateway,'listening')
  async function call(path,body,status=200){
    const res=await fetch('http://127.0.0.1:'+gateway.address().port+path,{
      method:body?'POST':'GET',headers:{'X-Studio':'1',authorization:'Bearer '+(path.startsWith('/api/studio')?'admin':'external'),'Content-Type':'application/json'},
      body:body?JSON.stringify(body):undefined
    })
    const text=await res.text()
    assert.equal(res.status,status,text)
    assert.ok(!text.includes('unreadable'))
    return text.startsWith('{')?JSON.parse(text):text
  }
  const [a]=(await call('/api/studio')).agents
  assert.equal(a.enabled,false)
  assert.equal(a.engine,'')
  assert.deepEqual((await call('/api/agents')).agents,[])
  const args={threadId:'demo',forwardedProps:{agentId:a.agentId}}
  await call('/ag-ui/options',args,404)
  await call('/api/studio/compatible/models',{baseUrl},404)
  await call('/api/studio/agents',legacy,422)
  await call('/ag-ui/options',{...args,forwardedProps:{agent:legacy.engine}},422)
  assert.equal((await call('/health')).sessions,0)
  const updated=await call('/api/studio/agents/'+a.agentId,{...a,enabled:true,engine:'codex',model:''})
  assert.equal(updated.agentId,legacy.agentId)
  assert.equal(updated.baseUrl,undefined)
  assert.equal(updated.hasApiKey,false)
  await call('/ag-ui/options',args)
  assert.equal((await call('/health')).sessions,1)
})

test('OpenCode reports transport retries without leaking logs and stops repeated pre-output resets',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'studio-oc-retry-'))
  const mock={command:process.execPath,args:[resolve('fixtures/agent.js'),'--open-retry'],cwd:dir}
  const gateway=bridge({agents:{opencode:mock},studioFile:join(dir,'registry.json'),token:'external',adminToken:'admin',timeout:6000})
  t.after(()=>{gateway.shutdown();return rm(dir,{recursive:true,force:true,maxRetries:8})})
  gateway.listen(0,'127.0.0.1')
  await once(gateway,'listening')
  async function post(path,body){
    const res=await fetch('http://127.0.0.1:'+gateway.address().port+path,{
      method:'POST',headers:{'X-Studio':'1',authorization:'Bearer '+(path==='/ag-ui'?'external':'admin'),'Content-Type':'application/json'},
      body:JSON.stringify(body),signal:AbortSignal.timeout(8000)
    })
    assert.equal(res.status,200)
    if(path!=='/ag-ui')return res.json()
    const stream=await res.text()
    assert.doesNotMatch(stream,/sensitive|dummy-provider-credential/)
    return stream.split('\n').filter(l=>l.startsWith('data: ')).map(l=>JSON.parse(l.slice(6)))
  }
  const provider=await post(root,{name:'Fixture',baseUrl,protocol:'chat',apiKey:key})
  const {agentId}=await post('/api/studio/agents',{engine:'opencode',name:'Sample',providerId:provider.id,model:'fixture',modelDirect:true})
  const run=content=>post('/ag-ui',{threadId:'wire',runId:content,forwardedProps:{agentId},messages:[{role:'user',content}]})
  const attempts=events=>events.filter(e=>e.name==='acp.model_retry').map(e=>e.value.attempt)
  const recovered=await run('recover')
  assert.deepEqual(attempts(recovered),[1])
  assert.equal(recovered.at(-1).type,'RUN_FINISHED')
  const failed=await run('reset')
  assert.deepEqual(attempts(failed),[1,2])
  assert.equal(failed.at(-1).type,'RUN_ERROR')
  assert.match(failed.at(-1).message,/^ACP_NETWORK_ERROR:/)
})
