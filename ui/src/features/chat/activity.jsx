import {tr} from '../../i18n/index.js'
import React,{useEffect,useState,useRef} from 'react'
import {Brain,ChevronDown,CheckCircle2,Circle,ClipboardList,FileText,FilePenLine,Globe,LoaderCircle,Search,Terminal,Wrench,XCircle} from 'lucide-react'
import './activity.css'

const kinds={delete:[FilePenLine,tr("删除文件")],move:[FilePenLine,tr("移动文件")],switch_mode:[Wrench,tr("切换模式")],read:[FileText,tr("读取文件")],edit:[FilePenLine,tr("编辑文件")],search:[Search,tr("搜索")],execute:[Terminal,tr("执行命令")],fetch:[Globe,tr("网络请求")],think:[Brain,tr("思考")]}
const permissions={waiting:tr("等待确认"),allowed:tr("已允许本次"),rejected:tr("已拒绝"),cancelled:tr("已取消确认"),expired:tr("确认超时"),unavailable:tr("无法单次授权，已拒绝")}
const states={pending:tr("等待中"),in_progress:tr("执行中"),completed:tr("已完成"),failed:tr("失败"),cancelled:tr("已停止"),denied:tr("权限被拒"),unknown:tr("未报告结果")}
const duration=ms=>ms<1000?Math.max(0,ms)+' ms':(ms/1000).toFixed(1)+tr(" 秒")

export function Parameters({step}){
 const rows=step?.parameters
 if(!rows?.length)return null
 return <details className="tool-parameters">
  <summary><ChevronDown size={13}/>{tr("详情")}<code>{rows[0][0]} = {rows[0][1]}</code></summary>
  <dl>{rows.map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value||tr("（空）")}</dd></div>)}</dl>
 </details>
}

function Step({item,running,now}){
 const [open,setOpen]=useState(null)
 const {type,kind,title,summary,start,end,entries}=item
 const thought=type==='thinking',plan=type==='plan'
 const [Icon,label]=thought?[Brain,tr("思考")]:plan?[ClipboardList,tr("执行计划")]:kinds[kind]||[Wrench,tr("调用工具")]
 const status=thought?(end?'completed':'in_progress'):item.status
 const busy=status==='pending'||status==='in_progress'
 const state=busy&&!running?'unknown':status
 const permission=item.permission==='waiting'&&!running?'cancelled':item.permission
 const stateLabel=state==='denied'||['waiting','cancelled'].includes(permission)
  ?permissions[permission]||states[state]
  :thought&&state==='in_progress'?tr("思考中"):states[state]
 const detail=title&&title!==label&&title!==item.toolName?title:item.toolName&&item.toolName!==label?item.toolName:title
 const elapsed=(end||running)?duration((end??now)-start):''
 if(thought)return <li className={'thought '+state}>
  {busy&&running?<LoaderCircle size={14} className="spin"/>:<Brain size={14}/>}
  <span>{busy&&running?tr("思考中"):elapsed?tr("思考了 {time}",{time:elapsed}):tr("思考")}</span>
  {busy&&running&&elapsed&&<small>{elapsed}</small>}
 </li>
 const Mark=busy&&running?LoaderCircle:['failed','denied'].includes(state)?XCircle:state==='completed'?Icon:Circle
 const extra=!!(item.parameters?.length||summary||item.exitCode!=null||item.permission==='allowed')
 const showExtra=plan||extra&&(open??['failed','denied'].includes(state))
 return <li className={state}>
  <button type="button" className="step-toggle" aria-expanded={extra?showExtra:undefined} disabled={!extra} onClick={()=>extra&&setOpen(!showExtra)}>
   <Mark size={15} className={Mark===LoaderCircle?'spin':''}/>
   <span>{label}</span>
   {detail&&<code>{detail}</code>}
   {state!=='completed'&&<small className={state}>{stateLabel}</small>}
   {elapsed&&state==='completed'&&<small>{elapsed}</small>}
   {extra&&!plan&&<ChevronDown size={14} className={showExtra?'open':''}/>}
  </button>
  {showExtra&&<div className="step-body">
   {plan?(entries||[]).map((entry,i)=>{
    const PlanMark=entry.status==='completed'?CheckCircle2:running&&entry.status==='in_progress'?LoaderCircle:Circle
    return <div key={i} className={'plan-line '+entry.status}><PlanMark size={13} className={PlanMark===LoaderCircle?'spin':''}/>{entry.content}</div>
   }):<div className="step-info">
    {item.permission==='allowed'&&<span>{tr("已允许本次")}</span>}
    {item.exitCode!=null&&<span className={item.exitCode?'failed':''}>{tr("退出码")} {item.exitCode}</span>}
    {summary&&<span>{summary}</span>}
   </div>}
   {type==='tool'&&item.parameters?.length>0&&<dl className="tool-param-list">{item.parameters.map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value||tr("（空）")}</dd></div>)}</dl>}
  </div>}
 </li>
}

export function Activity({items,running=false}){
 const [now,tick]=useState(Date.now)
 const list=useRef(null)
 const [expanded,toggle]=useState(false)
 const count=items?.length||0
 useEffect(()=>{
  if(running&&list.current)list.current.scrollTop=list.current.scrollHeight
 },[count,running])
 useEffect(()=>{
  if(!running||!items?.some(i=>i.type==='thinking'&&!i.end))return
  const timer=setInterval(()=>tick(Date.now()),500)
  return ()=>clearInterval(timer)
 },[running,count,items?.some(i=>i.type==='thinking'&&!i.end)])
 const tools=(items||[]).filter(i=>i.type==='tool')
 const issues=tools.filter(i=>['failed','denied'].includes(i.status)).length
 const busy=running&&items?.some(i=>i.type!=='plan'&&!i.end)
 // Keep a single row between successive tool starts and completions.
 const grouped=tools.length>1&&items.every(i=>i.type==='thinking'?!!i.end:i.type==='tool'&&
  (i.status==='completed'||running&&['pending','in_progress'].includes(i.status))&&
  !['waiting','rejected','cancelled','expired','unavailable'].includes(i.permission)&&!i.exitCode)
 const [settling,setSettling]=useState(false)
 useEffect(()=>{
  if(!running||!grouped){setSettling(false);return}
  if(busy){setSettling(true);return}
  if(!settling)return
  const timer=setTimeout(()=>setSettling(false),250)
  return ()=>clearTimeout(timer)
 },[busy,grouped,running,settling])
 if(!count)return null
 const visible=!grouped||expanded
 return <section className={'activity'+(busy?' busy':'')}>
  {grouped&&<button type="button" className="activity-summary" aria-expanded={expanded} onClick={()=>toggle(!expanded)}>
   {busy||running&&settling?<><LoaderCircle size={14} className="spin"/>{tr("正在执行")} · {tools.length}</>:<><CheckCircle2 size={14}/>{tr("已完成 {count} 项操作",{count:tools.length})}</>}<ChevronDown size={14}/>
  </button>}
  {!!issues&&<div className="activity-head"><b>{issues} {tr("项异常")}</b></div>}
  {visible&&<ol ref={list}>{items.map(i=><Step key={i.index} item={i} running={running} now={now}/>)}</ol>}
 </section>
}
