import {tr} from '../../i18n/index.js'
import React from 'react'
import {ChevronRight,Play} from 'lucide-react'
import {Avatar,EngineName} from '../../shared/common.jsx'
import './agents.css'

export function AgentCard({agent:a,provider,defaultDir,missing,onDebug}){
 const path=a.cwd||defaultDir||''
 const parts=path.split(/[\\/]/).filter(Boolean)
 const compact=parts.length>2?'…/'+parts.slice(-2).join('/'):path
 const model=a.model||tr("默认模型")
 return <article className="catalog-item agent-card">
  <div className="agent-id">
   <Avatar id={a.icon}/>
   <div className="caption">
    <h3 title={a.name}>{a.name}</h3>
    <div className="agent-engine"><EngineName name={a.engine}/>{missing&&<span>{tr("不可用")}</span>}</div>
   </div>
   <span className={'agent-state'+(a.enabled?'':' inactive')}><i/>{a.enabled?tr("已启用"):tr("已停用")}</span>
  </div>
  {a.description&&<p className="agent-description">{a.description}</p>}
  <dl className="agent-config">
   <div><dt>{tr("模型")}</dt><dd title={model}>{model}</dd></div>
   {provider?<div><dt>{tr("服务商")}</dt><dd title={provider.name}>{provider.name}</dd></div>:a.baseUrl?<div><dt>{tr("服务地址")}</dt><dd title={a.baseUrl}>{new URL(a.baseUrl).host}</dd></div>:null}
   <div><dt>{tr("工作目录")}</dt><dd title={path}>{a.cwd?compact:tr("默认工作目录")}</dd></div>
   <div className="concurrency"><dt>{tr("并发上限")}</dt><dd>{a.maxConcurrency==null?tr("不限"):a.maxConcurrency+tr(" 个任务")}</dd></div>
  </dl>
  <div className="agent-links">
   <span>Skill <b>{a.skills.length}</b></span>
   <span>MCP <b>{a.mcp.length}</b></span>
  </div>
  <div className="agent-actions">
   {a.enabled&&!missing&&<button className="quick-debug" aria-label={tr("调试")+' · '+a.name} onClick={onDebug}><Play size={13}/>{tr("调试")}</button>}
   <a className="open-item" href={'#/agents/'+a.agentId} title={[a.name,model,path].filter(Boolean).join(' · ')} aria-label={tr("查看详情 · ")+a.name}>{tr("查看详情")}<ChevronRight size={15}/></a>
  </div>
 </article>
}
