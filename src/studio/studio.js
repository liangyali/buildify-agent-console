import {providerStore} from './providers.js'
import {protocols} from '../runtime/providers.js'
import {isDeepStrictEqual} from 'node:util'
import {skillPackages} from './skill-packages.js'
import {credentialStore} from './credentials.js'
import {checkDeepSeek,validateKey} from './deepseek.js'
import {proxyEndpoint} from '../runtime/proxy.js'
import {mcpStore,visibleMcp} from './mcp.js'
import {inspectEngines,canonicalEngine} from '../runtime/engines.js'
import {randomUUID} from 'node:crypto'
import {accessSync,constants,realpathSync,statSync,existsSync, readFileSync, writeFileSync, renameSync, mkdirSync} from 'node:fs'
import {dirname,isAbsolute,resolve} from 'node:path'
import {homedir} from 'node:os'
import {execFile} from 'node:child_process'

export class DirectoryError extends Error {}
function directory(input){
  if(typeof input!=='string'||input.length>4096||/[\0\r\n]/.test(input))
    throw new DirectoryError('工作目录格式无效')
  let path=input.trim()
  if(!path)return ''
  if(path==='~'||path.startsWith('~/'))path=resolve(homedir(),'.'+path.slice(1))
  if(!isAbsolute(path))throw new DirectoryError('请输入工作目录的绝对路径或 ~/ 开头的路径')
  try{
    const cwd=realpathSync(path)
    if(!statSync(cwd).isDirectory())throw new DirectoryError('工作目录不能是文件')
    accessSync(cwd,constants.R_OK|constants.X_OK)
    return cwd
  }catch(e){
    if(e instanceof DirectoryError)throw e
    throw new DirectoryError('工作目录不存在或无权访问，请重新选择')
  }
}

function pickDirectory(reply){
  const script='POSIX path of (choose folder with prompt "选择 Agent 工作目录")'
  execFile('/usr/bin/osascript',['-e',script],{timeout:120000},(err,out,stderr)=>{
    if(err&&stderr.includes('(-128)'))return reply(200,{cwd:null})
    if(err)return reply(503,'无法打开文件夹选择器，请手动输入路径')
    try{reply(200,{cwd:directory(out.trimEnd())})}catch(e){reply(422,e.message)}
  })
}

const files = {'/brand.png':['brand.png','image/png'],'/favicon.ico':['brand.png','image/png'],'/skill-example.zip':['skill-example.zip','application/zip'],'/mark.svg':['mark.svg','image/svg+xml'],'/':['index.html','text/html'],'/studio.css':['studio.css','text/css'],'/studio.js':['studio.js','text/javascript']}
export function page(req,res) {
  if(req.method!=='GET'||!Object.hasOwn(files,req.url)) return false
  const [file,type]=files[req.url]
  res.writeHead(200,{'Content-Type':type==='application/zip'?type:type+'; charset=utf-8','Cache-Control':'no-store',
    'Content-Security-Policy':"default-src 'self'; style-src-elem 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"})
  res.end(readFileSync(new URL('../../public/'+file,import.meta.url)))
  return true
}

const defaults = {codex:'code',dsh:'orbit',workbuddy:'case'}
const icons = ['code','orbit','case','bot','pen','chart','star','leaf']
function portrait(icon,engine){
  if(icon==null) return defaults[engine]||'bot'
  if(icons.includes(icon)) return icon
  if(typeof icon==='string' && icon.length<=120000 && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(icon)) return icon
  throw Error('请选择有效的图标')
}

function initial(engines) {
  const seeds=[
    ['codex','代码助手','编写代码、排查错误，给出可验证的修改建议。'],
    ['dsh','研究助手','梳理复杂问题，提炼关键结论并标明不确定性。'],
    ['workbuddy','办公助手','整理会议记录，撰写文档并提取待办事项。']
  ]
  return {skills:[],mcp:[],groups:[],agents:seeds.filter(([engine])=>Object.hasOwn(engines,engine)).map(([engine,name,description])=>({
    agentId:'agt_'+engine,icon:defaults[engine],name,description,engine,prompt:description,skills:[],mcp:[],enabled:true,
    model:'',reasoning_effort:'',collaboration_mode:''
  }))}
}

function value(x,max=128,required=false){
  if(typeof x!=='string'||x.length>max||required&&!x.trim()) throw Error('请检查必填项和内容长度')
  return x.trim()
}
function refs(ids,library){
  if(!Array.isArray(ids)||ids.some(id=>!library.some(r=>r.id===id))) throw Error('引用的资源不存在，请刷新后重试')
  return [...new Set(ids)]
}

export function studio(file, engines, invalidate, commands={}, history, sessionLimit=null) {
  const packages=skillPackages(file)
  const store=credentialStore(file)
  const mcp=mcpStore(store,commands)
  const visibleAgent=({sealedKey,...a})=>({...a,hasApiKey:!!sealedKey})
  const keyContext=id=>Buffer.from('dsh/'+id)
  function agentKey(a){
    if(a?.engine==='dsh'&&a.sealedKey)return store.open(a.sealedKey,keyContext(a.agentId))
  }
  let db=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):initial(engines)
  db.providers??=[]
  delete db.groups
  const providers=providerStore(store,()=>db,save,invalidate)
  for(const a of db.agents){
    // Retired configurations stay editable, but must never acquire local tool access automatically.
    if(a.engine==='openai-compatible'){
      a.enabled=false
      a.engine=''
      delete a.responseMode
    }
    a.icon ??= defaults[a.engine]||'bot'
    a.cwd ??= ''
    a.maxConcurrency=Number.isSafeInteger(a.maxConcurrency)&&a.maxConcurrency>0?a.maxConcurrency:null
  }
  const defaultDirs=Object.fromEntries(Object.entries(engines).map(([k,v])=>[k,v.cwd||process.cwd()]))
  function save(next){
    mkdirSync(dirname(file),{recursive:true,mode:0o700})
    const tmp=file+'.'+randomUUID()
    writeFileSync(tmp,JSON.stringify(next,null,2),{mode:0o600,flag:'wx'})
    renameSync(tmp,file)
    db=next
  }
  function find(id){return db.agents.find(a=>a.agentId===id)}
  function runtime(a){
    const provider=a.providerId?providers.runtime(a):undefined
    const instructions=[a.prompt,...a.skills.map(id=>{
      const skill=db.skills.find(s=>s.id===id)
      return packages.instructions(skill)
    })].filter(Boolean).join('\n\n')
    const services=a.mcp.map(id=>db.mcp.find(m=>m.id===id))
    const mcpServers=services.map(s=>mcp.runtime(s))
    const directEndpoints=a.engine==='dsh'?services.filter(s=>s.url&&s.dshDirect).map(s=>proxyEndpoint(s.url)):[]
    if(provider&&a.modelDirect===true)directEndpoints.push(proxyEndpoint(provider.baseUrl,a.engine))
    return {instructions,provider,mcpServers,directEndpoints,cwd:directory(a.cwd||defaultDirs[a.engine])}
  }
  async function handle(req,body,reply){
    if(req.url.startsWith('/api/studio/providers'))return providers.handle(req,body??{},reply)
    if(req.url==='/api/studio/skills/preview'&&req.method==='POST'){
      try{return reply(200,await packages.preview(body))}
      catch(e){return reply(422,e.message)}
    }
    if(req.url==='/api/studio/dsh/test'&&req.method==='POST'){
      let key
      try{
        const saved=find(body?.agentId)
        key=body?.apiKey?validateKey(body.apiKey):(!body?.clearApiKey&&saved?.engine==='dsh'&&agentKey(saved))||engines.dsh?.apiKey
      }catch(e){return reply(422,e.message)}
      if(!key)return reply(422,'请填写 DeepSeek API Key，或在服务 .env 设置 DEEPSEEK_API_KEY。此测试不读取 CLI 内部凭证。')
      try{return reply(200,await checkDeepSeek(key))}
      catch(e){return reply(502,e.message)}
    }
    if(req.url==='/api/studio/mcp/test'&&req.method==='POST'){
      let config
      try{
        const prev=db.mcp.find(s=>s.id===body?.id)
        const fields=mcp.parse(body,prev,prev?.id,true)
        config=mcp.runtime({...fields,id:prev?.id,name:'probe'},fields.authType&&fields.authType!=='none'?body.credential:undefined)
      }catch(e){return reply(422,e instanceof TypeError?'配置格式有误':e.message)}
      let probe
      try{({probe}=await import('../../adapters/mcp/probe.js'))}
      catch{return reply(503,'请在项目目录运行 npm run install:mcp')}
      try{return reply(200,await probe(config))}
      catch(e){return reply(502,e.message)}
    }
    if(req.url==='/api/agents'&&req.method==='GET')
      return reply(200,{agents:db.agents.filter(a=>a.enabled&&(!req.agentScope||req.agentScope===a.agentId)).map(({agentId,name,description,engine,icon,maxConcurrency})=>({agentId,name,description,engine,icon,maxConcurrency}))})
    if(req.url==='/api/studio/pick-directory'&&req.method==='POST'&&process.platform==='darwin')
      return pickDirectory(reply)
    if(req.url==='/api/studio/engines'&&req.method==='GET')
      return reply(200,inspectEngines(engines))
    if(req.url==='/api/studio'&&req.method==='GET')
      return reply(200,{...db,providers:providers.visible(),protocols,sessionLimit,agents:db.agents.map(visibleAgent),mcp:db.mcp.map(visibleMcp),engineStatus:inspectEngines(engines),defaultDirs,canPickDirectory:process.platform==='darwin',engines:Object.keys(engines),commands:Object.keys(commands)})
    const match=/^\/api\/studio\/(agents|skills|mcp)(?:\/([\w-]+))?$/.exec(req.url)
    if(!match) return reply(404,'Unknown endpoint')
    const [,kind,id]=match
    const key=kind==='agents'?'agentId':'id'
    const list=db[kind]
    if(id&&!list.some(r=>r[key]===id)) return reply(404,'记录不存在')
    const affected=kind==='agents'?[id]:db.agents.filter(a=>a[kind].includes(id)).map(a=>a.agentId)
    let row
    if(req.method==='DELETE'&&id){
      if(kind!=='agents'&&affected.length) return reply(409,'请先从关联的 Agent 中移除此资源')
    }else if(req.method==='POST'){
      try{
        const name=value(body.name,64,true)
        if(list.some(x=>x.name===name&&x[key]!==id)) throw Error('名称已存在')
        row={[key]:id||({agents:'agt_',skills:'sk_',mcp:'mcp_'})[kind]+randomUUID(),name}
        if(kind==='agents'){
          body.engine=canonicalEngine(body.engine)
          if(typeof body.engine!=='string'||!Object.hasOwn(engines,body.engine))throw Error('引擎不可用')
          if(body.engine==='dsh'&&!body.providerId&&!body.clearApiKey){
            if(body.apiKey)row.sealedKey=store.seal(validateKey(body.apiKey),keyContext(row.agentId))
            else if(find(id)?.engine==='dsh'&&find(id).sealedKey)row.sealedKey=find(id).sealedKey
          }
          row.maxConcurrency=body.maxConcurrency===undefined?(find(id)?.maxConcurrency??null):body.maxConcurrency
          if(row.maxConcurrency!==null&&(!Number.isSafeInteger(row.maxConcurrency)||row.maxConcurrency<1))
            throw Error('请输入有效的正整数，或选择不限并发')
          row.cwd=directory(body.cwd??find(id)?.cwd??'')
          Object.assign(row,{icon:portrait(body.icon??find(id)?.icon,body.engine),engine:body.engine,enabled:body.enabled!==false,description:value(body.description??'',200),
            prompt:value(body.prompt??'',32000),skills:refs(body.skills??[],db.skills),mcp:refs(body.mcp??[],db.mcp)})
          if(engines[row.engine]?.requiresPi && row.mcp.length) throw Error('当前 Pi 适配器不转发 MCP，请先取消关联')
          for(const k of ['model','reasoning_effort','collaboration_mode']) row[k]=value(body[k]??'',512)
          const providerUrl=body.providerId&&providers.bind(row,body.providerId)
          if(row.providerId){
            const previous=find(id)
            const direct=body.modelDirect===undefined && previous?.engine===row.engine && previous.providerId===row.providerId
              ? previous.modelDirect : body.modelDirect
            if(direct!==undefined&&typeof direct!=='boolean')throw Error('模型直连设置须为布尔值')
            if(direct){
              proxyEndpoint(providerUrl,row.engine)
              row.modelDirect=true
            }
          }
          if(!row.providerId&&row.engine==='dsh'&&['deepseek-v4-pro','deepseek-v4-flash'].includes(row.model)&&body.imageModel==='deepseek-flash')row.imageModel=body.imageModel
        }else if(kind==='skills') row.content=value(body.content,64000,true)
        else {
          if(!/^[a-zA-Z0-9_-]+$/.test(name)) throw Error('MCP 名称仅支持英文、数字、下划线和短横线')
          Object.assign(row,mcp.parse(body,list.find(m=>m.id===id),row.id))
        }
      }catch(e){return reply(422,e instanceof TypeError?'配置格式有误':e.message)}
    }else return reply(405,'Method not allowed')
    // A concurrency-only edit affects future admissions, never active ACP contexts.
    if(kind==='agents'&&row&&id&&isDeepStrictEqual({...find(id),maxConcurrency:row.maxConcurrency},row))
      affected.length=0
    const next=id?list.map(r=>r[key]===id?row:r).filter(Boolean):[row,...list]
    const persist=()=>save({...db,[kind]:next})
    try{
      if(kind==='skills')packages.commit(list.find(s=>s.id===id),row,body,persist)
      else persist()
    }catch(e){return reply(e.message.includes('预览')?422:500,kind==='skills'&&e.message.startsWith('上传预览')?e.message:'本地配置保存失败，请检查文件名或目录权限')}
    if(kind==='agents'&&!row&&history){
      try{history.removeAgent(id)}catch{console.error('无法清理已删除 Agent 的会话记录')}
    }
    for(const agentId of affected) if(agentId) invalidate(agentId)
    reply(200,!row?{deleted:true}:kind==='agents'?visibleAgent(row):kind==='mcp'?visibleMcp(row):row)
  }
  return {find,runtime,handle,agentKey}
}
