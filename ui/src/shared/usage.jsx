import {tr,locale} from '../i18n/index.js'
import React from 'react'
import {Gauge,ArrowDownLeft,ArrowUpRight,Database,DatabaseZap,Brain,ChevronDown} from 'lucide-react'
import './usage.css'
const fmt=n=>n.toLocaleString(locale)
const fields=[
 ['inputTokens',tr("输入"),ArrowDownLeft],
 ['outputTokens',tr("输出"),ArrowUpRight],
 ['cachedReadTokens',tr("缓存读取"),Database],
 ['cachedWriteTokens',tr("缓存写入"),DatabaseZap],
 ['thoughtTokens',tr("推理"),Brain]
]
export function tokenLabel(usage){
 if(usage?.totalTokens==null)return tr("Token 总量未上报")
 const partial=usage.reportedTurns<usage.turns
 return fmt(usage.totalTokens)+' Tokens'+(partial?tr(" · 已上报 ")+usage.reportedTurns+'/'+usage.turns+tr(" 轮"):'')
}
function ContextMeter({used,size}){
 const ratio=used/size
 const percent=ratio>0&&ratio<0.001?'<0.1%':ratio.toLocaleString(locale,{style:'percent',maximumFractionDigits:1})
 return <div className="token-window" data-level={ratio>=.9?'high':ratio>=.75?'medium':'normal'}>
  <span>{tr("上下文占用")}</span>
  <progress aria-label={tr("上下文占用")} max={size} value={used}/>
  <span><b>{fmt(used)}</b> / {fmt(size)}</span>
  <em>{percent}</em>
 </div>
}
export function Usage({usage,summary=false}){
 const context=usage?.context
 const title=tr("仅统计引擎上报值。缓存和推理可能已计入总量，上下文占用不累加。")
 const metrics=fields.filter(([key])=>usage?.[key]!=null).map(([key,label,Icon])=>
  <span key={key} className={key}><Icon aria-hidden size={13}/>{label} <b>{fmt(usage[key])}</b></span>)
 const total=<strong><Gauge size={15} aria-hidden/>{tokenLabel(usage)}</strong>
 if(summary&&metrics.length)return <details className="token-stats token-summary" title={title}>
  <summary>{tr("会话累计")}{total}<ChevronDown size={15}/></summary>
  <div className="token-metrics">{metrics}</div>
 </details>
 const sparse=!metrics.length&&!context
 return <div className={'token-stats '+(summary?'token-summary':'token-turn')+(sparse?' sparse':'')} title={title} aria-label={summary?tr("会话累计"):tr("本轮用量")}>
  <div className="token-metrics">{summary&&tr("会话累计")}{total}{metrics}</div>
  {context?.size>0&&<ContextMeter {...context}/>}
 </div>
}
