import {tr} from '../../i18n/index.js'
import {revealActiveLink} from '../../shared/navigation.js'
import React,{useState} from 'react'
import {Choice,Clip} from '../../shared/common.jsx'
import './api-docs.css'

const topics=[
 ['auth',tr("快速接入")],['health',tr("服务状态"),'GET','/health'],['agents',tr("可用 Agent"),'GET','/api/agents'],
 ['options',tr("模型与配置"),'POST','/ag-ui/options'],['chat',tr("发起对话"),'POST','/ag-ui'],['files',tr("图片与附件"),'POST','/api/files'],
 ['events',tr("解析消息流"),'SSE'],['usage',tr("Token 用量"),'SSE'],['permissions',tr("工具授权"),'POST','/ag-ui/permissions'],
 ['cancel',tr("释放会话"),'POST','/ag-ui/cancel'],['engine',tr("直接调用引擎")],['errors',tr("错误处理")]
]
function Code({title,children}){
 const text=typeof children==='string'?children:JSON.stringify(children,null,2)
 return <div className="codebox"><div className="row"><span>{title}</span><Clip text={text}>{tr("复制")}</Clip></div><pre>{text}</pre></div>
}
function Fields({rows}){
 return <dl>{rows.map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
}
export function ApiDocs({agents,topic}){
 const list=agents.filter(a=>a.enabled)
 const [selected,select]=useState('')
 const [auth,setAuth]=useState('bearer')
 const profile=list.find(a=>a.agentId===selected)||list[0]
 const agentId=profile?.agentId||'YOUR_AGENT_ID'
 const engine=profile?.engine||'codex'
 const [id,title,method,path]=topics.find(([k])=>k===topic)||topics[0]
 React.useEffect(()=>revealActiveLink('.ref-links'),[id])
 const header=(auth==='bearer'?'Authorization: Bearer ':'X-API-Key: ')+'$BRIDGE_TOKEN'
 const base={threadId:'demo',forwardedProps:{agentId}}
 const chat={...base,runId:'run-1',messages:[{role:'user',content:tr("你好，请介绍一下自己")}]}
 function curl(url,body,label=tr("请求示例")){
  const lines=['curl -i'+(url==='/ag-ui'?'N':'')+' '+location.origin+url,'-H "'+header+'"']
  if(body)lines.push("-H 'Content-Type: application/json'","-d '"+JSON.stringify(body,null,2).replaceAll("'","'\\''")+"'")
  return <Code title={label+' · cURL'}>{lines.join(' \\\n  ')}</Code>
 }
 const request={requestId:tr("替换为事件中的 requestId"),decision:'reject'}
 return <div className="api-ref">
  <div className="ref-top"><div><h1>{tr("接口文档")}</h1><span>{location.origin}</span></div>
   <div className="ref-controls">
    {profile&&<Choice label={tr("示例 Agent")} options={list.map(a=>[a.agentId,a.name])} value={agentId} onChange={select}/>}
    <Choice label={tr("鉴权方式")} options={[['bearer','Bearer Token'],['key','X-API-Key']]} value={auth} onChange={setAuth}/>
   </div>
  </div>
  <div className="ref-links">{topics.map(([key,name,verb])=><a href={'#/docs/'+key} key={key} aria-current={key===id?'page':undefined}>{name}{verb&&<b data-method={verb}>{verb}</b>}</a>)}</div>
  <div className="ref-body">
   <h2>{title}</h2>
   {method&&<div className="ref-url"><b data-method={method}>{method}</b>{path||'text/event-stream'}{path&&<Clip text={location.origin+path} title={tr("复制接口地址")}/>}</div>}
   {id==='auth'&&<>
    <p>{tr("在")} <a href="#/api">{tr("API 接入")}</a> {tr("为应用创建密钥，建议限定到单个 Agent。将完整密钥保存在调用方的 BRIDGE_TOKEN 环境变量中。示例使用 Bash / Zsh，右上角可切换请求头和示例 Agent。")}</p>
    <Fields rows={[
     ['Authorization',tr("Bearer 后加一个空格和完整密钥。也可改用 X-API-Key 直接传密钥，两者只能选一个。")],
     ['Content-Type',tr("对话使用 application/json，请求体最多 12 MiB，用户文字最多 1 MiB。附件上传使用原始二进制。")],
     ['X-DeepSeek-API-Key',tr("可选，仅 dsh 可用。覆盖本次模型服务凭证，仍需网关鉴权。续聊和取消时保持相同。")],
     [tr("访问范围"),tr("应用密钥不能管理配置。工具确认需额外开启，勿向网页访客分发密钥或管理员凭证。")]
    ]}/>
    <h3>{tr("1 · 验证密钥并获取 Agent ID")}</h3>{curl('/api/agents')}
    <h3>{tr("2 · 接收第一条流式回复")}</h3>
    <p>{tr("确认示例 agentId 在上一步返回的列表中。使用")} <a href="#/docs/chat">{tr("对话接口")}</a> {tr("续聊，按需接入")} <a href="#/docs/permissions">{tr("工具授权")}</a>{tr("。")}</p>{curl('/ag-ui',chat)}
   </>}
   {id==='health'&&<><p>{tr("检查网关可用性。agents 是已配置的引擎 ID，sessions 包括空闲会话。安装状态、登录状态和模型连通性需单独验证。")}</p>{curl(path)}<Code title={tr("200 · 示例")}>{{agents:['codex','dsh'],sessions:1}}</Code></>}
   {id==='agents'&&<><p>{tr("无需参数。仅返回当前密钥可见且已启用的 Agent。使用 agentId 调用，name、description 和 icon 用于展示，engine 标识底层引擎，maxConcurrency 为正整数时表示并发上限，null 表示不限并发。")}</p>{curl(path)}<Code title={tr("200 · 示例")}>{{agents:[{agentId,name:profile?.name||tr("示例助手"),description:'',engine,maxConcurrency:profile?.maxConcurrency??null,icon:profile?.icon?.length<60?profile.icon:''}]}}</Code></>}
   {id==='options'&&<><p>{tr("已绑定服务商的 Agent 只需传 agentId。地址和密钥由管理台管理，检查配置不代表上游已允许生成。")}</p><p>{tr("必填 threadId 和 forwardedProps，格式与")} <a href="#/docs/chat">{tr("对话接口")}</a> {tr("相同。请求会启动或复用本地会话，可能需要先在 CLI 登录。")}</p>{curl(path,base)}
    <Code title={tr("200 · 示例")}>{{agent:engine,agentId,threadId:'demo',promptCapabilities:{image:true,audio:false},options:[{id:'model',name:'Model',currentValue:'example',options:[{name:'Example',value:'example',acpValue:'example'}]}]}}</Code>
    <p>{tr("promptCapabilities.image 和 audio 表示引擎声明的输入能力，具体模型也需支持。currentValue 表示当前选择。选项由引擎提供，可能为空。warning 为可选提示。Agent 使用已保存的模型，需要动态选择时请")} <a href="#/docs/engine">{tr("直接调用引擎")}</a>{tr("。")}</p></>}
   {id==='chat'&&<><p>{tr("返回 200 后保持连接，按")} <a href="#/docs/events">{tr("SSE 事件")}</a> {tr("读取结果。响应头 X-Session-Id 对应管理台历史记录。")}</p>
    <Fields rows={[
     ['threadId',tr("必填字符串。1–128 位英文字母、数字、下划线、点或短横线。相同密钥和 Agent 下复用该值可续聊。")],
     ['runId',tr("必填字符串，格式同 threadId，每轮换新值。")],
     ['messages',<span>{tr("只读取末项，role 为 user。content 可传文本或由 text、image、audio、file 组成的数组。详见")}<a href="#/docs/files">{tr("图片与附件")}</a>{tr("。")}</span>],
     ['forwardedProps',tr("必填对象。指定 agentId 时只传该字段，自动应用工作目录、提示词、模型、Skill 和 MCP 配置。")],
     ['permissionMode',<span>{tr("可选字符串。ask 每次询问，allow 全部授权，deny 全部拒绝（默认）。详见")} <a href="#/docs/permissions">{tr("工具授权")}</a>{tr("。")}</span>],
     ['includeToolDetails',tr("可选布尔值，默认 false。开启工具参数预览，命令和路径可能包含敏感信息。")]
    ]}/>{curl(path,chat)}<p>{tr("同一线程同时只能运行一轮。使用 agentId 时，不同线程和密钥共享该 Agent 的并发名额，等待授权也计入。超限直接返回 429，不排队。默认单轮限时 5 分钟，空闲 15 分钟回收。断开流会释放上下文，历史记录不会自动恢复到新会话。")}</p></>}
   {id==='files'&&<>
    <p>{tr("可只发附件，也可在最后一条用户消息的 content 数组中混排文字与附件。先用")} <a href="#/docs/options">{tr("模型与配置")}</a> {tr("查询 promptCapabilities。引擎未声明图片或音频能力时会收到 RUN_ERROR。")}</p>
    <p>{tr("DeepSeek V4 Pro 用户可在 Agent 编辑页开启「含图消息使用 DeepSeek Flash」。含图片的整轮使用 deepseek-flash，之后的纯文字恢复已保存模型。API 调用沿用该配置，图片需使用账号可用的视觉模型。")}</p>
    <h3>{tr("1 · 上传原始文件")}</h3>
    <p>{tr("每次上传一个文件，不使用 multipart。Content-Type 填写文件的 MIME 类型，X-File-Name 使用 encodeURIComponent 编码。")}</p>
    <Code title={tr("上传 · cURL")}>{'curl -i '+location.origin+'/api/files -H "'+header+'" -H "Content-Type: image/png" -H "X-File-Name: demo.png" --data-binary @demo.png'}</Code>
    <Code title={tr("201 · 返回示例")}>{{fileId:tr("file_示例"),url:tr("/files/file_示例"),name:'demo.png',type:'image',mimeType:'image/png',size:8192,expiresAt:1893456000000}}</Code>
    <h3>{tr("2 · 使用同一把密钥发送")}</h3>
    {curl('/ag-ui',{...chat,messages:[{role:'user',content:[{type:'text',text:tr("请描述这张图")},{type:'image',fileId:tr("替换为上一步返回的 fileId")}]}]})}
    <Fields rows={[
     ['image',tr("PNG、JPEG、WebP、GIF。支持 fileId、原始 Base64 data 加 mimeType，或可直接访问的公网 HTTPS 图片 url（IPv4、443 端口、不跟随重定向）。")],
     ['audio',tr("MP3、WAV。使用 fileId 或 Base64 data 加 mimeType。")],
     ['file',tr("任意 UTF-8 文本（含代码和配置），以及 PDF、DOCX 正文和 XLSX 单元格。其他二进制文件会保留原文件，并向模型说明无法提取文字。使用 fileId 或 Base64 data 加 name、mimeType。不执行宏、公式或 OCR。")],
     [tr("限制"),tr("每轮最多 6 个附件、合计 8 MiB，提取文字最多 16 万字符。PDF 最多 200 页。每把密钥的待发送附件共 64 MiB。")],
     ['GET /files/{fileId}',tr("上传响应的 url 是本地相对地址。图片可在已登录的管理台内预览，外部应用需带原密钥访问。也可在消息内容块的 url 中使用此路径，替代 fileId。")],
     ['GET /api/files/{fileId}',tr("以原密钥下载原文件。未发送的文件一小时后过期，关联会话后保留到最后一个引用它的会话被删除。管理员可在历史会话中查看。")],
     ['DELETE /api/files/{fileId}',tr("使用原密钥删除该文件及所有历史关联，成功返回 204。不会撤回已发送给模型的内容。")]
    ]}/>
    <Code title={tr("content 数组 · 其他写法")}>{[{type:'text',text:tr("总结文档")},{type:'file',name:'notes.txt',mimeType:'text/plain',data:'SGVsbG8='},{type:'image',url:'https://example.com/image.jpg'}]}</Code>
   </>}
   {id==='events'&&<><p>{tr("逐块解码 UTF-8，按空行分隔事件，忽略以冒号开头的心跳。对 data: 后的内容执行 JSON.parse。时间戳单位为毫秒。")}</p>
    <Code title={tr("消息片段")}>{tr("data: {\"type\":\"TEXT_MESSAGE_CONTENT\",\"messageId\":\"m1\",\"delta\":\"你好\"}\n\ndata: {\"type\":\"TEXT_MESSAGE_END\",\"messageId\":\"m1\"}\n\n")}</Code>
    <Fields rows={[
     ['RUN_STARTED',tr("本轮开始，携带 threadId、runId。")],
     ['TEXT_MESSAGE_START',tr("按 messageId 建立消息，依序拼接 TEXT_MESSAGE_CONTENT 的 delta，收到 TEXT_MESSAGE_END 后结束该条消息。")],
     ['CUSTOM',tr("按 name 区分 acp.tool_call、acp.tool_call_update、acp.plan、acp.thinking 等。按 value.step.index 更新本轮步骤。可选预览字段有 toolName、parameters 和 exitCode。")],
     ['acp.permission_request',<a href="#/docs/permissions">{tr("保持连接，另发请求确认或拒绝")}</a>],
     ['RUN_FINISHED',<span>{tr("本轮结束，读取 result.stopReason 和")} <a href="#/docs/usage">{tr("Token 用量")}</a>{tr("。")}</span>],
     ['RUN_ERROR',tr("本轮失败，读取 message。若连接提前结束且未收到终态，按中断处理。")]
    ]}/></>}
   {id==='usage'&&<>
    <p>{tr("对话自动记录用量，无需增加请求参数。监听 RUN_FINISHED，读取 result.usage 和 result.sessionUsage。发生 RUN_ERROR 时可检查事件顶层的同名字段。")}</p>
    <Code title={tr("RUN_FINISHED · 事件节选")}>{{type:'RUN_FINISHED',result:{stopReason:'end_turn',usage:{totalTokens:1024,inputTokens:700,outputTokens:24,cachedReadTokens:300,thoughtTokens:12,context:{used:1024,size:8192}},sessionUsage:{turns:3,reportedTurns:2,totalTokens:2048,inputTokens:1400,outputTokens:48,cachedReadTokens:600,thoughtTokens:24}}}}</Code>
    <Fields rows={[
     ['usage',tr("本轮引擎返回的统计。字段缺失表示未上报，0 表示明确上报为零。")],
     ['totalTokens',tr("引擎报告的总量。各模型的统计范围可能不同，多次调用工具时可能只包含最后一次模型请求。请以服务商账单为准。")],
     ['inputTokens / outputTokens',tr("输入、输出用量。可对比各轮输入，排查过长的提示词或工具输出。")],
     ['cachedReadTokens / cachedWriteTokens',tr("缓存读取和写入。部分引擎已计入输入，避免重复相加。")],
     ['thoughtTokens',tr("推理用量，可能包含在输出内。")],
     ['sessionUsage',tr("当前会话各字段的已上报值之和。turns 为轮数，reportedTurns 为返回 totalTokens 的轮数。不要将不同轮的累计值再次相加。")],
     ['acp.model_retry',tr("OpenCode 在首次输出前遇到模型连接错误，attempt 表示重试次数，最多 2 次。")],
     ['acp.context_usage',tr("CUSTOM 事件的 value.used 和 value.size 表示当前上下文占用和容量。usage.context 保留本轮最后一次快照，不计入累计消耗。")]
    ]}/>
    <p>{tr("DeepSeek（DSH）和 Pi 通过本地扩展采集每次模型调用的用量。同一轮内多次调用会合并，缓存命中与写入分别显示。升级前未采集的记录仍显示未上报。")}</p>
    <p>{tr("使用 X-Session-Id 在管理台历史会话中定位对应记录。历史页按整场会话汇总，包含其他分页。")}</p>
   </>}
   {id==='permissions'&&<>
    <p>{tr("在 POST /ag-ui 顶层传 permissionMode，每轮独立生效。在")} <a href="#/api">{tr("API 接入")}</a> {tr("为密钥分别启用所需权限，两个开关默认关闭。")}</p>
    <Fields rows={[
     [tr("deny · 全部拒绝"),tr("默认值。拒绝本轮所有 ACP 权限请求，不等待回调。无法阻止引擎自行执行无需授权的工具。")],
     [tr("ask · 每次询问"),tr("需要「工具确认权限」。接收授权事件，按下方流程提交用户决定。")],
     [tr("allow · 全部授权"),tr("需要「允许自动授权」。自动选择第一个 allow_once，可能执行命令或修改文件。仅提供永久授权时拒绝。无需回调。")]
    ]}/>
    <p>{tr("管理台默认询问。旧参数 interactivePermissions 为 true 时等同 ask，false 等同 deny。请勿同时传新旧参数，冲突或模式无效返回 422。权限不足返回 403。")}</p>
    <h3>{tr("询问模式的调用流程")}</h3>
    <h3>{tr("1 · 发起对话并保持连接")}</h3>
    {curl('/ag-ui',{...chat,messages:[{role:'user',content:tr("请列出当前目录的文件")}],permissionMode:'ask',includeToolDetails:true})}
    <h3>{tr("2 · 向用户展示操作和选项")}</h3>
    <Code title={tr("CUSTOM · 事件节选")}>{{type:'CUSTOM',name:'acp.permission_request',value:{title:tr("列出文件"),permission:{requestId:tr("示例 ID"),cwd:'/project',choices:[tr("允许一次")],expiresAt:1893456000000}}}}</Code>
    <p>{tr("展示 value.title、工作目录和可用的 value.step.parameters。expiresAt 是毫秒时间戳，最多等待 120 秒且不超过本轮期限。只有引擎提供单次允许选项时才会询问。")}</p>
    <h3>{tr("3 · 用发起请求的同一把密钥提交决定")}</h3>
    <Fields rows={[[ 'requestId',tr("必填字符串，取自 value.permission.requestId。单次有效。")],['decision',tr("必填。拒绝传字符串 \"reject\"。用户明确同意后传 choices 的数字索引，例如 0 表示第一个选项。请勿自动同意。")]]}/>
    {curl(path,request,tr("另开终端 · 拒绝示例"))}
    <p>{tr("204 无响应体。原流返回 acp.permission_granted 或 acp.permission_denied，继续读取至本轮结束。超时、断开或取消均不会放行。密钥无权限或不匹配返回 403，失效请求返回 409，选项无效返回 422。")}</p>
   </>}
   {id==='cancel'&&<><p>{tr("传入原请求的 threadId 和 forwardedProps，保持密钥一致。停止任务并释放上下文，保留 SQLite 历史。已释放的线程也返回 204，无响应体。")}</p>{curl(path,base)}</>}
   {id==='engine'&&<><p>{tr("使用「全部 Agent 和引擎」范围的密钥。将 forwardedProps.agent 设为引擎 ID，跳过已保存的 Agent 配置。先查询选项，再按需添加 model、reasoning_effort、collaboration_mode，填写对应选项的 value。")}</p>
    {curl('/ag-ui/options',{...base,forwardedProps:{agent:engine}})}
    {curl('/ag-ui',{...chat,forwardedProps:{agent:engine,model:tr("替换为返回的 value")}})}
    <p>{tr("兼容路径支持 POST /ag-ui/")}{engine}、POST /ag-ui/{engine}{tr("/options 和 DELETE /ag-ui/")}{engine}{tr("/threads/demo。路径已指定引擎时可省略 agent，不能传 agentId。")}</p></>}
   {id==='errors'&&<><p>{tr("先检查 HTTP 状态码。错误正文可能是 JSON 字符串或对象。流式请求还需检查 RUN_ERROR，避免重复执行已产生副作用的工具。")}</p><Fields rows={[
    ['400 / 401',tr("检查 JSON、重复鉴权头、密钥是否过期或已停用。")],['403',tr("检查来源、Agent 范围、工具确认权限和请求归属。")],['404 / 405',tr("检查路径、HTTP 方法和 Agent 启用状态。")],['409',tr("线程忙时等待上一轮完成。已过期或已处理的授权请求不可重放。")],['413 / 415 / 422',tr("检查请求大小、Content-Type、字段类型、选项索引和工作目录。")],['429',tr("AGENT_CONCURRENCY_LIMIT 表示 Agent 并发已满，等待任务结束后重试。Session limit reached 表示直调和模型查询的共享容量或部署配置的会话上限已满，可释放空闲会话。")],['502 / 503',tr("检查引擎安装、CLI 登录、配置和本地存储状态。")]
   ]}/></>}
  </div>
 </div>
}
