import {tr,locale} from '../../i18n/index.js'
import {Files} from '../../shared/attachments.jsx'
import {Usage,tokenLabel} from '../../shared/usage.jsx'
import {replyParts} from '../chat/reply-parts.js'
import {Activity} from '../chat/activity.jsx'
import React,{useEffect,useState} from 'react'
import {ArrowLeft,ChevronRight,LoaderCircle,MessageSquare,RefreshCw,Trash2} from 'lucide-react'
import {Clip,EngineName,api} from '../../shared/common.jsx'
import {SavedReply} from '../../shared/markdown.jsx'
import {SessionSearch} from './session-search.jsx'
import './history.css'

const when=time=>new Date(time).toLocaleString(locale,{hour12:false,month:'short',day:'numeric',year:'numeric',hour:'2-digit',minute:'2-digit'})
const states={completed:tr("已完成"),running:tr("生成中"),cancelled:tr("已停止"),failed:tr("失败"),interrupted:tr("已中断")}

export function Turn({item}){
 return <div className="past-turn">
  <div className="user"><small>{when(item.started)}</small><Files items={item.attachments}/><div className="bubble">{item.question}</div></div>
  <div className="reply">
   <div className="by"><EngineName name={item.engine}/><small>{item.model||tr("默认模型")}</small></div>
   <div className="bubble">{replyParts(item.answer||'',item.activity).map((part,i)=>part.type==='text'
    ?<SavedReply key={i} text={part.text} structured/>:<Activity key={i} items={part.data} running={item.status==='running'}/>)}</div>
   {item.status!=='running'&&<Usage usage={item.usage}/>}
   {item.status!=='completed'?<small className={'turn-status '+item.status}>{states[item.status]}{item.status==='failed'&&item.error?' · '+tr(item.error==='Model API HTTP 402'?'模型服务 HTTP 402 · 请检查服务商账户余额、用量上限和模型订阅':item.error):''}</small>:!item.answer&&<small>{tr("本轮没有文本输出")}</small>}
  </div>
 </div>
}

export function HistoryPanel({chatting,base,link,selected}){
 const [page,setPage]=useState(0),[detailPage,detail]=useState(0)
 const [query,search]=useState(''),[filter,setFilter]=useState('')
 useEffect(()=>{
  const timer=setTimeout(()=>{setFilter(query.trim());setPage(0)},200)
  return ()=>clearTimeout(timer)
 },[query])
 useEffect(()=>{ask(false);detail(0)},[selected])
 const [revision,refresh]=useState(0),[data,set]=useState(null),[error,fail]=useState('')
 const [confirm,ask]=useState(false),[removing,wait]=useState(false)
 const path=selected?base+'/'+encodeURIComponent(selected):base
 const offset=selected?detailPage*20:page*30
 const url=path+'?offset='+offset+(!selected&&filter?'&q='+encodeURIComponent(filter):'')
 const current=data?.url===url?data:null
 const items=current?.items||[]
 const active=current?.running||items.some(item=>item.status==='running')

 useEffect(()=>{
  if(chatting)return
  const ctrl=new AbortController()
  fail('')
  api(url,undefined,ctrl.signal).then(result=>{
   if(ctrl.signal.aborted)return
   if(!selected&&page&&!result.items.length){setPage(page-1);return}
   set({...result,url})
  }).catch(e=>{if(!ctrl.signal.aborted)fail(e.message)})
  return ()=>ctrl.abort()
 },[url,revision,chatting])
 useEffect(()=>{
  if(!active||error||chatting)return
  const timer=setTimeout(()=>refresh(r=>r+1),2500)
  return ()=>clearTimeout(timer)
 },[active,data,error,chatting])
 async function remove(){
  wait(true);fail('')
  try{
   await api(path,null,null,'DELETE')
   set(null);location.replace(link)
  }catch(e){fail(e.message);ask(false)}
  finally{wait(false)}
 }
 const changePage=selected?detail:setPage
 return <section className="history panel">
  <div className="row history-bar">
   {selected?<a href={link}><ArrowLeft/>{tr("全部会话")}</a>:<SessionSearch value={query} placeholder={tr("搜索会话 ID 或 threadId")} onChange={search}/>}
   <button className="square" title={tr("刷新历史")} disabled={removing} onClick={()=>refresh(r=>r+1)}><RefreshCw/></button>
  </div>
  {selected&&current?.session&&<div className="history-ids">
   <div><small>{tr("会话 ID")}</small><code>{selected}</code><Clip text={selected} title={tr("复制会话 ID")}/></div>
   <div><small>threadId</small><code>{current.session.threadId}</code><Clip text={current.session.threadId} title={tr("复制 threadId")}/></div>
  </div>}
  {selected&&current?.session&&<Usage summary usage={current.session.usage}/>}
  {error&&<div role="alert">{error}</div>}
  <div className="history-body" key={url}>
   {!current&&!error?<div className="history-empty"><LoaderCircle className="spin"/>{tr("正在读取历史…")}</div>:
    selected?items.map((item,i)=><Turn key={i} item={item}/>):items.length?items.map(item=>
     <a key={item.id} className="history-entry" href={link+'/'+item.id}>
      <MessageSquare/><span><code>{tr("会话 ID ·")} {item.id}</code><strong>{item.title.trim()||tr("未命名会话")}</strong>
      <small title={item.threadId}>threadId · {item.threadId}</small><small>{when(item.updated)} · {item.turns} {tr("轮 ·")} {item.model||item.engine}</small><small className="token-count">{tokenLabel(item.usage)}</small></span>
      <small className={'turn-status '+item.status}>{states[item.status]}</small><ChevronRight/>
     </a>):!error&&<div className="history-empty"><MessageSquare/><h3>{filter?tr("未找到匹配的会话"):tr("暂无历史会话")}</h3>{filter?<button onClick={()=>search('')}>{tr("清除搜索")}</button>:<p>{tr("发送第一条消息后，对话会保存在这里。")}</p>}</div>}
  </div>
  <div className="actions">
   {confirm?<><strong>{tr("删除会话")} {selected?.slice(0,8)}{tr("… 的全部消息？无法恢复。")}</strong><button disabled={removing} onClick={()=>ask(false)}>{tr("取消")}</button>
    <button className="danger" disabled={removing} onClick={remove}><Trash2/>{tr("确认删除")}</button></>:<>
    {selected&&<button className="danger" disabled={!current||active} onClick={()=>ask(true)}><Trash2/>{tr("删除会话")}</button>}
    {(offset>0||current?.more)?<>
     <button disabled={!offset} onClick={()=>changePage(p=>p-1)}>{tr("上一页")}</button>
     <button disabled={!current?.more} onClick={()=>changePage(p=>p+1)}>{tr("下一页")}</button></>:<small>{selected?(current?.session?.turns||0)+tr(" 轮对话"):tr("仅保存在本机")}</small>}
   </>}
  </div>
 </section>
}
