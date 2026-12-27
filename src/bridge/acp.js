import {addProxyExceptions} from '../runtime/proxy.js'
import {configureProvider,prepareProvider} from '../runtime/providers.js'
import {resolve} from 'node:path'
import {failure,dshWarning,explainMcpFailure} from './diagnostics.js'
import {cliPath,windowsCommand} from '../runtime/engines.js'
import spawn from 'cross-spawn'
import { createInterface } from 'node:readline'

export class Session {
  pending = new Map()
  seq = 0

  // Some providers need an asynchronous local helper, such as the Codex Chat Completions bridge.
  static async open(config,onClose){
    if(!config.provider)return new Session(config,onClose)
    const provider=await prepareProvider(config.provider)
    try{return new Session({...config,provider},onClose)}
    catch(e){
      provider.bridge?.close()
      throw e
    }
  }

  constructor({command, provider, args = [], cwd, apiKey, keyPatch, directEndpoints=[], isKimi, requiresPi, localHttp, isOpenCode=false, instructions='', mcpServers=[]}, onClose) {
    this.instructions = instructions
    this.mcpServers = mcpServers
    this.directEndpoints = directEndpoints
    this.cwd = cwd
    this.onClose = onClose
    const { STUDIO_TOKEN, BRIDGE_TOKEN, DEEPSEEK_API_KEY, AGUI_DSH_API_KEY, ...env } = process.env
    if(process.platform==='win32'){
      // Windows environment keys are case insensitive even when copied into a JS object.
      for(const key of Object.keys(env))if(/^(path|studio_token|bridge_token|deepseek_api_key|agui_dsh_api_key)$/i.test(key))delete env[key]
      command=windowsCommand(command,cwd,cliPath())
    }
    env.PWD=cwd
    env.PATH=cliPath()
    this.isPi=!!requiresPi
    if(requiresPi){
      env.PI_SKIP_VERSION_CHECK='1'
      env.STUDIO_PI_BIN=env.PI_ACP_PI_COMMAND||(process.platform==='win32'?'pi.cmd':'pi')
      env.STUDIO_PI_EXTENSION=resolve(import.meta.dirname,'../..','adapters/pi/limit.js')
      env.PI_ACP_PI_COMMAND=resolve(import.meta.dirname,'../..','adapters/pi',process.platform==='win32'?'launch.cmd':'launch.sh')
    }
    // OpenCode's ACP process accesses its own server over loopback.
    this.isOpenCode=isOpenCode
    if(isOpenCode&&localHttp)args=[...args,'--print-logs','--log-level','ERROR']
    // The Codex bridge listens on loopback, which must bypass any proxy even without modelDirect.
    addProxyExceptions(env,localHttp||provider?.bridge?[...directEndpoints,'127.0.0.1','localhost','::1']:directEndpoints)
    let cleanup
    if(provider){
      args=[...args]
      this.providerEngine=provider.engine
      this.modelDirect=!!provider.modelDirect
      this.providerProtocol=provider.protocol
      cleanup=configureProvider(provider,env,args)
    }
    if (apiKey&&!provider) {
      env.AGUI_DSH_API_KEY = apiKey
      if (keyPatch) args = [...args,'--patch',keyPatch]
    }
    this.isDsh=!!keyPatch
    const privateLogs=provider||apiKey||mcpServers.some(s=>s.headers?.length||s.env?.length)
    this.debug = process.env.ACP_DEBUG && !privateLogs
    let child
    try{child = this.child = spawn(command, args, {cwd, env, windowsHide:true, stdio:['pipe','pipe',this.isDsh||this.isPi||isKimi||isOpenCode ? 'pipe' : privateLogs||process.env.AGENT_STUDIO_BACKGROUND&&!this.debug ? 'ignore' : 'inherit']})}catch(e){cleanup?.();throw e}
    if(cleanup)child.once('close',()=>{try{cleanup()}catch{}})
    if(this.isDsh||this.isPi||isKimi||isOpenCode){
      const logs=createInterface({input:child.stderr})
      logs.on('line',line=>{
        if(this.isPi){
          const match=/^\[pi \d+\] studio-usage (\{.{1,350}\})$/.exec(line)
          if(match){
            try{this.update?.({sessionUpdate:'studio_usage',usage:JSON.parse(match[1])})}catch{}
          }
          return
        }
        if(isOpenCode){
          // Some OpenCode versions end the turn normally even after provider errors.
          // Keep the classified message only. Raw logs can contain credentials.
          if(this.update&&/service=(?:session\.processor|llm)\b/.test(line)&&!/(?:small=true|agent=title)\b/.test(line)){
            const classified=failure('session/prompt',{message:line.slice(0,4096)},this)
            if((classified.startsWith('ACP_')||classified==='模型服务认证失败，请检查 API Key')&&!this.providerError?.startsWith('ACP_AUTH_REQUIRED'))
              this.providerError=classified
            // Only count primary model transport failures, never titles or tool logs.
            if(classified.startsWith('ACP_NETWORK_ERROR:')&&/^ERROR .*service=llm .*providerID=buildify\b/.test(line)
              &&/\b(?:ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|ConnectionReset|ConnectionRefused)\b/i.test(line)){
              this.onConnectionFailure?.(classified)
            }
          }
          return
        }
        if(isKimi && /current subscription does not have access to Kimi Code/i.test(line)) this.subscriptionDenied=true
        if(!provider&&/model listing.*HTTP 401/i.test(line)) this.warning=dshWarning
        if(this.debug) console.error(line)
      })
    }
    child.on('error', () => this.close('SPAWN_FAILED'))
    child.on('close', () => this.close('AGENT_EXITED'))
    child.stdin.on('error', () => this.close('PIPE_ERROR'))
    const lines = createInterface({input: child.stdout})
    lines.on('line', line => {
      if (this.closed || !line.trim()) return
      try { this.receive(JSON.parse(line)) }
      catch { this.close('INVALID_ACP') }
    })
  }

  send(data) {
    if (!this.closed) this.child.stdin.write(JSON.stringify({jsonrpc:'2.0', ...data}) + '\n')
  }

  receive({id, method, params, result, error}) {
    if (method) {
      if (id != null) {
        if (method === 'session/request_permission') {
          const respond=optionId=>this.send({id,result:{outcome:optionId===undefined
            ?{outcome:'cancelled'}:{outcome:'selected',optionId}}})
          if(this.permissions&&params?.sessionId===this.id)this.permissions.ask(params,respond)
          else {
            respond()
            const {title,kind,toolCallId}=params?.toolCall??{}
            this.update?.({sessionUpdate:'permission_denied',title,kind,toolCallId})
          }
        } else this.send({id, error:{code:-32601, message:'Unsupported method'}})
      } else if(this.isDsh&&method==='_studio/usage'&&params?.sessionId===this.id){
        this.update?.({sessionUpdate:'studio_usage',usage:params.usage})
      } else if (method === 'session/update' && params.sessionId === this.id) {
        if (params.update.sessionUpdate === 'current_model_update' && this.legacyModels)
          this.legacyModels.currentModelId = params.update.currentModelId
        if (params.update.sessionUpdate === 'config_option_update' && Array.isArray(params.update.configOptions))
          this.options = params.update.configOptions
        this.update?.(params.update)
      }
      return
    }
    const call = this.pending.get(id)
    if (!call) return
    this.pending.delete(id)
    if (error && this.debug) console.error(error.message, typeof error.data === 'string' ? error.data.slice(0,350) : error.data?.details?.slice?.(0,350) ?? error.data?.message)
    if (!error) return call.resolve(result)
    const message=failure(call.method,error,this)
    if(message.startsWith('ACP_MCP_FAILED:')){
      explainMcpFailure(error,this,message).then(hint=>call.reject(Error(this.closed||hint)),()=>call.reject(Error(message)))
    }else call.reject(Error(message))
  }

  request(method, params) {
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(new Error(this.closed))
      const id = ++this.seq
      this.pending.set(id, {resolve, reject, method})
      this.send({id, method, params})
    })
  }

  async initialize() {
    const init = await this.request('initialize', {protocolVersion:1, clientCapabilities:{},
      clientInfo:{name:'buildify-agent-console', version:'1.0.0'}})
    if (init.protocolVersion !== 1) throw new Error('UNSUPPORTED_VERSION')
    const caps=init.agentCapabilities?.promptCapabilities
    this.capabilities={image:caps?.image===true,audio:caps?.audio===true}
    if (this.mcpServers.some(s=>s.type==='http') && !init.agentCapabilities?.mcpCapabilities?.http)
      throw new Error('引擎未声明支持 HTTP MCP')
    const session = await this.request('session/new', {cwd:this.cwd, mcpServers:this.mcpServers})
    if (!session.sessionId) throw new Error('NO_SESSION')
    this.id = session.sessionId
    this.options = session.configOptions ?? []
    this.legacyModels = session.models
  }

  async prompt(text, update, permissions) {
    if (!this.id) await this.initialize()
    const prompt=Array.isArray(text)?text.slice():[{type:'text',text}]
    if(this.instructions){
      const prefix=this.instructions+'\n\n---\n用户请求\n'
      if(prompt[0]?.type==='text')prompt[0]={type:'text',text:prefix+prompt[0].text}
      else prompt.unshift({type:'text',text:prefix})
    }
    this.permissions=permissions
    this.providerError=undefined
    let hasText=false,hasTool=false
    if(this.isOpenCode&&this.providerEngine){
      let failures=0,last=-Infinity
      this.onConnectionFailure=message=>{
        // OpenCode can log the same failure twice. Its retries start ~2s apart.
        const now=performance.now()
        if(this.closed||hasText||hasTool||now-last<1000)return
        last=now
        if(++failures>=3){
          this.close(message)
          return
        }
        update({sessionUpdate:'studio_model_retry',attempt:failures})
      }
    }
    this.update = this.isOpenCode?event=>{
      if(event.sessionUpdate==='agent_thought_chunk')this.onConnectionFailure=null
      if(event.sessionUpdate==='agent_message_chunk'&&event.content?.type==='text'&&event.content.text?.trim())hasText=true
      if(['tool_call','tool_call_update','permission_denied'].includes(event.sessionUpdate))hasTool=true
      update(event)
    }:update
    try {
      const result=await this.request('session/prompt', {sessionId:this.id, prompt})
      if(this.isOpenCode&&!hasText&&result?.stopReason==='end_turn'){
        // stdout and stderr are independent pipes. Drain a trailing diagnostic.
        if(!this.providerError)await new Promise(resolve=>setTimeout(resolve,80))
        if(this.providerError)throw Error(this.providerError)
        if(!hasTool)throw Error('ACP_EMPTY_RESPONSE: OpenCode 没有返回正文或工具调用，请检查所选模型和登录状态')
      }
      return result
    } finally {
      this.onConnectionFailure=null
      this.permissions?.clear()
      this.permissions=null
      this.update = null
    }
  }

  close(reason = 'CANCELLED') {
    if (this.closed) return
    this.permissions?.clear()
    if (this.id && this.update) this.send({method:'session/cancel', params:{sessionId:this.id}})
    this.closed = reason
    clearTimeout(this.idle)
    this.onClose()
    for (const call of this.pending.values()) call.reject(new Error(reason))
    this.pending.clear()
    const child = this.child
    child.stdin.end()
    const kill = signal => {
      if (child.exitCode === null && !child.signalCode) child.kill(signal)
    }
    setTimeout(() => kill('SIGTERM'), 250).unref()
    setTimeout(() => kill('SIGKILL'), 2000).unref()
  }
}
