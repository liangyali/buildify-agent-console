import {prepareMessage} from './src/studio/attachments.js'
import {accessStore} from './src/studio/access.js'
import {rejectedCodexModel} from './src/bridge/diagnostics.js'
import {openHistory,continuation} from './src/studio/history.js'
import {inspectEngine,canonicalEngine} from './src/runtime/engines.js'
import {studio,page,DirectoryError} from './src/studio/studio.js'
import {resolve} from 'node:path'
import {readFileSync,existsSync} from 'node:fs'
import { createHmac, randomBytes } from 'node:crypto'
import { choices, configure, OptionError, selectProviderModel } from './src/bridge/options.js'
import { createServer } from 'node:http'
import { agents } from './config.js'
import { pathToFileURL } from 'node:url'
import { Session } from './src/bridge/acp.js'
import {permissionQueue} from './src/bridge/permissions.js'
import {turnMeter,accumulate} from './src/bridge/usage.js'
import { stream } from './src/bridge/events.js'
import {requestHostAllowed} from './src/runtime/listen.js'

export function bridge({agents, token, timeout = 300000, idle = 900000, limit = null, origin, studioFile, commands, adminToken=token, listenHost='127.0.0.1'}) {
  const sessions = new Map()
  const approvals=new Map()
  const history=studioFile&&openHistory(studioFile,sessions)
  const registry = studioFile && studio(studioFile,agents,id=>{
    for(const [key,session] of sessions) if(key.startsWith('profile:'+id+'/')) session.close('PROFILE_CHANGED')
  },commands,history,limit)
  const access=studioFile&&accessStore(studioFile,adminToken,token)
  const scopeSecret = randomBytes(32)
  function sessionScope(profile){
    let apiKey
    try{if(!profile.providerId)apiKey=registry.agentKey(profile)??agents[profile.engine]?.apiKey}
    catch{throw Error('无法读取 Agent 密钥，请重新填写并保存')}
    return apiKey?createHmac('sha256',scopeSecret).update(apiKey).digest('hex'):'default'
  }
  function profileKey(profile,threadId){
    return 'profile:'+profile.agentId+'/'+sessionScope(profile)+'/'+threadId
  }
  const server = createServer(async (req,res) => {
    function reply(status, data) {
      res.writeHead(status, {'Content-Type':'application/json','Cache-Control':'no-store'})
      res.end(JSON.stringify(data))
    }
    const host = req.headers.host
    if (!requestHostAllowed(host,listenHost)) return reply(403,'Invalid host')
    if (registry && page(req,res)) return
    const admin = req.url.startsWith('/api/studio')
    if (admin && (req.headers['x-studio'] !== '1' || (req.headers.origin && req.headers.origin !== 'http://'+host)))
      return reply(403,'Local management only')
    if (req.headers.origin) {
      if (req.headers.origin !== 'http://' + host && !((access||token) && origin === req.headers.origin))
        return reply(403,'Origin denied')
      res.setHeader('Access-Control-Allow-Origin',req.headers.origin)
      res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type, X-API-Key, X-DeepSeek-API-Key, X-File-Name')
      res.setHeader('Access-Control-Expose-Headers','X-Session-Id')
      res.setHeader('Access-Control-Allow-Methods','POST, DELETE, GET')
      if (req.method === 'OPTIONS') return reply(204,null)
    }
    if(!admin&&req.headers['x-api-key']!==undefined){
      if(req.headers.authorization!==undefined)return reply(400,'请只使用一种 API 鉴权方式')
      req.headers.authorization='Bearer '+req.headers['x-api-key']
    }
    const credential = admin ? adminToken : token
    const preview=history&&/^\/files\/(file_[a-f0-9-]{36})$/.exec(req.url)
    const identity=access?.authenticate(req,admin,!!preview)
    if(access&&req.url.startsWith('/api/studio/access')){
      try{return await access.handle(req,res,reply,identity,registry)}
      catch{return reply(500,'无法处理账号或密钥，请检查数据目录权限')}
    }
    if(access?!identity.ok:credential&&req.headers.authorization!=='Bearer '+credential)return reply(401,'Unauthorized')
    req.agentScope=identity?.key?.agentId
    if (req.method === 'GET' && req.url === '/health')
      return reply(200,{agents:Object.keys(agents),sessions:sessions.size})
    const api = registry && req.url.startsWith('/api/')
    const principal=identity?.key?.id??(identity?.session?'studio':'environment')
    if(preview){
      if(req.method!=='GET')return reply(405,'Method not allowed')
      return history.files.handle(req,res,reply,principal,preview[1],!!identity.session,true)
    }
    const fileRoute=api&&/^\/api\/(?:studio\/)?files(?:\/(file_[a-f0-9-]{36}))?$/.exec(req.url)
    if(fileRoute)return history.files.handle(req,res,reply,principal,fileRoute[1],admin)
    const liveRoute=api&&admin&&/^\/api\/studio\/sessions\/([a-f0-9-]{36})$/.exec(req.url)
    if(api&&admin){
      const overview=/^\/api\/studio\/sessions(?:\?(.*))?$/.exec(req.url)
      if(overview&&req.method==='GET')return history.overview(reply,overview[1])
      if(liveRoute&&req.method==='GET')return history.live(reply,liveRoute[1])
      const archive=/^\/api\/studio\/(agents|engines)\/([\w-]+)\/history\/([a-f0-9-]{36})\/archive$/.exec(req.url)
      if(archive){
        if(!['PUT','DELETE'].includes(req.method))return reply(405,'Method not allowed')
        return history.setArchived(reply,archive[1],archive[2],archive[3],req.method==='PUT')
      }
      const route=/^\/api\/studio\/(agents|engines)\/([\w-]+)\/history(?:\/([a-f0-9-]{36}))?(?:\?(.*))?$/.exec(req.url)
      if(route)return history.handle(req,reply,route)
    }
    if(api && req.method!=='POST') return registry.handle(req,null,reply)
    const permissionRoute=req.url==='/ag-ui/permissions'
    const unified = ['/ag-ui','/ag-ui/options','/ag-ui/cancel','/ag-ui/permissions'].includes(req.url)
    const match = /^\/ag-ui\/([\w-]+)(?:\/options|\/threads\/([\w.-]+))?$/.exec(req.url)
    if (!api && !unified && (!match || !Object.hasOwn(agents,canonicalEngine(match[1])))) return reply(404,'Unknown endpoint')
    const thread = match?.[2]
    if (req.method !== (thread ? 'DELETE' : 'POST')) return reply(405,'Method not allowed')
    let input = {threadId:thread}
    if (!thread) {
      const upload=api&&req.url==='/api/studio/skills/preview'
      const chatBody=!api&&!req.url.endsWith('/options')&&!permissionRoute&&req.url!=='/ag-ui/cancel'
      const limitBytes=upload?8*1024*1024:chatBody?12*1024*1024:1048576
      if(upload&&!/^application\/zip(?:;|$)/i.test(req.headers['content-type']||''))return reply(415,'Expected application/zip')
      if (!upload&&!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || ''))
        return reply(415,'Expected application/json')
      try {
        const chunks = []
        let size = 0
        for await (const chunk of req) {
          size += chunk.length
          if (size > limitBytes) return reply(413,upload?'Skill 包不能超过 8 MiB':'Request too large')
          chunks.push(chunk)
        }
        input = upload?Buffer.concat(chunks):JSON.parse(Buffer.concat(chunks).toString())
      } catch { return reply(400,'Invalid JSON') }
    }
    if(permissionRoute||api&&req.url==='/api/studio/permissions'){
      // Check the current grant again after reading the body, even if a key
      // was disabled while the original streaming request remained open.
      const current=access?.authenticate(req,admin)
      if(access&&!current.ok||permissionRoute&&!identity?.key&&!token)return reply(401,'Unauthorized')
      if(permissionRoute&&(identity?.session||current?.key&&!current.key.canApprove))
        return reply(403,'请使用有工具确认权限的调用密钥')
      const {requestId,decision}=input??{}
      if(typeof requestId!=='string'||!requestId)return reply(422,'需要 requestId')
      const pending=approvals.get(requestId)
      if(!pending||pending.expiresAt<=Date.now())return reply(409,'请求已处理或过期')
      if(permissionRoute?pending.owner!==principal:pending.owner!=='studio'&&pending.owner!=='environment')
        return reply(403,'此权限请求不属于当前调用方')
      const remember=input.allowRemaining===true
      if(remember&&(permissionRoute||!current?.session||pending.owner!=='studio'))return reply(403,'仅调试会话可开启自动授权')
      if(!pending.decide(decision,remember))return reply(422,'无效的权限选项')
      return reply(204,null)
    }
    if(liveRoute&&(input?.action==='stop'||identity?.session&&input?.action==='ask'))return history.live(reply,liveRoute[1],input)
    if(api) return registry.handle(req,input,reply)
    const {threadId,runId,messages,tools,forwardedProps:props} = input ?? {}
    if(req.agentScope&&props?.agentId!==req.agentScope)return reply(403,'密钥未授权此 Agent')
    const profile = registry?.find(props?.agentId)
    if(props?.agentId!==undefined) {
      if(!unified || Object.keys(props).some(k=>k!=='agentId')) return reply(422,'Use only forwardedProps.agentId')
      if(!profile?.enabled) return reply(404,'Unknown or disabled agentId')
    }
    const name = profile?.engine ?? canonicalEngine(unified ? props?.agent : match[1])
    if (typeof name !== 'string' || !Object.hasOwn(agents,name))
      return reply(422,{error:'Expected forwardedProps.agent',agents:Object.keys(agents)})
    if (props?.agent !== undefined && canonicalEngine(props.agent) !== name)
      return reply(422,{error:'Agent conflicts with URL'})
    if (typeof threadId !== 'string' || !/^[\w.-]{1,128}$/.test(threadId))
      return reply(422,'Expected threadId')
    const historyId=input?.historyId
    if(historyId!==undefined&&(typeof historyId!=='string'||!/^[a-f0-9-]{36}$/.test(historyId)))
      return reply(422,'Expected historyId')
    if(historyId&&!history)return reply(422,'Expected historyId')
    const supplied = req.headers['x-deepseek-api-key']
    if (supplied !== undefined && (profile?.providerId || name !== 'dsh' || !/^[\x21-\x2b\x2d-\x7e]{1,512}$/.test(supplied)))
      return reply(400,'Invalid X-DeepSeek-API-Key or agent')
    let apiKey
    try { if(!profile?.providerId)apiKey = supplied ?? registry?.agentKey(profile) ?? agents[name]?.apiKey }
    catch { return reply(422,'无法读取 Agent 密钥，请重新填写并保存') }
    const scope = apiKey ? createHmac('sha256',scopeSecret).update(apiKey).digest('hex') : 'default'
    const prefix = (profile?'profile:'+profile.agentId:name) + '/' + scope + '/' + (identity?.key?identity.key.id+'/':'')
    if (thread || req.url === '/ag-ui/cancel') {
      sessions.get(prefix + threadId)?.close()
      return reply(204,null)
    }
    const optionsOnly = req.url.endsWith('/options')
    // Detach only authenticated Studio chat turns. API streams still cancel on disconnect.
    const background=!!(identity?.session&&profile&&!optionsOnly&&input.background===true)
    const mode=input.permissionMode===undefined?(input.interactivePermissions===true?'ask':'deny'):input.permissionMode
    // Re-check the caller at each automatic decision. A running turn may outlive its key.
    const mayAutoApprove=()=>{
      if(!access)return !!token
      const current=access.authenticate(req,false)
      if(!current.ok)return false
      if(identity.key)return current.key?.id===principal&&current.key.canAutoApprove===true
      return !!current.session||!!token&&!current.key
    }
    if(!optionsOnly){
      if(!['ask','allow','deny'].includes(mode))return reply(422,'permissionMode 必须为 ask、allow 或 deny')
      if(input.permissionMode!==undefined&&input.interactivePermissions!==undefined)
        return reply(422,'请只传 permissionMode 或 interactivePermissions')
      if(mode==='ask'&&(!registry&&!token||identity?.key&&!identity.key.canApprove))
        return reply(403,'请先配置访问凭证并开启工具确认权限')
      if(mode==='allow'&&!mayAutoApprove())
        return reply(403,'请先配置访问凭证并开启自动授权权限')
    }
    const last = Array.isArray(messages) && messages.at(-1)
    if(!optionsOnly&&Array.isArray(last?.content)&&last.content.length>128)return reply(413,'消息内容块过多')
    if(!optionsOnly&&last?.attachments?.length)return reply(422,'请将附件放入 messages 最后一项的 content 数组')
    let content=Array.isArray(last?.content) && last.content.every(p=>p?.type==='text' && typeof p.text==='string')
      ? last.content.map(p=>p.text).join('\n') : last?.content
    if (!optionsOnly && (typeof runId !== 'string' || !/^[\w.-]{1,128}$/.test(runId)
      || last?.role !== 'user' || !(typeof content==='string'&&content.trim()||Array.isArray(content))
      || tools?.length)) return reply(422,'Expected runId, final user text and no frontend tools')
    let message
    if(!optionsOnly&&Array.isArray(content)){
      try{message=await prepareMessage(content,history?.files,principal)}
      catch(e){return reply(e.status||422,e.status?e.message:'附件处理失败，请检查内容格式')}
      if(res.destroyed&&!background)return
      if(access&&!access.authenticate(req,false).ok)return reply(401,'Unauthorized')
      if(profile&&registry.find(profile.agentId)!==profile)return reply(409,'Agent 配置已更新，请重试')
      content=message.question
    }
    if(!optionsOnly&&Buffer.byteLength(content)>1048576)return reply(413,'文本最多 1 MiB')
    const requestedModel=profile?.model??props?.model
    const textOnly=!profile?.providerId&&name==='dsh'&&['deepseek-v4-pro','deepseek-v4-flash'].includes(requestedModel)
    const hasImage=message?.blocks.some(p=>p.type==='image')
    const studioFlash=identity?.session&&input.useImageModel===true
    const useFlash=textOnly&&profile&&hasImage&&(profile.imageModel==='deepseek-flash'||studioFlash)
    // DSH negotiates image support once, before session/set_config_option.
    // Use its vision route for the handshake and restore the saved text model
    // before each non-image prompt. Do not change implicit/custom routes.
    const visionHandshake=!profile?.providerId&&name==='dsh'&&agents[name].visionPatch&&(
      requestedModel==='deepseek-flash'||useFlash||
      textOnly&&profile&&(profile.imageModel||identity?.session))
    const owner=profile?'agents/'+profile.agentId:'engines/'+name
    if(historyId){
      if(!history.has(owner,historyId))return reply(404,'会话不存在')
      if(history.running(historyId))return reply(409,'会话正在运行，请等待结束或停止生成后再继续')
    }
    const key = prefix + threadId
    let session = sessions.get(key)
    if (session?.busy) return reply(409,'Thread busy')
    if(session?.historyId&&history.running(session.historyId))return reply(409,'Thread busy')
    if(session?.historyId&&((historyId&&session.historyId!==historyId)||!history.current(owner,session))){
      session.close()
      session=undefined
    }
    if(session&&!session.prompted&&visionHandshake&&!session.visionHandshake){
      session.close()
      session=undefined
    }
    if(background&&historyId&&!session?.prompted&&!message?.files.length&&continuation(content)){
      const resumeFiles=history.resumeFiles(owner,historyId,principal)
      if(resumeFiles.length)return reply(409,{error:'续聊需要重新发送上一轮附件',resumeFiles})
    }
    // Admission and reservation happen before the first await that starts an engine.
    // Key scopes isolate contexts, but all callers share the Agent budget.
    if(profile?.maxConcurrency!=null&&!optionsOnly){
      let active=0
      for(const live of sessions.values())if(live.runningAgentId===profile.agentId)active++
      if(active>=profile.maxConcurrency)return reply(429,{
        code:'AGENT_CONCURRENCY_LIMIT',agentId:profile.agentId,active,maxConcurrency:profile.maxConcurrency,
        error:'该 Agent 已达到并发上限（'+profile.maxConcurrency+'），请等待当前任务完成后重试'
      })
    }
    if (!session) {
      let overrides
      try { if(profile) overrides=registry.runtime(profile) }
      catch(e) { return reply(422,e instanceof DirectoryError?e.message:profile?.providerId?'请检查服务商凭证、Skill 和 MCP 配置':'Check Skill and MCP settings') }
      const config={...agents[name],...overrides,apiKey,isOpenCode:name==='opencode'}
      if(visionHandshake)config.args=[...(config.args||[]),'--patch',config.visionPatch]
      const info=inspectEngine(name,config)
      if(info && info.state!=='installed'){
        const error=info.custom||info.state==='invalid'?'引擎路径不可用，请检查 '+info.setting+' 和执行权限':'未找到 '+info.binary+'，请在终端运行 '+info.install
        return reply(503,{error,code:'ENGINE_UNAVAILABLE',engine:name,install:info.install})
      }
      if(config.requiresPi && config.mcpServers?.length) return reply(422,'当前 Pi 适配器不支持转发 MCP 配置')
      // An explicit deployment cap remains global. Otherwise keep the original
      // pool for direct engine calls and model probes independent of Agent chats.
      const legacyPool=limit==null&&(!profile||optionsOnly)
      const pool=legacyPool?[...sessions.values()].filter(s=>!s.profileChat):null
      if (legacyPool ? pool.length>=8 : limit!=null&&sessions.size>=limit) {
        // Model-list probes have no conversation history. Never evict a real chat.
        const probe=(pool??[...sessions.values()]).find(s=>!s.busy && !s.prompted)
        if (!probe) return reply(429,'Session limit reached')
        probe.close()
      }
      const dispose=()=>sessions.delete(key)
      // Starting the Codex bridge yields, so hold the thread until the engine exists.
      const pending={busy:true,pending:true,close(){if(sessions.get(key)===pending)sessions.delete(key)}}
      sessions.set(key,pending)
      try{
        session = await Session.open(config,dispose)
      }catch{
        pending.close()
        return reply(502,'无法启动引擎，请检查服务商配置和工作目录')
      }
      if(sessions.get(key)!==pending){
        session.close()
        return reply(409,'Thread busy')
      }
      session.visionHandshake=!!visionHandshake
      sessions.set(key,session)
    }
    let turn,prior=''
    if(history&&!optionsOnly){
      const model=useFlash?'deepseek-flash':requestedModel
      if(historyId&&!session.prompted)prior=history.context(owner,historyId)
      try{turn=history.begin(session,owner,threadId,runId,name,typeof model==='string'?model.slice(0,512):'',content,message?.files,principal,historyId)}
      catch(e){
        if(!session.prompted)session.close()
        if(e.status===404)return reply(404,e.message)
        if(e.status===409)return reply(409,e.message)
        return reply(503,'无法创建本地会话记录，请检查 SQLite 文件和磁盘空间')
      }
    }
    session.busy = true
    if(profile&&!optionsOnly){
      session.profileChat=true
      session.runningAgentId=profile.agentId
    }
    clearTimeout(session.idle)
    const policy={
      automatic:mode==='allow',interactive:!!(turn&&background&&mode!=='deny'),mayAutoApprove,
      setAutomatic(enabled){
        this.automatic=enabled
        events.permissionMode(enabled?'allow':'ask')
      }
    }
    if(turn&&background){
      if(policy.interactive)turn.policy=policy
      turn.background=true
      turn.stop=()=>session.close()
      turn.requests=new Map()
    }
    if(turn)res.setHeader?.('X-Session-Id',session.historyId)
    const events = optionsOnly ? null : stream(res,threadId,runId,session.child?.stdout,{pi:name==='piagent',details:input.includeToolDetails===true,requests:turn?.requests,textOffset:turn?()=>turn.answer.length:undefined})
    if(turn&&events)turn.activity=events.items
    const meter=turnMeter()
    function finishRun(result,error){
      const usage=meter.finish(result)
      if(turn)turn.usage=usage
      session.usage=accumulate(session.usage,usage)
      events.finish(result,error,usage,session.usage)
    }
    const deadline=Date.now()+timeout
    const timer = setTimeout(() => session.close('TIMEOUT'),timeout)
    const ping = optionsOnly ? null : setInterval(() => res.write(': keepalive\n\n'),15000)
    const abort = () => {
      clearInterval(ping)
      if(!background)session.close('DISCONNECTED')
    }
    res.once('close',abort)
    try {
      if (!session.id) await session.initialize()
      if(profile) {
        const settings={}
        for(const k of ['model','reasoning_effort','collaboration_mode']) if(profile[k]) settings[k]=profile[k]
        if(useFlash){
          if(!choices(session).find(o=>o.id==='model')?.options.some(m=>m.value==='deepseek-flash'))
            throw new OptionError('当前 DSH 账号未列出 deepseek-flash，请检查模型列表和凭证。')
          settings.model='deepseek-flash'
        }
        if(profile.providerId)await selectProviderModel(session,name,profile.model)
        else await configure(session,settings)
      }
      if(optionsOnly){
        const image=session.capabilities.image&&(!textOnly||!!profile?.imageModel)
        return reply(200,{agent:name,agentId:profile?.agentId,threadId,promptCapabilities:{...session.capabilities,image},
          imageModel:profile?.imageModel,warning:session.warning,options:choices(session)})
      }
      if(!profile) await configure(session,input.forwardedProps ?? {})
      const unsupported=message?.blocks.find(p=>p.type!=='text'&&(!session.capabilities[p.type]||p.type==='image'&&textOnly&&!useFlash))
      if(unsupported){
        const error=Error(profile?.providerId&&unsupported.type==='image'?'当前服务商模型未声明图片能力，请移除图片或切换模型':name==='dsh'&&unsupported.type==='image'?
          (textOnly&&!useFlash?'当前 DeepSeek 模型仅支持文本。请在 Agent 编辑页启用图片模型 deepseek-flash，或改用支持图片的模型。':'DSH 未提供图片能力，请检查 deepseek-flash 是否可用，并新建会话重试。'):
          '当前引擎未声明支持'+(unsupported.type==='image'?'图片':'音频')+'输入，请切换引擎或移除附件')
        events.finish(null,error)
        turn?.end('failed',error.message)
        if(!session.prompted)session.close()
        return
      }
      session.prompted = true
      if(turn&&!profile?.providerId)turn.model=choices(session).find(o=>o.id==='model')?.currentValue||turn.model
      const prompt=prior?(message?.blocks?(()=>{
        const blocks=message.blocks.slice()
        if(blocks[0]?.type==='text')blocks[0]={...blocks[0],text:prior+blocks[0].text}
        else blocks.unshift({type:'text',text:prior})
        return blocks
      })():prior+content):message?.blocks??content
      const result = await session.prompt(prompt,update=>{
        const snapshot=meter.update(update)
        if(snapshot)events.context(snapshot)
        if(turn&&update.sessionUpdate==='agent_message_chunk'&&update.content?.type==='text'&&typeof update.content.text==='string')
          turn.answer+=update.content.text
        events.update(update)
      },mode==='deny'?null:permissionQueue(approvals,events,session.cwd,deadline,principal,policy))
      if (!result?.stopReason) throw new Error('INVALID_PROMPT_RESULT')
      if(name==='codex'&&rejectedCodexModel(turn?.answer)){
        turn.answer=''
        throw Error('ACP_MODEL_UNAVAILABLE: 请刷新模型并选择当前账号可用的模型')
      }
      finishRun(result)
      turn?.end(result.stopReason==='cancelled'?'cancelled':'completed')
    } catch (error) {
      if (events) finishRun(null,error)
      turn?.end(['CANCELLED','DISCONNECTED','PROFILE_CHANGED'].includes(error.message)?'cancelled':'failed',error.message)
      if (!(error instanceof OptionError)) session.close()
      if (!events&&!res.destroyed) reply(502,{error:error.message,warning:session.warning})
    } finally {
      clearTimeout(timer)
      clearInterval(ping)
      res.off('close',abort)
      session.runningAgentId=undefined
      session.busy = false
      if (!session.closed) session.idle = setTimeout(() => session.close(),session.prompted?idle:Math.min(idle,60000)).unref()
    }
  })
  server.shutdown = () => {
    for (const session of sessions.values()) session.close()
    history?.close()
    server.close()
    server.closeAllConnections()
  }
  return server
}

export function createStudioServer(dir){
  const env = process.env
  const file=resolve(dir,'commands.json')
  return bridge({agents,token:env.BRIDGE_TOKEN,origin:env.UI_ORIGIN,
    studioFile:resolve(dir,'registry.json'),adminToken:env.STUDIO_TOKEN||env.BRIDGE_TOKEN,
    listenHost:env.HOST||'127.0.0.1',
    commands:existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{}})
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {serve}=await import('./src/runtime/service.js')
  await serve(resolve(import.meta.dirname,'agent-console'),Number(process.env.PORT||8787),createStudioServer)
}
