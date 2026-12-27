import React,{useEffect,useState} from 'react'
import {Bot,ChevronRight,RefreshCw} from 'lucide-react'
import {api,labels} from '../../shared/common.jsx'
import {tr,locale} from '../../i18n/index.js'
import {SessionSearch} from './session-search.jsx'
import './sessions.css'

const states={running:tr("运行中"),waiting:tr("等待确认"),completed:tr("已完成"),failed:tr("失败"),cancelled:tr("已停止"),interrupted:tr("已中断")}
export function SessionState({item}){
 const state=item.waiting?'waiting':item.status
 return <small className={'session-state '+state}><i/>{states[state]}</small>
}

export function Sessions({agents,open,chatting}){
 const [running,filter]=useState(false),[page,move]=useState(0),[query,search]=useState('')
 const [data,set]=useState(null),[error,fail]=useState(''),[revision,refresh]=useState(0)
 useEffect(()=>{
  if(chatting)return
  const controller=new AbortController()
  let timer
  async function load(){
   try{
    const params=new URLSearchParams({offset:page*30,running:running?'1':'0',q:query.trim()})
    const result=await api('/api/studio/sessions?'+params,undefined,controller.signal)
    if(controller.signal.aborted)return
    if(page&&!result.items.length){move(page-1);return}
    set(result);fail('')
   }catch(e){if(!controller.signal.aborted)fail(e.message)}
   if(!controller.signal.aborted)timer=setTimeout(load,3000)
  }
  timer=setTimeout(load,query?180:0)
  return ()=>{clearTimeout(timer);controller.abort()}
 },[running,page,query,revision,chatting])
 return <>
  <div className="toolbar">
   <div className="tabs">{[tr("全部"),tr("运行中")].map((label,i)=><button key={i} className={running===!!i?'current':''} aria-pressed={running===!!i} onClick={()=>{filter(!!i);move(0)}}>{label}{!!i&&<span>{data?.running??0}</span>}</button>)}</div>
   <div className="filters"><SessionSearch value={query} placeholder={tr("搜索消息或会话 ID")} onChange={value=>{search(value);move(0)}}/>
   <button className="square" title={tr("刷新历史")} onClick={()=>refresh(n=>n+1)}><RefreshCw/></button></div>
  </div>
  {error&&<div role="alert">{error}</div>}
  <div className="session-list">{data?.items.map(item=>{
   const [kind,ref]=item.owner.split('/')
   const agent=kind==='agents'&&agents.find(a=>a.agentId===ref)
   const agentName=agent?.name||labels[ref]||ref
   const body=<>
    <span className="session-agent" title={agentName}><Bot size={15}/><span>{agentName}</span></span>
    <span className="session-name">
     <strong>{item.title.trim()||tr("未命名会话")}</strong>
     <small>{item.archived?tr("已归档")+' · ':''}{item.turns} {tr("轮")} · {item.id.slice(0,8)}</small>
    </span>
    <SessionState item={item}/>
    <time>{new Date(item.updated).toLocaleString(locale,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})}</time>
    <ChevronRight size={15}/>
   </>
   return <div className="session-row" key={item.id}>
    {agent?.enabled?<button onClick={()=>open({chat:agent,sessionId:item.id,archived:!!item.archived})}>{body}</button>:<a href={'#/'+item.owner+'/history/'+item.id}>{body}</a>}
   </div>
  })}</div>
  {!error&&!data?.items.length&&<div className="empty">{!data?tr("正在加载…"):query?tr("未找到匹配的会话"):running?tr("暂无运行中的会话"):tr("暂无历史会话")}</div>}
  {(page>0||data?.more)&&<div className="session-pages"><button disabled={!page} onClick={()=>move(page-1)}>{tr("上一页")}</button><button disabled={!data?.more} onClick={()=>move(page+1)}>{tr("下一页")}</button></div>}
 </>
}
