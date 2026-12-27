import {protocolNames} from '../providers/providers.jsx'
import {tr} from '../../i18n/index.js'
import React,{useState} from 'react'
import {ArrowLeft,Blocks,ChevronRight,History,LayoutDashboard,Pencil,Play,Plug,SquareTerminal,Trash2} from 'lucide-react'
import {api,Avatar,Clip,EngineName,Modal} from '../../shared/common.jsx'
import {EngineSettings,unavailable} from '../engines/engines.jsx'
import {HistoryPanel} from '../history/history.jsx'
import {SavedReply} from '../../shared/markdown.jsx'
import './details.css'

function Facts({rows}){
 return <dl className="facts">{rows.map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value||tr("默认")}</dd></div>)}</dl>
}
function Related({title,items,page}){
 return <section className="panel"><h3>{title}<small>{items.length}</small></h3>
 {items.length?items.map(item=><a className="related" href={'#/'+page+'/'+(item.agentId||item.id)} key={item.agentId||item.id}>
  {item.engine?<Avatar id={item.icon}/>:page==='skills'?<Blocks/>:<Plug/>}<span>{item.name}</span><ChevronRight/>
 </a>):<small>{tr("暂无关联")}</small>}</section>
}
function DeleteRecord({page,record,saved,close}){
 const [busy,wait]=useState(false),[error,fail]=useState('')
 async function remove(){
  wait(true)
  try{saved(await api('/api/studio/'+page+'/'+(record.agentId||record.id),null,null,'DELETE'))}
  catch(e){fail(e.message);wait(false)}
 }
 return <Modal title={tr("确认删除")} close={close}><div className="fields">
 <strong>{tr("删除「")}{record.name}{tr("」")}{page==='agents'?tr("及其全部历史会话"):''}{tr("？此操作无法撤销。")}</strong>
 {error&&<div role="alert">{error}</div>}</div><div className="actions">
 <button disabled={busy} onClick={close}>{tr("取消")}</button><button className="danger" disabled={busy} onClick={remove}>{tr("确认删除")}</button></div></Modal>
}
export function Details({chatting,page,record:a,section,sessionId,db,open,saved,back,recheck,create,examples}){
 const [confirm,ask]=useState(false)
 const agent=page==='agents',engine=page==='engines',skill=page==='skills'
 const id=a.agentId||a.id||a.engine
 const link='#/'+page+'/'+id
 const info=db.engineStatus?.[a.engine]
 const tabs=[['',tr("概览"),LayoutDashboard]]
 if(agent||engine)tabs.push(['history',engine?tr("直调历史"):tr("历史会话"),History])
 if(agent)tabs.push(['api',tr("API 接入"),SquareTerminal])
 const current=tabs.some(([id])=>id===section)?section:''
 const provider=db.providers?.find(p=>p.id===a.providerId)
 const related=db.agents.filter(x=>page==='providers'?x.providerId===id:engine?x.engine===id:x[page]?.includes(id))
 return <div className="detail-page">
 <div className="row detail-back"><a href={'#/'+page}><ArrowLeft/>{tr("返回")} {back}</a>
 {!engine&&<button className="link delete-record" onClick={()=>ask(true)}><Trash2/>{tr("删除")}</button>}</div>
 <div className="detail-cover">
 {agent?<Avatar id={a.icon}/>:engine?null:<span className={'avatar '+(skill?'star':'bot')}>{skill?<Blocks/>:<Plug/>}</span>}
 <div className="detail-title"><div className="title-line"><h1>{engine?<EngineName name={id}/>:a.name}</h1>
 {agent&&<span className={'badge '+(a.enabled?'':'off')}><i/>{a.enabled?tr("已启用"):tr("已停用")}</span>}</div>
 <div className="identity-line"><span>{agent?'Agent ID':engine?tr("引擎 ID"):skill?'Skill ID':page==='providers'?'Provider ID':'MCP ID'}</span><code>{id}</code><Clip text={id} title={tr("复制 ID")}/></div>
 </div>
 {!engine&&<div className="detail-actions"><button className="edit-record" onClick={()=>open({record:a})}><Pencil/>{tr("编辑")}</button>
 {agent&&(unavailable(info)?<a className="primary" href={'#/engines/'+a.engine}>{tr("安装指引")}</a>:<button className="primary test" disabled={!a.enabled} title={a.enabled?tr("调试"):tr("请先启用 Agent")} onClick={()=>open({chat:a})}><Play/>{tr("调试")}</button>)}</div>}
 </div>
 {agent&&!a.engine&&<p role="status">{tr("请编辑此 Agent，选择本地引擎并确认工具权限后再启用。")}</p>}
 {tabs.length>1&&<div className="detail-tabs">{tabs.map(([k,text,Icon])=><a key={k} href={link+(k?'/'+k:'')} aria-current={current===k?'page':undefined}><Icon/>{text}</a>)}</div>}
 {current==='history'?<HistoryPanel chatting={chatting} base={'/api/studio/'+page+'/'+id+'/history'} link={link+'/history'} selected={sessionId}/>:
 current==='api'?examples:
 <div className="detail-columns">
 <div className="detail-stack">
 {agent?<><section className="panel"><h3>{tr("运行配置")}</h3>
 {a.description&&<p>{a.description}</p>}
 <Facts rows={provider?[
   [tr("引擎"),<EngineName name={a.engine}/>],[tr("模型服务商"),<a href={'#/providers/'+provider.id}>{provider.name} ↗</a>],
   [tr("模型请求绕过代理"),a.modelDirect?tr("已开启"):tr("沿用代理设置")],
   [tr("接口协议"),protocolNames[provider.protocol]],[tr("模型"),a.model],[tr("最大并发数"),a.maxConcurrency??tr("不限")],
   [tr("工作目录"),a.cwd||db.defaultDirs?.[a.engine]]
 ]:[[ tr("引擎"),<a href={'#/engines/'+a.engine}><EngineName name={a.engine}/> ↗</a>],[tr("模型"),a.model||tr("沿用引擎默认")],[tr("图片模型"),a.imageModel],[tr("最大并发数"),a.maxConcurrency==null?tr("不限"):a.maxConcurrency+tr(" 个任务")],[tr("工作目录"),a.cwd||db.defaultDirs?.[a.engine]],[tr("推理强度"),a.reasoning_effort],[tr("协作模式"),a.collaboration_mode],...(a.engine==='dsh'?[['API Key',a.hasApiKey?tr("已配置"):tr("沿用默认凭证")]]:[])]}/>
 </section><section className="panel"><h3>{tr("提示词")}</h3><div className="prompt-text">{a.prompt||tr("暂未设置提示词")}</div></section></>:
 engine?<EngineSettings name={id} db={db} cwd={db.defaultDirs?.[id]} info={info} recheck={recheck} create={create}/>:
 page==='providers'?<section className="panel"><h3>{tr("模型服务商")}</h3>
 <Facts rows={[[tr("接口协议"),protocolNames[a.protocol]],['Base URL',a.baseUrl],['API Key',a.hasApiKey?tr("已配置"):tr("无需认证")]]}/></section>:
 skill?<section className="panel"><h3>{tr("Skill 正文")}</h3><SavedReply text={a.content}/></section>:
 <section className="panel"><h3>{tr("连接配置")}</h3><Facts rows={a.commandId?[[tr("接入方式"),tr("本地命令")],[tr("命令"),a.commandId]]:[[tr("接入方式"),'HTTP'],[tr("服务地址"),a.url],[tr("认证方式"),a.hasCredential?(a.authType==='bearer'?'Bearer Token':a.headerName)+tr(" · 已配置"):tr("无需认证")],[tr("DSH 直连"),a.dshDirect?tr("已开启"):tr("已关闭")]]}/><small>{tr("在编辑窗口中可更换凭证、测试连接。")}</small></section>}
 </div>
 <div className="detail-stack">
 {agent?<><Related title="Skills" page="skills" items={db.skills.filter(x=>a.skills.includes(x.id))}/>
 <Related title={tr("MCP 服务")} page="mcp" items={db.mcp.filter(x=>a.mcp.includes(x.id))}/></>:<>
 <Related title={tr("关联 Agent")} page="agents" items={related}/>
 {a.bundle&&<section className="panel skill-files"><h3>{tr("包内文件")}</h3><ul>{a.bundle.files.map(path=><li key={path}>{path}</li>)}</ul></section>}</>}
 </div>
 </div>}
 {confirm&&<DeleteRecord record={a} page={page} close={()=>ask(false)} saved={saved}/>}
 </div>
}
