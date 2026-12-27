import {protocolNames,protocolShort} from '../features/providers/providers.jsx'
import {LanguagePicker} from '../i18n/LanguagePicker.jsx'
import {ThemePicker} from './ThemePicker.jsx'
import {applyTheme} from './skin.js'
import {tr,locale} from '../i18n/index.js'
import {revealActiveLink} from '../shared/navigation.js'
import './studio.css'
import {Gate,Account,Keys} from '../features/access/access.jsx'
import React,{useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Sessions} from '../features/history/sessions.jsx'
import {ApiDocs} from "../features/docs/api-docs.jsx"
import {MessagesSquare,BookOpen,ArrowUpRight,Network,Cpu,Upload,Bot,Blocks,Plug,SquareTerminal,RefreshCw,Search,Plus,LayoutGrid,List,Check,KeyRound,ChevronRight,Monitor,TriangleAlert,PanelLeft} from 'lucide-react'
import {Clip,api,Choice,Modal,labels,newLabel} from '../shared/common.jsx'
import {Editor} from '../features/agents/editor.jsx'
import {Chat} from '../features/chat/chat.jsx'
import {Details} from '../features/agents/details.jsx'
import {AgentCard} from '../features/agents/agents.jsx'

import {Engines,unavailable} from '../features/engines/engines.jsx'
import './workspace.css'
import './theme.css'
applyTheme()
document.documentElement.lang=locale
document.title='Agent Console · '+tr('本地管理台')
const pages={
 agents:[Bot,tr("Agent 管理"),tr("我的 Agent"),'Agent',tr("管理本地智能体，配置模型、提示词与工具。")],
 sessions:[MessagesSquare,tr("全部会话"),tr("全部会话"),'',tr("查看所有 Agent 和引擎的会话，运行中的任务优先显示。")],
 engines:[Cpu,tr("引擎管理"),tr("本地引擎"),'',tr("检查本地安装状态，验证 ACP 连接。")],
 providers:[Network,tr("模型服务商"),tr("模型服务商"),tr("服务商"),tr("集中管理模型地址和密钥，在不同 Agent 之间复用。")],
 skills:[Blocks,tr("Skill 库"),tr("Skill 库"),'Skill',tr("导入 Skill 包或编写 Markdown，供多个 Agent 复用。")],
 mcp:[Plug,tr("MCP 服务"),tr("MCP 服务"),tr("MCP 服务端"),tr("为 Agent 连接可信的本地命令和 HTTP 工具。")],
 api:[SquareTerminal,tr("API 接入"),tr("API 接入"),'',tr("管理访问密钥，选择 Agent 并复制调用示例。")],
 docs:[BookOpen,tr("接口文档"),tr("接口文档")]
}
function Examples({agents}){
 const enabled=agents.filter(a=>a.enabled)
 const [id,select]=useState('')
 const agent=enabled.find(a=>a.agentId===id)||enabled[0]
 if(!agent)return <div className="empty">{tr("请先启用一个 Agent。")}</div>
 const body=JSON.stringify({threadId:'demo',runId:crypto.randomUUID(),messages:[{id:'m1',role:'user',content:tr("你好，请介绍一下自己")}],forwardedProps:{agentId:agent.agentId}},null,2)
 const code=['curl -iN '+location.origin+'/ag-ui',"-H 'Content-Type: application/json'",'-H "Authorization: Bearer $BRIDGE_TOKEN"',"-d '"+body+"'"].join(' \\\n  ')
 return <div className="examples"><div className="row"><h3>{tr("调用示例")}</h3><Choice label={tr("示例 Agent")} options={enabled.map(a=>[a.agentId,a.name])} value={agent.agentId} onChange={select}/></div>
 <div className="codebox"><div className="row"><span>cURL · POST /ag-ui</span><Clip text={code}>{tr("复制代码")}</Clip></div><pre>{code}</pre></div>
 <p>{tr("使用")} <code>GET /api/agents</code> {tr("获取启用的 Agent ID。每轮更换 runId，沿用 threadId 续聊。响应头 X-Session-Id 对应历史会话 ID。向")} <code>POST /ag-ui/cancel</code> {tr("发送 threadId 和 forwardedProps 释放会话。在终端将 BRIDGE_TOKEN 设为有权调用该 Agent 的密钥。")}</p></div>
}
function route(){
 const [section,id,tab,sessionId]=location.hash.slice(2).split('/')
 if(!Object.hasOwn(pages,section))return {page:'agents'}
 return {page:section,id,tab,sessionId:/^[0-9a-f-]{36}$/.test(sessionId||'')?sessionId:undefined}
}
function Studio({info,setAccount}){
 const [view,setView]=useState(route)
 const {page,id,tab:section,sessionId}=view
 useEffect(()=>revealActiveLink('aside nav'),[page])
 const go=key=>{location.hash='/'+key}
 useEffect(()=>{
  const navigate=()=>{setView(route());open(prev=>prev?.creating?{record:prev.record}:null);window.scrollTo(0,0)}
  window.addEventListener('hashchange',navigate)
  return ()=>window.removeEventListener('hashchange',navigate)
 },[])
 const [db,set]=useState(null),[busy,wait]=useState(true),[failure,fail]=useState(''),[time,stamp]=useState('')
 const [modal,open]=useState(null),[q,search]=useState(''),[engine,filter]=useState(''),[state,scope]=useState(0),[list,layout]=useState(()=>{
  try{return localStorage.getItem('agent-studio.view')==='list'}catch{return false}
 }),[mini,collapse]=useState(false)
 useEffect(()=>{
  try{localStorage.setItem('agent-studio.view',list?'list':'grid')}catch{}
 },[list])
 const searchBox=useRef(null)
 useEffect(()=>{
  function focusSearch(e){
   if(e.key!=='/'||e.metaKey||e.ctrlKey||e.altKey||e.defaultPrevented||!searchBox.current||
      e.target.closest?.('input,textarea,select,[contenteditable],[role="dialog"],[role="listbox"]')||
      document.querySelector('[role="dialog"],[role="listbox"]'))return
   e.preventDefault()
   searchBox.current.select()
  }
  window.addEventListener('keydown',focusSearch)
  return ()=>window.removeEventListener('keydown',focusSearch)
 },[])
 const [notice,toast]=useState('')
 const inflight=useRef(false)
 async function load(){
  if(inflight.current)return
  inflight.current=true
  wait(true);fail('')
  try{
   const next=await api('/api/studio',undefined,AbortSignal.timeout(12000))
   if(!['agents','skills','mcp','engines','commands'].every(k=>Array.isArray(next?.[k])))throw Error(tr("配置数据不完整"))
   set(next);stamp(new Date().toLocaleTimeString(locale,{hour12:false}))
  }catch(e){
   fail(e.name==='TimeoutError'?tr("读取超时，请重试"):e instanceof TypeError?tr("无法连接本地服务"):e.message)
  }finally{wait(false);inflight.current=false}
 }
 useEffect(()=>{load()},[])
 useEffect(()=>{if(notice){const t=setTimeout(()=>toast(''),2300);return()=>clearTimeout(t)}},[notice])
 const [Icon,tab,title,kind,desc]=pages[page]
 const agent=page==='agents',all=db?.[page]||[]
 const record=page==='engines'?all.includes(id)?{engine:id,name:labels[id]||id}:null:all.find(a=>(a.agentId||a.id)===id)
 const rows=all.filter(a=>([a.name,a.baseUrl,a.url,a.commandId,protocolNames[a.protocol],a.bundle?.description,a.agentId||a.id,a.model,a.cwd,a.description,labels[a.engine]].join(' ').toLowerCase().includes(q.trim().toLowerCase()))&&(!engine||a.engine===engine)&&(!state||a.enabled===(state===1)))
 const missing=Object.entries(db?.engineStatus||{}).filter(([,info])=>unavailable(info)).map(([k])=>k)
 const required=missing.filter(k=>db.agents.some(a=>a.enabled&&a.engine===k))
 async function recheck(){
  const engineStatus=await api('/api/studio/engines',undefined,AbortSignal.timeout(10000))
  set(prev=>({...prev,engineStatus}))
  return engineStatus
 }
 useEffect(()=>{search('');filter('');scope(0)},[page])
 const clear=()=>{search('');filter('');scope(0)}
 const close=()=>open(null)
 async function saved(a){
  close();toast(a.deleted?tr("已删除"):tr("已保存"))
  if(a.deleted)go(page)
  await load()
  if(!id&&!a.deleted)go(page+'/'+(a.agentId||a.id))
 }
 return <div className={'shell '+(mini?'mini':'')}>
 <aside>
  <div className="brand"><img src="/brand.png" alt=""/><span>Agent Console</span></div>
  <div className="sectionLabel">{tr("工作空间")}</div>
  <nav aria-label={tr("工作空间菜单")}>{Object.entries(pages).map(([k,[Symbol,label]])=><button key={k} title={label} aria-label={label} aria-current={page===k?'page':undefined} className={page===k?'active':''} onClick={()=>{go(k);clear()}}><Symbol/><span>{label}</span>{Array.isArray(db?.[k])&&<small>{k==='engines'?db.engines.length-missing.length+'/'+db.engines.length:db[k].length}</small>}</button>)}
   <a className="integration" href="https://buildify.cn/" target="_blank" rel="noopener noreferrer" title={tr("系统集成 · Buildify（新窗口打开）")} aria-label={tr("系统集成（在新窗口打开 Buildify）")}><Network/><span>{tr("系统集成")}</span><ArrowUpRight size={16}/></a>
  </nav>
  <footer>
   <button className="access" title={tr("API 密钥")} aria-label={tr("API 密钥")} onClick={()=>go('api')}><KeyRound/><span>{tr("API 密钥")}</span></button>
   <div className="local" title={tr("本地服务")+" · "+location.host}><Monitor/><span>{tr("本地服务")} <i className={busy?'pending':failure?'failed':''}/><small>{location.host}</small></span></div>
  </footer>
 </aside>
 <section className="workspace">
 <header className="workspace-bar">
 <button title={tr("切换侧栏")} aria-label={tr("切换侧栏")} aria-expanded={!mini} className="square" onClick={()=>collapse(!mini)}><PanelLeft/></button>
 <div className="crumbs"><strong><Icon size={16}/>{tab}</strong></div>
 <small role="status" className={'sync-state '+(busy?'pending':failure?'failed':'')}><i/>{busy?db?tr("正在刷新…"):tr("正在加载…"):failure?tr("加载失败"):tr("更新于 ")+time}</small>
 <button className="square" aria-label={tr("刷新配置")} title={tr("刷新配置")} disabled={busy} onClick={load}><RefreshCw className={busy?'spin':''}/></button>
 <ThemePicker/><LanguagePicker/><Account info={info} set={setAccount} toast={toast}/></header>
 <main aria-busy={busy} className={page==='docs'?'docs-page':id?'record-page':'catalog-page '+(agent?'agent':page)+'-page'}>
 {!id&&page!=='docs'&&<div className="hero"><div className="hero-copy"><h1>{title}</h1><p>{desc}</p></div>
  {page==='sessions'?null:page==='engines'?<button className="primary" disabled={busy} onClick={load}><RefreshCw className={busy?'spin':''}/>{busy?tr("检测中…"):tr("重新检测")}</button>:kind?<button className="primary"  disabled={!db} onClick={()=>open({record:{}})}><Plus/>{newLabel(kind)}</button>:<button className="primary" disabled={!db} onClick={()=>open({key:true})}><KeyRound/>{tr("创建密钥")}</button>}</div>}
 {failure&&<div role="alert" className="row"><TriangleAlert/><span>{failure}{db?tr("，仍显示 ")+time+tr(" 的数据。"):''}</span><button onClick={load}>{tr("重新加载")}</button></div>}
 {!db?busy&&<div className="grid ghosts">{[1,2,3].map(i=><div key={i} className="skeleton"><b/><b/><b/></div>)}</div>:page==='sessions'?<Sessions agents={db.agents} open={open} chatting={!!modal?.chat}/>:page==='docs'?<ApiDocs agents={db.agents} topic={id}/>:id?(record?<Details chatting={!!modal?.chat} key={page+id} page={page} record={record} section={section} sessionId={sessionId} db={db} open={open} saved={saved} back={tab} recheck={recheck}
 create={engine=>{clear();open({record:{engine},creating:true});go('agents')}} examples={<Examples agents={[record]}/>}/>:<div className="empty">{tr("记录不存在或已删除")}<a href={'#/'+page}>{tr("返回")}{tab}</a></div>):page==='engines'?<Engines status={db.engineStatus} agents={db.agents} protocols={db.protocols}/>:!kind?<><Keys agents={db.agents} refresh={db} creating={!!modal?.key} close={close}/><Examples agents={db.agents}/></>:<>
 {agent&&required.length>0&&<div className="row missing" role="status"><TriangleAlert/><span>{required.map(k=>labels[k]).join('、')} {tr("未检测到可用命令")}</span><button onClick={()=>{go('engines');clear()}}>{tr("查看安装方式")}</button></div>}
 <div className="toolbar">
 {agent?<div className="tabs">{[tr("全部"),tr("已启用"),tr("已停用")].map((n,i)=><button key={i} className={state===i?'current':''} aria-pressed={state===i} onClick={()=>scope(i)}>{n}<span>{i?all.filter(x=>x.enabled===(i===1)).length:all.length}</span></button>)}</div>:<div className="row"><h3 className="resource-title">{tab}<span>{all.length}</span></h3>
 {page==='skills'&&<label className="file"><Upload/>{tr("上传 Skill 包")}<input aria-label={tr("上传 Skill 包")} type="file" accept=".zip,.skill,.md" onChange={e=>{
  const selected=e.target.files[0]
  if(selected)open({record:{},initialFile:selected})
  e.target.value=''
 }}/></label>}</div>}
 <div className="filters"><div className="search"><Search/><input ref={searchBox} aria-keyshortcuts="/" aria-label={agent?tr("搜索 Agent"):tr("搜索名称")} placeholder={agent?tr("搜索名称、模型或 ID"):page==='providers'?tr("搜索名称、地址或协议"):page==='skills'?tr("搜索名称或描述"):page==='mcp'?tr("搜索名称或地址"):tr("搜索名称")} type="search" value={q} onChange={e=>search(e.target.value)}/>{!q&&<kbd aria-hidden="true">/</kbd>}</div>
 {agent&&<Choice engines value={engine} label={tr("引擎筛选")} onChange={filter} options={[[ '', tr("全部引擎")],...db.engines.map(e=>[e,labels[e]||e])]}/>}
 <div className="view"><button title={tr("卡片视图")} aria-pressed={!list} onClick={()=>layout(false)}><LayoutGrid/></button><button title={tr("列表视图")} aria-pressed={list} onClick={()=>layout(true)}><List/></button></div></div></div>
 <div className={'grid '+(list?'list':'')}>{rows.map(a=>agent?<AgentCard onDebug={()=>open({chat:a})} key={a.agentId} agent={a} provider={db.providers?.find(p=>p.id===a.providerId)} defaultDir={db.defaultDirs?.[a.engine]} missing={missing.includes(a.engine)}/>:<article className="catalog-item resource-card" key={a.id}>
 <div className="cardTop"><span className={'avatar '+(page==='skills'?'star':'bot')}><Icon/></span>
 <div className="caption"><h3 title={a.name}>{a.name}</h3><small>{db.agents.filter(x=>page==='providers'?x.providerId===a.id:x[page].includes(a.id)).length+tr(" 个 Agent 引用")}</small></div>
 <span className="resource-type" title={page==='providers'?protocolNames[a.protocol]:undefined}>{page==='providers'?protocolShort[a.protocol]||a.protocol:page==='skills'?(a.bundle?tr("Skill 包"):'Markdown'):(a.commandId?'STDIO':'HTTP')}</span></div>
 <div className="summary"><p className="description">{a.bundle?.description||a.content||a.baseUrl||a.url||a.commandId}</p></div>
 <div className="resource-info">{page==='skills'?<><Blocks size={14}/>{a.bundle?a.bundle.files.length+tr(" 个文件"):(a.content?.length||0)+tr(" 字符")}</>:page==='providers'?<><KeyRound size={14}/>{(a.hasApiKey?tr("已配置"):tr("无需认证"))+' · '+Object.entries(db.protocols||{}).filter(([,list])=>list.includes(a.protocol)).length+tr(" 个引擎可用")}</>:<><KeyRound size={14}/>{a.hasCredential?(a.authType==='bearer'?'Bearer Token':a.headerName)+tr(" · 已配置"):a.commandId?tr("本地命令"):tr("无需认证")}</>}</div>
 <a className="open-item" href={'#/'+page+'/'+(a.agentId||a.id)} aria-label={tr("查看详情 · ")+a.name}>{tr("查看详情")}<ChevronRight/></a>
 </article>)}</div>
 {!rows.length&&<div className="empty"><Icon size={34}/><h3>{all.length?tr("没有匹配的结果"):tr("还没有 {kind}",{kind})}</h3><button onClick={all.length?clear:()=>open({record:{}})}>{all.length?tr("清除筛选"):newLabel(kind)}</button></div>}

 </>}
 </main></section>
 {modal?.record&&!modal.creating&&<Editor initialFile={modal.initialFile} recheck={recheck} record={modal.record} db={db} kind={page} title={kind} saved={saved} close={close}/>}
 {modal?.chat&&<Chat initialId={modal.sessionId} initialArchived={modal.archived} defaultDir={db.defaultDirs?.[modal.chat.engine]} info={db.engineStatus?.[modal.chat.engine]} agent={modal.chat} skills={db.skills.filter(skill=>modal.chat.skills?.includes(skill.id))} close={close}/>}
 {notice&&<div className="toast" role="status"><Check/>{notice}</div>}
 </div>
}
createRoot(document.getElementById('root')).render(<Gate>{(info,set)=><Studio info={info} setAccount={set}/>}</Gate>)
