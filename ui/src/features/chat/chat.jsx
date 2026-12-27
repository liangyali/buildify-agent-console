import {SessionMenu,loadHistory} from './session-menu.jsx'
import {tr,locale} from '../../i18n/index.js'
import {UploadedFiles,attachments,uploadParts,Files,FileChip} from '../../shared/attachments.jsx'
import {Usage} from '../../shared/usage.jsx'
import {Turn} from '../history/history.jsx'
import {SessionState} from '../history/sessions.jsx'
import {Permission} from './permission.jsx'
import {MessageViewport} from './message-viewport.jsx'
import {replyParts} from './reply-parts.js'
import {Activity} from './activity.jsx'
import {MarkdownReply} from '../../shared/markdown.jsx'
import React,{createContext,useContext,useEffect,useMemo,useRef,useState} from 'react'
import {useAui,useAuiState,AuiIf,AssistantRuntimeProvider,useLocalRuntime,ThreadPrimitive as Thread,MessagePrimitive as Message,ComposerPrimitive as Composer,ActionBarPrimitive as Actions} from '@assistant-ui/react'
import {Archive,ArrowUp,Copy,Square,Paperclip,Maximize2,Minimize2,Plus,X,Blocks} from 'lucide-react'
import {Choice,Clip,Avatar,EngineName,labels,api,workspaceHint} from '../../shared/common.jsx'
import './chat.css'

const Profile=createContext(null)
const Progress=createContext('')
function startOfDay(date=new Date()){
 const next=new Date(date)
 next.setHours(0,0,0,0)
 return next
}
function historyGroup(time){
 const day=startOfDay(new Date(time))
 const today=startOfDay()
 const yesterday=startOfDay()
 yesterday.setDate(yesterday.getDate()-1)
 if(day.getTime()===today.getTime())return tr("今天")
 if(day.getTime()===yesterday.getTime())return tr("昨天")
 return tr("更早")
}
function historyWhen(time){
 const date=new Date(time)
 if(startOfDay(date).getTime()===startOfDay().getTime())
  return date.toLocaleTimeString(locale,{hour12:false,hour:'2-digit',minute:'2-digit'})
 return date.toLocaleDateString(locale,{month:'short',day:'numeric'})
}
function ReplyProgress(){
 const status=useContext(Progress)
 if(!status)return null
 const streaming=status===tr("正在回复")
 const waiting=status===tr("等待回复")
 return <div className={'reply-progress'+(streaming?' streaming':waiting?' waiting':'')} role="status" aria-label={status}>
  <span aria-hidden="true"><i/><i/><i/></span>
  {!streaming&&status}
 </div>
}
function InlineActivity({data}){
 const running=useAuiState(s=>s.message.status?.type==='running')
 return <Activity items={data} running={running}/>
}
const replyComponents={Text:MarkdownReply,data:{by_name:{activity:InlineActivity}}}
function Reply(){
 const agent=useContext(Profile)
 const usage=useAuiState(s=>s.message.metadata.custom?.usage)
 const items=useAuiState(s=>s.message.metadata.custom?.activity)
 const running=useAuiState(s=>s.message.status?.type==='running')
 const hasText=useAuiState(s=>s.message.content.some(part=>part.type==='text'&&!!part.text))
 const busy=items?.some(item=>item.type!=='plan'&&!item.end)
 return <Message.Root className="reply">
 <div className="by"><Avatar id={agent.icon}/>{agent.name}</div>
 <div className="bubble"><Message.Parts components={replyComponents}/></div>
 <div className="reply-footer" data-running={running}>
 {running&&!busy&&<ReplyProgress/>}
 {usage&&<details className="chat-usage"><summary>{tr("用量")}</summary><Usage usage={usage}/></details>}
 {hasText&&<Actions.Root hideWhenRunning className="chat-reply-actions"><Actions.Copy className="small" title={tr("复制回复")} aria-label={tr("复制回复")}><Copy size={14}/></Actions.Copy></Actions.Root>}
 </div></Message.Root>
}
function User(){
 const items=useAuiState(s=>s.message.attachments)
 const hasText=useAuiState(s=>s.message.content.some(p=>p.type==='text'&&p.text))
 return <Message.Root className="user"><Files items={items}/>{hasText&&<div className="bubble"><Message.Parts/></div>}</Message.Root>
}
function explain(message,info,cwd){
 if(message.includes('ACP_WORKSPACE_TRUST_REQUIRED'))return workspaceHint(message,info,cwd)
 if(message.includes('sign in through the agent CLI'))return tr("请先在终端运行 ")+(info?.login||tr("对应 CLI"))+tr(" 完成登录后重试。")
 if(message.startsWith('Unsupported '))return tr("保存的模型或参数已不可用，请编辑 Agent 并刷新模型。")
 return ({'Thread busy':tr("上一轮仍在运行，请稍后再发送。"),'Session limit reached':tr("会话已满，请关闭空闲对话或取消旧线程。"),
 TIMEOUT:tr("请求超时，本次会话已释放。"),AGENT_EXITED:tr("引擎提前退出，请检查 CLI 和工作目录。"),INVALID_ACP:tr("引擎输出格式异常，请检查是否使用了 ACP 启动命令。")})[message]||tr(message)
}
function skillHint(skill){
 return skill.bundle?.description||skill.description||''
}
function skillQuery(text){
 if(!text.startsWith('/')||text.includes('\n'))return null
 return text.slice(1).trim().toLowerCase()
}
function SkillComposer({skills,children}){
 const aui=useAui()
 const text=useAuiState(s=>s.composer.text)
 const query=skillQuery(text)
 const open=query!=null
 const matches=open?skills.filter(skill=>!query||skill.name.toLowerCase().includes(query)||skillHint(skill).toLowerCase().includes(query)):[]
 const [active,setActive]=useState(0)
 useEffect(()=>{setActive(0)},[query,open])
 function pick(skill){
  aui.composer.setText(tr("请使用 Skill「{name}」：",{name:skill.name}))
 }
 function onKeyDown(e){
  if(!open)return
  if(e.key==='ArrowDown'){e.preventDefault();setActive(i=>matches.length?(i+1)%matches.length:0)}
  else if(e.key==='ArrowUp'){e.preventDefault();setActive(i=>matches.length?(i-1+matches.length)%matches.length:0)}
  else if(e.key==='Enter'&&!e.shiftKey&&matches.length){e.preventDefault();e.stopPropagation();pick(matches[active]||matches[0])}
  else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();aui.composer.setText('')}
 }
 return <div className="chat-composer-stack">
  {open&&<div className="chat-skillmenu" role="listbox" aria-label={tr("可用 Skill")}>
   {matches.length?matches.map((skill,i)=><button type="button" role="option" aria-selected={i===active} key={skill.id} className={i===active?'active':''} onMouseDown={e=>e.preventDefault()} onClick={()=>pick(skill)}>
    <Blocks size={14}/><span><strong>{skill.name}</strong>{skillHint(skill)&&<small>{skillHint(skill)}</small>}</span>
   </button>):<p>{skills.length?tr("没有匹配的 Skill"):tr("当前 Agent 未关联 Skill")}</p>}
  </div>}
  <Composer.AttachmentDropzone asChild>
  <Composer.Root className="composer" onKeyDownCapture={onKeyDown}>
   <div className="file-chips"><Composer.Attachments>{({attachment})=><FileChip item={attachment} draft/>}</Composer.Attachments></div>
   <Composer.Input addAttachmentOnPaste placeholder={tr("输入消息，或按 / 选择 Skill")} rows={2} autoFocus/>
   {children}
  </Composer.Root>
  </Composer.AttachmentDropzone>
 </div>
}
function historyMessages(turns){
 const messages=[]
 turns.forEach((item,i)=>{
  messages.push({
   id:'hist-u-'+i,role:'user',createdAt:new Date(item.started),
   content:item.question?[{type:'text',text:item.question}]:[],
   attachments:(item.attachments||[]).map(file=>({
    id:file.fileId,fileId:file.fileId,name:file.name,contentType:file.mimeType,size:file.size,
    type:/^image\//.test(file.mimeType)?'image':'document',status:{type:'complete'},content:[]
   }))
  })
  const text=item.answer||(item.status==='cancelled'?tr("已停止生成。"):item.status==='interrupted'?tr("已中断"):item.error||'')
  messages.push({
   id:'hist-a-'+i,role:'assistant',createdAt:new Date(item.ended||item.started),
   content:replyParts(text,item.activity),
   status:{type:'complete',reason:'stop'},
   metadata:{custom:{usage:item.usage,activity:item.activity}}
  })
 })
 return messages
}

function LiveChat({agent,info,defaultDir,threadId,sessionId,setSessionId,onTurn,initialMessages,skills}){
 const [uploadedFiles,setUploadedFiles]=useState({})
 const [sessionUsage,setSessionUsage]=useState()
 const [probe,setProbe]=useState('')
 const [checking,setChecking]=useState(false)
 async function checkProfile(){
  const data={threadId:crypto.randomUUID(),forwardedProps:{agentId:agent.agentId}}
  setChecking(true);setProbe('')
  try{
   const result=await api('/ag-ui/options',data,AbortSignal.timeout(60000))
   setProbe(result.warning||(agent.providerId?tr("引擎已确认模型，尚未验证生成权限。"):tr("已按保存的工作目录、MCP 和模型设置建立会话，未发送消息。")))
  }catch(e){setProbe(e.name==='TimeoutError'?tr("检查超时，请检查网络和 MCP 服务。"):explain(e.message,info,agent.cwd||defaultDir))}
  finally{setChecking(false);api('/ag-ui/cancel',data).catch(()=>{})}
 }
 const runRef=useRef()
 const rememberRequest=useRef()
 const [autoThisTurn,setAutoThisTurn]=useState(false)
 async function restoreAsk(){
  try{await api('/api/studio/sessions/'+sessionId,{action:'ask',runId:runRef.current})}
  catch(e){setError(e.message)}
 }
 const [permissionMode,setPermissionMode]=useState('ask')
 const [requests,setRequests]=useState([])
 const [status,setStatus]=useState('')
 const [error,setError]=useState('')
 const base=useMemo(()=>({threadId,forwardedProps:{agentId:agent.agentId}}),[agent.agentId,threadId])
 const mounted=useRef(true)
 useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false}},[])
 const sessionRef=useRef(sessionId)
 sessionRef.current=sessionId
 const runtime=useLocalRuntime({
  async *run({messages,abortSignal}){
   const requestText=messages.at(-1).content.filter(p=>p.type==='text').map(p=>p.text).join('\n')
   setProbe('');setError('');setStatus(tr("正在连接 ")+(labels[agent.engine]||agent.engine))
   try{
    const items=messages.at(-1).attachments
    const useImageModel=!agent.providerId&&agent.engine==='dsh'&&['deepseek-v4-pro','deepseek-v4-flash'].includes(agent.model)&&items?.some(i=>i.type==='image'||/\.(png|jpe?g|webp)$/i.test(i.name))
    if(useImageModel&&!agent.imageModel&&!confirm(tr("当前模型仅支持文本。本轮改用 DeepSeek Flash（deepseek-flash）处理图片和文字？后续纯文字仍使用原模型。")))throw Error(tr("已取消本轮发送，图片未上传。"))
    if(useImageModel)setProbe(tr("本轮图片使用 deepseek-flash，纯文字继续使用 ")+agent.model+tr('。'))
    if(items?.length)setStatus(tr("正在上传附件"))
    const content=await uploadParts(items,requestText,abortSignal,(id,file)=>setUploadedFiles(prev=>({...prev,[id]:file})))
    setStatus(tr("正在连接 ")+(labels[agent.engine]||agent.engine))
    const request={...base,background:true,historyId:sessionRef.current||undefined,useImageModel,permissionMode,includeToolDetails:true,runId:crypto.randomUUID()}
    runRef.current=request.runId
    const send=content=>api('/ag-ui',{...request,messages:[{id:crypto.randomUUID(),role:'user',content}]},abortSignal)
    let response
    try{response=await send(content)}
    catch(e){
     if(!e.resumeFiles?.length||!mounted.current||abortSignal.aborted)throw e
     const files=e.resumeFiles
     if(!confirm(tr("原会话已释放。要将以下历史附件重新发送给当前模型 {model} 并继续吗？",{model:agent.model||tr("默认模型")})+'\n\n'+files.map(f=>f.name).join('\n')))
      throw Error(tr("已取消续聊，未重新发送附件。"))
     response=await send([{type:'text',text:requestText},...files.map(({fileId})=>({type:'file',fileId}))])
     setProbe(tr("已重新发送历史附件。"))
    }
    const nextId=response.headers.get('X-Session-Id')||''
    if(nextId!==sessionRef.current)setSessionUsage(undefined)
    if(!mounted.current)return
    setSessionId(nextId)
    onTurn?.(nextId)
    let buffer='',text='',done=false,activity=[],usage
    for await(const part of response.body.pipeThrough(new TextDecoderStream())){
     const lines=(buffer+part).split('\n')
     buffer=lines.pop()
     let changed=false
     for(const line of lines){
      if(!line.startsWith('data:')) continue
      const e=JSON.parse(line.slice(5))
      if(e.type==='RUN_ERROR'){
       if(changed)yield {content:replyParts(text,activity),metadata:{custom:{activity,usage}}}
       setSessionUsage(e.sessionUsage)
       throw Error(e.message)
      }
      if(e.type==='RUN_STARTED')setStatus(tr("等待回复"))
      if(e.type==='CUSTOM'&&e.name==='acp.model_retry'){
       setStatus(tr("模型连接失败，正在重试（{attempt}/2）",{attempt:e.value.attempt}))
       continue
      }
      if(e.type==='CUSTOM'&&e.name==='acp.permission_mode'){
       // Approval from a background viewer applies only to the running turn.
       setAutoThisTurn(e.value==='allow')
       if(e.value==='ask')setPermissionMode('ask')
      }
      if(e.type==='CUSTOM'&&e.value?.permission?.requestId){
       const {permission,title,kind}=e.value
       if(permission.state==='allowed'&&rememberRequest.current===permission.requestId)setPermissionMode('allow')
       setRequests(prev=>e.name==='acp.permission_request'
        ?[...prev,{...permission,title,kind,step:e.value.step}]
        :prev.filter(r=>r.requestId!==permission.requestId))
      }
      if(e.type==='RUN_FINISHED'){
       done=true
       usage=e.result?.usage
       setSessionUsage(e.result?.sessionUsage)
      }else if(e.type==='CUSTOM'&&e.name==='acp.context_usage'){
       usage={context:e.value}
      }else if(e.type==='CUSTOM'&&e.value?.step){
       const step=e.value.step
       activity=activity.slice()
       activity[step.index]={...step,textOffset:activity[step.index]?.textOffset??step.textOffset??text.length}
       setStatus(tr("等待回复"))
      }else if(e.type==='TEXT_MESSAGE_CONTENT'){
       setStatus(tr("正在回复"))
       text+=e.delta
      }else continue
      changed=true
     }
     // One network read may contain many text deltas.
     if(changed)yield {content:replyParts(text,activity),metadata:{custom:{activity,usage}}}
    }
    if(!done)throw Error(tr("连接提前结束"))
    if(!text&&!activity.length)throw Error(tr("本轮没有文本输出"))
   }catch(e){
    if(!abortSignal.aborted)setError(explain(e.message,info,agent.cwd||defaultDir))
   }finally{
    if(abortSignal.aborted){
     setError(tr("已停止生成。"))
    }
    rememberRequest.current=undefined
    setAutoThisTurn(false)
    setRequests([])
    setStatus('')
    if(mounted.current)onTurn?.()
   }
  }
 },{adapters:{attachments},initialMessages})
 return <UploadedFiles.Provider value={uploadedFiles}><Profile.Provider value={agent}><AssistantRuntimeProvider runtime={runtime}>
 <Thread.Root className="thread">
 {sessionUsage&&<Usage summary usage={sessionUsage}/>}
 <MessageViewport>
  <AuiIf condition={s=>s.thread.isEmpty}><div className="welcome"><Avatar id={agent.icon}/><h3>{tr("和 {name} 对话",{name:agent.name})}</h3><p>{agent.description||tr("发送消息，测试当前配置。")}</p></div></AuiIf>
  <Progress.Provider value={requests.length?'':status}>
   <Thread.Messages components={{UserMessage:User,AssistantMessage:Reply}}/>
  </Progress.Provider>
 </MessageViewport>
 {requests.length>0&&<Permission onRemember={id=>{rememberRequest.current=id}} key={requests[0].requestId} request={requests[0]} count={requests.length}/>}
 {error&&<div role="alert">{error}</div>}
 <SkillComposer skills={skills}>
  <div className="row"><div className={'chat-mode '+permissionMode}>
   <Composer.AddAttachment type="button" multiple className="attach-file" aria-label={tr("添加附件")} title={tr("可选择任意文件 · 最多 6 个，合计 8 MiB")}><Paperclip size={18}/></Composer.AddAttachment>
   {status&&(autoThisTurn||permissionMode==='allow')?
    <button type="button" className="restore-ask" disabled={!sessionId} onClick={restoreAsk}>{tr("自动授权中 · 恢复询问")}</button>:
   <Choice label={tr("工具权限")} disabled={!!status||requests.length>0} value={permissionMode}
    options={[['ask',tr("工具 · 每次询问")],['allow',tr("工具 · 全部授权")],['deny',tr("工具 · 全部拒绝")]]}
    onChange={mode=>{
     if(mode!=='allow'||confirm(tr("本次对话将自动批准引擎发起的单次工具请求，可能执行命令或修改文件。确定开启？")))setPermissionMode(mode)
    }}/> }
   <small>{permissionMode==='allow'?tr("无需逐次确认"):tr("Shift + Enter 换行")}</small>
  </div>
   <AuiIf condition={s=>!s.thread.isRunning}><Composer.Send className="primary square" aria-label={tr("发送")}><ArrowUp/></Composer.Send></AuiIf>
   <AuiIf condition={s=>s.thread.isRunning}><Composer.Cancel onClick={()=>api('/ag-ui/cancel',base).catch(e=>setError(e.message))} className="primary square" aria-label={tr("停止")}><Square size={14} fill="currentColor"/></Composer.Cancel></AuiIf>
  </div>
 </SkillComposer>
 <div className="row"><small className="hint">{probe||tr("关闭窗口后任务会继续执行，可能消耗额度。")}</small>
 <button type="button" className="link" disabled={checking||!!status} onClick={checkProfile}>{checking?tr("检查中…"):tr("检查配置")}</button></div>
 </Thread.Root></AssistantRuntimeProvider></Profile.Provider></UploadedFiles.Provider>
}

function BackgroundChat({id,items,onFinish}){
 const [snapshot,set]=useState(null),[error,fail]=useState('')
 const viewport=useRef(null),follow=useRef(true)
 const endpoint='/api/studio/sessions/'+id
 const finish=useRef(onFinish)
 finish.current=onFinish
 useEffect(()=>{
  let timer
  const ctrl=new AbortController()
  async function poll(){
   try{
    const next=await api(endpoint,undefined,ctrl.signal)
    if(ctrl.signal.aborted)return
    if(!next.running||next.runId!==items.at(-1)?.runId){finish.current();return}
    set(next);fail('')
   }catch(e){if(!ctrl.signal.aborted)fail(e.message)}
   if(!ctrl.signal.aborted)timer=setTimeout(poll,900)
  }
  poll()
  return ()=>{clearTimeout(timer);ctrl.abort()}
 },[endpoint,items])
 React.useLayoutEffect(()=>{
  const el=viewport.current
  if(follow.current)el.scrollTop=el.scrollHeight
 },[snapshot])
 const requests=snapshot?.requests||[]
 async function stop(){
  try{await api(endpoint,{action:'stop',runId:snapshot.runId})}catch(e){fail(e.message)}
 }
 return <div className="thread">
  <div className="viewport" ref={viewport} onScroll={e=>{const el=e.currentTarget;follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<32}}>
   <div className="message-body">{items.map((item,i)=><Turn key={i} item={snapshot&&item.runId===snapshot.runId?{...item,...snapshot}:item}/>)}</div>
  </div>
  {requests.length>0&&<Permission background key={requests[0].requestId} request={requests[0]} count={requests.length}/>}
  {error&&<div role="alert">{error}</div>}
  <div className="row"><SessionState item={{status:'running',waiting:!!requests.length}}/>
   {snapshot?.automatic&&<button type="button" className="restore-ask" onClick={()=>api(endpoint,{action:'ask',runId:snapshot.runId}).catch(e=>fail(e.message))}>{tr("自动授权中 · 恢复询问")}</button>}
   {snapshot?.stoppable&&<button type="button" onClick={stop}><Square size={13}/>{tr("停止")}</button>}
  </div>
 </div>
}

export function Chat({agent,info,close,defaultDir,skills=[],initialId,initialArchived=false}){
 const [threadId,setThreadId]=useState(()=>crypto.randomUUID())
 const [sessionId,setSessionId]=useState('')
 const [chatKey,setChatKey]=useState(()=>crypto.randomUUID())
 const [seed,setSeed]=useState()
 const [fullscreen,setFullscreen]=useState(true)
 const [sessions,setSessions]=useState([])
 const [archived,setArchived]=useState(initialArchived)
 const [page,setPage]=useState(0)
 const [more,setMore]=useState(false)
 const [loading,setLoading]=useState(true)
 const chooseLatest=useRef(!initialId)
 const [watch,setWatch]=useState(null)
 const selection=useRef(0)
 const [error,setError]=useState('')
 const [revision,refresh]=useState(0)
 useEffect(()=>{
  if(initialId)openSession(initialId,true)
  return ()=>{selection.current++}
 },[initialId])
 useEffect(()=>{
  const timer=setInterval(()=>refresh(n=>n+1),3000)
  return ()=>clearInterval(timer)
 },[])
 const groups=[]
 for(const item of sessions){
  const label=item.status==='running'?tr("运行中"):historyGroup(item.updated)
  if(groups.at(-1)?.label!==label)groups.push({label,items:[]})
  groups.at(-1).items.push(item)
 }
 useEffect(()=>{
  const ctrl=new AbortController()
  api('/api/studio/agents/'+agent.agentId+'/history?archived='+Number(archived)+'&offset='+(page*30),undefined,ctrl.signal)
   .then(data=>{
    if(ctrl.signal.aborted)return
    if(page&&!data.items?.length){setPage(page-1);return}
    setSessions(data.items||[])
    setMore(!!data.more)
    if(chooseLatest.current){
     chooseLatest.current=false
     const latest=data.latestId||data.items?.reduce((a,b)=>!a||b.updated>a.updated?b:a,null)?.id
     if(latest)openSession(latest,true)
     else setLoading(false)
    }
   })
   .catch(e=>{
    if(ctrl.signal.aborted)return
    if(chooseLatest.current){chooseLatest.current=false;setLoading(false)}
    setError(e.message)
   })
  return ()=>ctrl.abort()
 },[agent.agentId,page,revision,archived])
 useEffect(()=>{
  const onKey=e=>{if(e.key==='Escape'&&!e.defaultPrevented)close()}
  window.addEventListener('keydown',onKey)
  return ()=>window.removeEventListener('keydown',onKey)
 },[close])
 function switchList(next){
  setArchived(next);setSessions([]);setPage(0);setMore(false)
 }
 function startNew(){
  if(archived||page)switchList(false)
  chooseLatest.current=false
  selection.current++
  setLoading(false)
  setWatch(null)
  setThreadId(crypto.randomUUID())
  setSessionId('')
  setSeed()
  setChatKey(crypto.randomUUID())
  setError('')
  refresh(n=>n+1)
 }
 async function openSession(id,force=false){
  if(!force&&(id===sessionId||loading))return
  const request=++selection.current
  setLoading(true);setError('')
  try{
   const data=await loadHistory(agent.agentId,id)
   if(request!==selection.current)return
   const nextThread=data.session?.threadId
   if(!nextThread)throw Error(tr("会话不存在"))
   setWatch(data.running?data.items:null)
   setThreadId(nextThread)
   setSessionId(id)
   setSeed(data.running?undefined:historyMessages(data.items))
   setChatKey(crypto.randomUUID())
   refresh(n=>n+1)
  }catch(e){if(request===selection.current)setError(e.message)}
  finally{if(request===selection.current)setLoading(false)}
 }
 return <div className={'chat-studio'+(fullscreen?' fullscreen':'')} role="dialog" aria-modal="true" aria-label={tr("调试")} onClick={e=>{if(!fullscreen&&e.target===e.currentTarget)close()}}>
  <div className="chat-studio-shell">
   <div className="chat-history">
    <div className="chat-history-head">
     <button type="button" className="chat-history-new" onClick={startNew}><Plus size={16}/>{tr("新会话")}</button>
     <button type="button" className="square chat-archives" disabled={loading} aria-pressed={archived} title={archived?tr("历史会话"):tr("已归档")} onClick={()=>switchList(!archived)}><Archive size={16}/>{tr("已归档")}</button>
    </div>
    <div className="chat-history-list">
     {archived&&<div className="chat-history-label">{tr("已归档")}</div>}
     {!archived&&!loading&&!sessionId&&<button type="button" className="chat-history-item selected">
      <span>{tr("尚未发送消息")}</span>
     </button>}
     {groups.map(group=><section key={group.label} className="chat-history-group">
      <div className="chat-history-label">{group.label}</div>
      {group.items.map(item=><SessionMenu key={item.id} item={item} agent={agent} disabled={loading} fail={setError}
       onArchivedChange={()=>{
        setSessions(prev=>prev.filter(row=>row.id!==item.id))
        refresh(n=>n+1)
       }}>
       <button type="button" className={'chat-history-item'+(sessionId===item.id?' selected':'')} onClick={()=>openSession(item.id)} title={item.title.trim()||tr("未命名会话")}>
        <span>{item.title.trim()||tr("未命名会话")}</span>
        {item.status==='running'?<SessionState item={item}/>:<small>{historyWhen(item.updated)}</small>}
       </button>
      </SessionMenu>)}
     </section>)}
     {!loading&&!sessions.length&&<p className="chat-history-empty">{archived?tr("暂无归档会话"):tr("暂无历史会话")}</p>}
    </div>
    {(page>0||more)&&<div className="chat-history-pager">
     <button type="button" disabled={!page} onClick={()=>setPage(p=>p-1)}>{tr("上一页")}</button>
     <button type="button" disabled={!more} onClick={()=>setPage(p=>p+1)}>{tr("下一页")}</button>
    </div>}
   </div>
   <section className="chat-stage">
    <div className="chat-stage-head">
     <div className="chat-stage-title"><Avatar id={agent.icon}/><span><span>{agent.name}</span><small><EngineName name={agent.engine}/><span>· {agent.model||tr("默认模型")}</span></small></span></div>
     <div className="chat-session">
      {sessionId&&<><small>{tr("会话 ID")}</small><code title={sessionId}>{sessionId}</code><Clip text={sessionId} title={tr("复制会话 ID")}/></>}
     </div>
     <div className="chat-stage-actions">
      <button type="button" className="square" aria-label={fullscreen?tr("退出全屏"):tr("全屏")} title={fullscreen?tr("退出全屏"):tr("全屏")} onClick={()=>setFullscreen(!fullscreen)}>{fullscreen?<Minimize2/>:<Maximize2/>}</button>
      <button type="button" className="square" aria-label={tr("关闭")} onClick={close}><X/></button>
     </div>
    </div>
    {error&&<div role="alert">{error}</div>}
    {loading&&<div className="chat-archive-body"><p>{tr("正在读取历史…")}</p></div>}
    <div className="chat-live" hidden={loading}>
     {!loading&&(watch?<BackgroundChat key={sessionId} items={watch} id={sessionId} onFinish={()=>openSession(sessionId,true)}/>:<LiveChat key={chatKey} agent={agent} info={info} defaultDir={defaultDir} threadId={threadId} sessionId={sessionId} setSessionId={setSessionId} initialMessages={seed} skills={skills} onTurn={id=>{if(id&&archived)switchList(false);refresh(n=>n+1)}}/>)}
    </div>
   </section>
  </div>
 </div>
}
