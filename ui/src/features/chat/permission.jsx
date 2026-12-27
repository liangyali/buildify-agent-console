import {tr} from '../../i18n/index.js'
import {Parameters} from './activity.jsx'
import React,{useEffect,useState} from 'react'
import {ShieldQuestion} from 'lucide-react'
import {api} from '../../shared/common.jsx'

const verbs={read:tr("读取文件"),edit:tr("编辑文件"),move:tr("移动文件"),delete:tr("删除文件"),execute:tr("执行命令"),fetch:tr("网络请求"),search:tr("搜索"),switch_mode:tr("切换模式")}
export function Permission({request,count,background=false,onRemember}){
 const {requestId,expiresAt,title,kind,cwd,choices}=request
 const [remember,setRemember]=useState(false)
 const [busy,send]=useState(false)
 const [error,warn]=useState('')
 const [now,tick]=useState(Date.now)
 useEffect(()=>{
  const timer=setInterval(()=>tick(Date.now()),500)
  return ()=>clearInterval(timer)
 },[])
 const seconds=Math.max(0,Math.ceil((expiresAt-now)/1000))
 async function decide(decision){
  if(busy||!seconds)return
  send(true)
  warn('')
  const allowRemaining=remember&&decision!=='reject'
  onRemember?.(allowRemaining?requestId:undefined)
  try{await api('/api/studio/permissions',{requestId,decision,allowRemaining},AbortSignal.timeout(10000))}
  catch(e){warn(e.message);send(false)}
 }
 return <section className="permission" aria-label={tr("工具权限确认")}>
  <div role="status"><ShieldQuestion size={18}/>{tr("需要确认 ·")} {verbs[kind]||tr("工具调用")}{count>1&&tr("（还有 ")+(count-1)+tr(" 项）")}</div>
  <div className="permission-body">
   <strong>{request.step?.toolName&&request.step.toolName!==title&&request.step.toolName+' · '}{title||tr("引擎未提供操作说明")}</strong>
   <Parameters step={request.step}/>
   {cwd&&<small>{tr("工作目录")}　{cwd}</small>}
   <small>{tr("以上为引擎提供的摘要。请仅在了解操作内容时允许。")}{seconds} {tr("秒后自动拒绝。")}</small>
   {error&&<small role="alert">{error}</small>}
  </div>
  {request.canAllowRemaining&&<label className="permission-remember">
   <input type="checkbox" checked={remember} disabled={busy||!seconds} onChange={e=>setRemember(e.target.checked)}/>
   <span>{background?tr("本轮后续全部允许"):tr("本会话后续全部允许")}
    <small>{tr("包括排队中的请求，可能执行命令或修改文件。")}{!background&&tr("切换或关闭会话后，仅当前任务继续自动授权。")}</small>
   </span>
  </label>}
  <div className="permission-actions">
   <button type="button" disabled={busy||!seconds} onClick={()=>decide('reject')}>{tr("拒绝")}</button>
   {choices.map((name,i)=><button type="button" className="primary" key={i} disabled={busy||!seconds} onClick={()=>decide(i)}>{remember?tr("允许本次及后续"):tr("仅允许本次")}{choices.length>1?' · '+name:''}</button>)}
  </div>
 </section>
}
