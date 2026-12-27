import {createConnection} from 'node:net'
import {proxyEndpoint} from '../runtime/proxy.js'

export function mcpNetworkHint(code){
 if(/\bECONNREFUSED\b/.test(code))return 'MCP 端口拒绝连接（ECONNREFUSED），请确认服务已启动、端口正确且允许访问'
 if(/\b(?:ENOTFOUND|EAI_AGAIN)\b/.test(code))return '无法解析 MCP 主机名，请检查地址和 DNS'
 if(/\b(?:ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT)\b/.test(code))return 'MCP 连接超时，请检查网络和服务状态'
 if(/\b(?:EHOSTUNREACH|ENETUNREACH)\b/.test(code))return '无法到达 MCP 服务，请检查网络路由'
}

// DSH may only report a failed tool sync. Check just that direct endpoint,
// without sending HTTP headers, credentials or a second MCP initialization.
async function directHint(address){
 const url=new URL(address)
 return new Promise(resolve=>{
  const socket=createConnection({host:url.hostname.replace(/^\[|\]$/g,''),port:Number(url.port)||(url.protocol==='https:'?443:80)})
  const timer=setTimeout(()=>finish(),1500)
  function finish(error){
   clearTimeout(timer)
   socket.destroy()
   resolve(mcpNetworkHint(error?.code))
  }
  socket.once('error',finish)
  socket.once('connect',()=>finish())
 }).catch(()=>undefined)
}

export async function explainMcpFailure(error,session,message){
 const detail=error.data?.details||error.message
 const servers=session.mcpServers
 const server=servers.length===1?servers[0]:servers.find(s=>typeof detail==='string'&&detail.includes('mcp-client('+s.name+')'))
 if(!server)return message
 if(session.isDsh&&server.type==='http'&&message.includes('MCP 初始化失败')&&session.directEndpoints?.includes(proxyEndpoint(server.url))){
  const hint=await directHint(server.url)
  if(hint)message='ACP_MCP_FAILED: '+hint
 }
 return server.name?message+' · '+server.name:message
}

// Classify locally. Raw provider errors may contain credentials, paths or prompts.
export const dshWarning='DSH 查询模型返回 401，当前仅显示内置列表。请检查 Agent 密钥、DEEPSEEK_API_KEY 或 DSH 凭据。'

export function failure(method,error,session){
 const detail=JSON.stringify(error)
 const code=Number.isInteger(error.code)?error.code:'unknown'
 const prefix=method+' failed ('+code+')'
 if(method==='session/new' && session.mcpServers?.length && /\bmcp\b|McpError|McpServer/i.test(detail)){
  if(/\b40[13]\b|unauthori[sz]ed|forbidden|authentication required/i.test(detail))
   return 'ACP_MCP_FAILED: MCP 授权失败，请检查服务凭证和访问权限'
  return 'ACP_MCP_FAILED: '+(mcpNetworkHint(detail)||'MCP 初始化失败，请在 MCP 编辑页测试连接和工具列表')
 }
 if(session.providerEngine&&(/unauthori[sz]ed|authentication (?:failed|required|error)|invalid.api.key|api.key.{0,60}invalid|\b401\b|\b403\b/i.test(detail)||error.code===-32000))
  return '模型服务认证失败，请检查 API Key'
 if(session.isOpenCode&&(error.code===-32000||/incorrect api[ _-]?key|invalid[ _-]?api[ _-]?key|api[ _-]?key (?:not|is invalid)|authentication required|unauthori[sz]ed|\b401\b/i.test(detail))){
  const provider=/providerID=openai\b/i.test(detail)?'OpenAI':'所选模型服务'
  return 'ACP_AUTH_REQUIRED: OpenCode 的'+provider+'凭证无效或已过期。请在终端运行 opencode auth login，选择对应服务重新登录，或切换至已授权的模型'
 }
 if(/workspace trust required|untrusted workspace/i.test(detail))
  return 'ACP_WORKSPACE_TRUST_REQUIRED: 请在对应工作目录中交互式启动 CLI，确认是否信任该目录'
 if(session.isPi&&/requires more credits|fewer max_tokens|can only afford/i.test(detail)){
  const counts=/requested up to (\d{1,9}) tokens, but can only afford (\d{1,9})/i.exec(detail)
  const hint=counts?'，本次请求上限 '+counts[1]+' tokens，当前最多可用 '+counts[2]+' tokens':''
  return 'ACP_BALANCE_REQUIRED: Pi 上游额度不足'+hint+'。请降低 OpenRouter 输出上限 PI_OPENROUTER_MAX_TOKENS、切换模型或检查余额'
 }
 if(session.isPi&&/\b402\b|insufficient (balance|credits)/i.test(detail))
  return 'ACP_BALANCE_REQUIRED: Pi 模型服务余额不足，请检查所选模型的服务商账户或切换模型'
 if(session.providerEngine&&session.isDsh&&session.providerProtocol!=='deepseek'){
  if(/does not declare image input|inline image prompts were not advertised|vision model/i.test(detail))
   return '当前服务商模型未声明图片能力，请移除图片或切换模型'
  if(/\b402\b|insufficient balance/i.test(detail))return '模型服务限流或额度不足'
 }
 if(session.isDsh&&/does not declare image input|inline image prompts were not advertised|model route could not be verified|vision model/i.test(detail))
  return 'ACP_IMAGE_UNSUPPORTED: 当前 DeepSeek 模型未提供图片能力，请确认可使用 deepseek-flash 并新建会话'
 if(session.isDsh&&/\b402\b|insufficient balance/i.test(detail))
  return 'ACP_BALANCE_REQUIRED: DeepSeek 余额不足，请检查 API 账户余额'
 if(session.isDsh&&/authentication (?:failed|error)|api.?key.{0,60}invalid|invalid.{0,20}api.?key|\b401\b/i.test(detail))
  return 'ACP_AUTH_REQUIRED: DeepSeek API Key 无效，请在 Agent 编辑页测试或更换密钥'
 if(/model_not_found|model (?:is )?(?:not found|unavailable)|unsupported model|no model (?:selected|configured)|does not have access to.*model/i.test(detail))
  return 'ACP_MODEL_UNAVAILABLE: 请刷新模型并选择当前账号可用的模型'
 if(session.isDsh&&/turn failed:\s*Not Found|\bnot_found_error\b/i.test(detail))
  return 'ACP_MODEL_UNAVAILABLE: 模型接口不存在，请检查服务地址。DSH 的 DeepSeek 接口需要 Anthropic 兼容地址'
 if(/\b429\b|rate.limit|quota exceeded/i.test(detail))
  return 'ACP_RATE_LIMIT: 模型服务限流或额度不足，请检查额度后重试'
 if(session.subscriptionDenied||/current subscription does not have access to Kimi Code/i.test(detail))
  return 'ACP_SUBSCRIPTION_REQUIRED: 当前账号没有 Kimi Code 使用权限，请检查订阅或选择已授权的模型'
 if(error.code===-32000 || /authentication required|unauthori[sz]ed|not (?:logged|signed) in|sign in required|\b401\b|(?:missing|invalid|no) api.?key|api.?key (?:not|is (?:not|invalid))/i.test(detail))
  return session.isDsh?'ACP_AUTH_REQUIRED: 请检查 DSH 的 DEEPSEEK_API_KEY 或通过 dsh web 配置凭据':'ACP_AUTH_REQUIRED: sign in through the agent CLI'
 if(/ENOENT|command not found|cli (?:is )?not (?:configured|found|installed)/i.test(detail))
  return 'ACP_CLI_UNAVAILABLE: 请检查引擎依赖的 CLI 是否已安装，以及服务的 PATH 和工作目录'
 if(/ETIMEDOUT|UND_ERR_SOCKET|connection ?(?:error|reset|refused)|unable to connect|socket connection was closed|ECONN|ENOTFOUND|fetch failed|timed? ?out|network error|\b50[234]\b/i.test(detail))
  return session.providerEngine&&!session.modelDirect
   ? 'ACP_NETWORK_ERROR: 请检查模型服务地址和网络。若代理连接失败，可在 Agent 编辑页开启「模型请求绕过代理」'
   : 'ACP_NETWORK_ERROR: 连接失败，请检查网络、代理和服务可用性'
 return method==='session/new' && session.mcpServers.length ? prefix+'，请检查工作目录与绑定的 MCP 服务' : prefix
}

// Some Codex ACP versions report a rejected model as a successful text turn.
// Only classify a standalone provider error envelope, never a quoted example.
export function rejectedCodexModel(text){
 if(!text||text.length>16384||!text.includes('model_not_found'))return false
 const payload=text.trim().replace(/^Warning: Model metadata for [^\n]*\n\s*/,'')
 try{
  const result=JSON.parse(payload)
  return result?.type==='error'&&result.status===400&&result.error?.code==='model_not_found'
 }catch{return false}
}
