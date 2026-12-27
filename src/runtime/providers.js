import {chatBridge} from './codex-chat.js'
import {mkdtempSync,writeFileSync,rmSync,readFileSync,existsSync,symlinkSync,cpSync} from 'node:fs'
import {tmpdir,homedir} from 'node:os'
import {dirname,join} from 'node:path'

export const protocols={
  opencode:['chat','responses','anthropic'],piagent:['chat','responses','anthropic'],
  codex:['responses','chat'],claude:['anthropic'],gemini:['gemini'],
  qwen:['chat'],copilot:['chat','anthropic'],kimi:['chat','anthropic','responses'],dsh:['deepseek','chat','responses','anthropic'],
  qoder:['chat','responses','anthropic'],
  workbuddy:['chat','responses'],grok:['chat','responses','anthropic'],trae:['chat','responses','anthropic'],
  cursor:[]
}
export const supports=(engine,protocol)=>Object.hasOwn(protocols,engine)&&protocols[engine].includes(protocol)
const keyName='BUILDIFY_MODEL_KEY'
const types={chat:'openai-completions',responses:'openai-responses',anthropic:'anthropic-messages'}

// DSH catalog entries default to text-only. Official DeepSeek V4 Pro/Flash
// stay text-only; other selected models, including deepseek-flash, declare image.
const dshTextOnly=new Set(['deepseek-v4-pro','deepseek-v4-flash','deepseek-chat','deepseek-reasoner'])
export function dshImageInput(model){
  const id=String(model||'').split('/').pop()
  return !!id&&!dshTextOnly.has(id)
}
function dshCatalogModel(model,protocol){
  const image=dshImageInput(model)
  return protocol==='deepseek'
    ?{id:model,name:model,...image?{inputModalities:['text','image']}:{}}
    :{id:model,name:model,...image?{input:['text','image']}:{}}
}

// Current DSH llm-deepseek speaks Anthropic Messages. The official DeepSeek
// root serves Chat Completions, while Messages lives under /anthropic.
function dshMessagesBase(baseUrl){
  const url=new URL(baseUrl)
  const path=url.pathname.replace(/\/+$/,'')
  if(url.hostname==='api.deepseek.com'&&path!=='/anthropic'&&!path.startsWith('/anthropic/'))
    return url.origin+'/anthropic'
  return baseUrl.replace(/\/+$/,'')
}

// Codex falls back to conservative metadata for models missing from its catalog.
// The session catalog lists the chosen model with the provider's context window.
const codexInstructions=readFileSync(new URL('./codex-prompt.txt',import.meta.url),'utf8')
const contextKeys=['context_length','context_window','max_context_length','max_model_len','max_input_tokens']
export function contextWindow(entry){
  const found=contextKeys.map(k=>entry?.[k]??entry?.limit?.[k]).find(n=>Number.isInteger(n)&&n>=8192)
  // Without provider data, stay within the 128K window most hosted models accept.
  return Math.min(found??131072,1048576)
}
async function providerContext(provider){
  try{
    const base=provider.baseUrl.replace(/\/+$/,'').replace(/\/(chat\/completions|responses)$/,'')
    const headers=provider.protocol==='anthropic'?{'anthropic-version':'2023-06-01','x-api-key':provider.key}:{authorization:'Bearer '+provider.key}
    const response=await fetch(base+(provider.protocol==='anthropic'?'/v1/models':'/models'),{headers,signal:AbortSignal.timeout(4000),redirect:'error'})
    if(!response.ok){await response.body?.cancel();return}
    const list=(await response.json()).data
    return contextWindow(Array.isArray(list)?list.find(m=>m?.id===provider.model):undefined)
  }catch{}
}
function codexCatalog(model,context){
  return {models:[{
    slug:model,display_name:model.split('/').pop(),description:'由模型服务商提供。',base_instructions:codexInstructions,
    default_reasoning_level:null,supported_reasoning_levels:[],shell_type:'unified_exec',visibility:'list',supported_in_api:true,priority:1,
    additional_speed_tiers:[],service_tiers:[],availability_nux:null,upgrade:null,
    include_skills_usage_instructions:true,include_plugin_usage_instructions:false,include_apps_usage_instructions:false,
    default_reasoning_summary:'none',support_verbosity:false,default_verbosity:null,apply_patch_tool_type:'freeform',web_search_tool_type:'text',
    truncation_policy:{mode:'tokens',limit:10000},supports_image_detail_original:false,
    context_window:context,max_context_window:context,effective_context_window_percent:95,
    experimental_supported_tools:[],input_modalities:['text','image'],supports_search_tool:false,supports_parallel_tool_calls:true
  }]}
}

// Codex reaches a Chat Completions provider through a loopback bridge owned by this process.
export async function prepareProvider(provider){
  if(provider.engine!=='codex')return provider
  provider={...provider,contextWindow:await providerContext(provider)}
  if(provider.protocol!=='chat')return provider
  let bridge
  try{bridge=await chatBridge(provider)}catch{throw Error('无法启动本地协议转换')}
  return {...provider,bridge}
}

// Only public settings go in temporary config files. Resolve secrets via the child's environment.
export function configureProvider({engine,model,protocol,baseUrl,key,bridge,contextWindow:context},env,args){
  if(!supports(engine,protocol))throw Error('不兼容的模型协议')
  let dir
  const cleanup=()=>{
    bridge?.close()
    if(dir)rmSync(dir,{recursive:true,force:true,maxRetries:2})
  }
  if(bridge)baseUrl=bridge.baseUrl
  function config(name,data){
    dir=mkdtempSync(join(tmpdir(),'buildify-model-'))
    const path=join(dir,name)
    writeFileSync(path,typeof data==='string'?data:JSON.stringify(data),{mode:0o600})
    return path
  }
  try{
    switch(engine){
      case 'codex':
        delete env.DEFAULT_AUTH_REQUEST
        delete env.CODEX_API_KEY
        delete env.OPENAI_API_KEY
        const catalog=config('config.toml','')
        writeFileSync(join(dirname(catalog),'models.json'),JSON.stringify(codexCatalog(model,contextWindow({context_window:context}))),{mode:0o600})
        writeFileSync(catalog,[
          'model_provider = "buildify"','model = '+JSON.stringify(model),
          'model_catalog_json = '+JSON.stringify(join(dirname(catalog),'models.json')),'[model_providers.buildify]',
          'name = "Buildify"','wire_api = "responses"','env_key = "'+keyName+'"','base_url = '+JSON.stringify(baseUrl)
        ].join('\n'))
        env.CODEX_HOME=dir
        env.MODEL_PROVIDER='buildify'
        env[keyName]=key
        env.CODEX_CONFIG=JSON.stringify({model,model_provider:'buildify',model_catalog_json:join(dir,'models.json'),model_providers:{
          buildify:{name:'Buildify',wire_api:'responses',base_url:baseUrl,env_key:keyName}
        }})
        break
      case 'claude':
        for(const k of ['ANTHROPIC_AUTH_TOKEN','CLAUDE_CODE_OAUTH_TOKEN','CLAUDE_CODE_USE_BEDROCK','CLAUDE_CODE_USE_VERTEX','CLAUDE_CODE_USE_FOUNDRY'])delete env[k]
        Object.assign(env,{ANTHROPIC_BASE_URL:baseUrl,ANTHROPIC_API_KEY:key,ANTHROPIC_MODEL:model})
        break
      case 'gemini':
        delete env.GOOGLE_GENAI_USE_VERTEXAI
        Object.assign(env,{GOOGLE_GEMINI_BASE_URL:baseUrl,GEMINI_API_KEY:key,GEMINI_MODEL:model})
        args.push('--model',model)
        break
      case 'qwen':
        Object.assign(env,{OPENAI_API_KEY:key,OPENAI_BASE_URL:baseUrl,OPENAI_MODEL:model})
        args.push('--auth-type','openai','--model',model,'--openai-base-url',baseUrl)
        break
      case 'copilot':
        for(const k of ['COPILOT_PROVIDER_HEADERS','COPILOT_PROVIDER_API_KEY_COMMAND'])delete env[k]
        env.COPILOT_PROVIDERS_CONFIG=config('providers.json',{providers:[],models:[]})
        Object.assign(env,{COPILOT_PROVIDER_BASE_URL:baseUrl,COPILOT_PROVIDER_TYPE:protocol==='chat'?'openai':'anthropic',
          COPILOT_PROVIDER_API_KEY:key,COPILOT_MODEL:model})
        break
      case 'kimi':
        Object.assign(env,{KIMI_MODEL_BASE_URL:baseUrl,KIMI_MODEL_API_KEY:key,KIMI_MODEL_NAME:model,
          KIMI_MODEL_PROVIDER_TYPE:({chat:'openai',responses:'openai_responses',anthropic:'anthropic'})[protocol]})
        break
      case 'opencode':
        env[keyName]=key
        env.OPENCODE_CONFIG_CONTENT=JSON.stringify({model:'buildify/'+model,small_model:'buildify/'+model,
          enabled_providers:['buildify'],provider:{buildify:{npm:({chat:'@ai-sdk/openai-compatible',responses:'@ai-sdk/openai',anthropic:'@ai-sdk/anthropic'})[protocol],name:'Buildify',
            env:[keyName],options:{baseURL:protocol==='anthropic'?baseUrl+'/v1':baseUrl},models:{[model]:{name:model}}}}})
        break
      case 'piagent':
        env[keyName]=key
        config('models.json',{providers:{buildify:{api:types[protocol],baseUrl,apiKey:'$'+keyName,models:[{id:model,name:model}]}}})
        env.PI_CODING_AGENT_DIR=dir
        break
      case 'qoder':
        env[keyName]=key
        configureQoder({model,protocol,baseUrl},env,args,config)
        break
      case 'workbuddy':
        env[keyName]=key
        configureWorkbuddy({model,protocol,baseUrl},env,config)
        break
      case 'grok':
        env[keyName]=key
        configureGrok({model,protocol,baseUrl},env,config)
        break
      case 'trae':
        env[keyName]=key
        configureTrae({model,protocol,baseUrl},env,config)
        break
      case 'dsh':
        env[keyName]=key
        args.push('--patch',config('provider.yml',protocol==='deepseek'?[
          {id:'llm-deepseek',config:{baseURL:dshMessagesBase(baseUrl),apiKeyEnv:keyName,models:[dshCatalogModel(model,protocol)]}},
          {id:'acp',config:{provider:'deepseek-official',model}}
        ]:[
          {id:'llm-pi-ai',config:{providers:{buildify:{
            displayName:'Buildify',api:types[protocol],baseURL:baseUrl,apiKeyEnv:keyName,
            models:[dshCatalogModel(model,protocol)],retryPolicy:{mode:'normal',maxRetries:1}
          }}}},
          {id:'acp',config:{provider:'buildify',model}}
        ]))
        break
    }
    return cleanup
  }catch{
    cleanup()
    throw Error('无法创建临时模型配置')
  }
}

const qoderProtocols={chat:'openai',responses:'openai-responses',anthropic:'anthropic'}

function readJson(path){
  try{return JSON.parse(readFileSync(path,'utf8'))}catch{return {}}
}

function inheritPath(source,dest,name){
  const from=join(source,name)
  if(!existsSync(from))return
  try{symlinkSync(from,join(dest,name))}
  catch{cpSync(from,join(dest,name),{recursive:true})}
}

function chatUrl(baseUrl){
  const url=baseUrl.replace(/\/+$/,'')
  return /\/chat\/completions$/i.test(url)?url:url+'/chat/completions'
}

function withV1(baseUrl){
  const url=baseUrl.replace(/\/+$/,'')
  return /\/v1$/i.test(url)?url:url+'/v1'
}

function tomlString(value){return JSON.stringify(value)}

// Qoder loads custom providers from the user settings file, not --settings.
// Keep the login by linking the existing auth directory into a session config root.
function configureQoder({model,protocol,baseUrl},env,args,config){
  const source=env.QODER_CONFIG_DIR||join(homedir(),'.qoder')
  const settings=readJson(join(source,'settings.json'))
  const providers=settings.providers&&typeof settings.providers==='object'&&!Array.isArray(settings.providers)?settings.providers:{}
  settings.providers={...providers,buildify:{
    displayName:'Buildify',protocol:qoderProtocols[protocol],
    authType:protocol==='anthropic'?'api-key':'bearer',
    baseUrl,apiKey:'$'+keyName,model,
    models:[{model,displayName:model,capabilities:{tools:true}}]
  }}
  settings.model={...(settings.model&&typeof settings.model==='object'?settings.model:{}),name:'buildify/'+model}
  const path=config('settings.json',settings)
  const dir=dirname(path)
  inheritPath(source,dir,'.auth')
  inheritPath(source,dir,'plugins')
  inheritPath(source,dir,'skills')
  env.QODER_CONFIG_DIR=dir
  args.push('--config-dir',dir)
}

// CodeBuddy ACP loads custom models from models.json. Keep the key in the environment.
function configureWorkbuddy({model,protocol,baseUrl},env,config){
  const entry=protocol==='responses'
    ?{id:model,name:model,api:'openai-responses',url:baseUrl.replace(/\/+$/,'').replace(/\/responses$/i,''),
      apiKey:'${'+keyName+'}',supportsToolCall:true}
    :{id:model,name:model,url:chatUrl(baseUrl),apiKey:'${'+keyName+'}',supportsToolCall:true}
  const path=config('models.json',{models:[entry],availableModels:[model]})
  env.CODEBUDDY_CONFIG_DIR=dirname(path)
  env.CODEBUDDY_MODEL=model
}

const grokBackends={chat:'chat_completions',responses:'responses',anthropic:'messages'}

// Grok reads custom models from $GROK_HOME/config.toml. Keep login by linking existing auth files.
function configureGrok({model,protocol,baseUrl},env,config){
  const source=env.GROK_HOME||join(homedir(),'.grok')
  const lines=[
    '[models]','default = '+tomlString(model),
    '[model.'+tomlString(model)+']',
    'model = '+tomlString(model),
    'base_url = '+tomlString(protocol==='anthropic'?withV1(baseUrl):baseUrl),
    'name = '+tomlString(model),
    'env_key = '+tomlString(keyName),
    'api_backend = '+tomlString(grokBackends[protocol])
  ]
  if(protocol==='anthropic'){
    lines.push('env_http_headers = { "x-api-key" = '+tomlString(keyName)+' }')
    lines.push('extra_headers = { "anthropic-version" = "2023-06-01" }')
  }
  const path=config('config.toml',lines.join('\n')+'\n')
  const dir=dirname(path)
  for(const name of ['auth.json','credentials.json','.auth'])inheritPath(source,dir,name)
  env.GROK_HOME=dir
  env.GROK_DEFAULT_MODEL=model
}

const traeWires={chat:'chat_completions',responses:'responses',anthropic:'anthropic_messages'}

// TRAE CLI loads custom providers from $TRAE_HOME/traecli.toml and can run without a TRAE login.
function configureTrae({model,protocol,baseUrl},env,config){
  const path=config('traecli.toml',[
    'model = '+tomlString(model),
    'model_provider = "buildify"',
    '[model_providers.buildify]',
    'name = "Buildify"',
    'base_url = '+tomlString(protocol==='anthropic'?withV1(baseUrl):baseUrl),
    'env_key = '+tomlString(keyName),
    'wire_api = '+tomlString(traeWires[protocol])
  ].join('\n')+'\n')
  env.TRAE_HOME=dirname(path)
}
