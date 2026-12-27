import React,{useState} from 'react'
import * as Context from '@radix-ui/react-context-menu'
import * as Dropdown from '@radix-ui/react-dropdown-menu'
import {Archive,ArchiveRestore,Copy,Download,Ellipsis,FileJson} from 'lucide-react'
import {api} from '../../shared/common.jsx'
import {tr} from '../../i18n/index.js'
import './session-menu.css'

export async function loadHistory(agentId,sessionId){
 const items=[]
 let offset=0,page
 do{
  page=await api('/api/studio/agents/'+agentId+'/history/'+sessionId+'?offset='+offset)
  items.push(...page.items)
  offset+=20
 }while(page.more)
 return {...page,items}
}

async function download(agent,id,format){
 const {session,items}=await loadHistory(agent.agentId,id)
 const json=format==='json'
 const body=json?JSON.stringify({agent:agent.name,session,items},null,2):[
  '# '+agent.name,tr("会话 ID")+' · '+id,
  ...items.flatMap(turn=>[
   '## '+tr("用户")+' · '+new Date(turn.started).toISOString(),
   turn.question,
   ...(turn.attachments||[]).map(file=>tr("附件")+' · '+file.name),
   '## '+agent.name+' · '+turn.status,
   turn.answer,turn.error
  ].filter(Boolean))
 ].join('\n\n')
 const link=document.createElement('a')
 link.href=URL.createObjectURL(new Blob([body],{type:(json?'application/json':'text/markdown')+';charset=utf-8'}))
 link.download='session-'+id+'.'+format
 link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}

export function SessionMenu({agent,item,children,disabled,onArchivedChange,fail}){
 const [busy,wait]=useState(false)
 const base='/api/studio/agents/'+agent.agentId+'/history'
 const locked=busy||disabled
 async function run(action){
  wait(true);fail('')
  try{await action()}catch(e){fail(e.message)}
  finally{wait(false)}
 }
 async function archive(){
  await api(base+'/'+item.id+'/archive',null,undefined,item.archived?'DELETE':'PUT')
  onArchivedChange()
 }
 function entries(Menu){
  return <>
   <Menu.Item disabled={locked} onSelect={()=>run(()=>navigator.clipboard.writeText(item.id))}><Copy/>{tr("复制会话 ID")}</Menu.Item>
   <Menu.Item disabled={locked} onSelect={()=>run(()=>download(agent,item.id,'md'))}><Download/>{tr("下载 Markdown")}</Menu.Item>
   <Menu.Item disabled={locked} onSelect={()=>run(()=>download(agent,item.id,'json'))}><FileJson/>{tr("下载 JSON")}</Menu.Item>
   <Menu.Separator className="session-menu-line"/>
   <Menu.Item disabled={locked||item.status==='running'} onSelect={()=>run(archive)}>{item.archived?<ArchiveRestore/>:<Archive/>}{item.archived?tr("取消归档"):tr("归档会话")}</Menu.Item>
  </>
 }
 return <Context.Root>
   <Context.Trigger asChild>
    <div className="session-row">
     {children}
     <Dropdown.Root>
      <Dropdown.Trigger className="session-more" aria-label={tr("更多操作")+' · '+item.title} title={tr("更多操作")}><Ellipsis size={16}/></Dropdown.Trigger>
      <Dropdown.Portal><Dropdown.Content className="session-menu" align="end" sideOffset={8} collisionPadding={12}>{entries(Dropdown)}</Dropdown.Content></Dropdown.Portal>
     </Dropdown.Root>
    </div>
   </Context.Trigger>
   <Context.Portal><Context.Content className="session-menu" collisionPadding={12}>{entries(Context)}</Context.Content></Context.Portal>
 </Context.Root>
}
