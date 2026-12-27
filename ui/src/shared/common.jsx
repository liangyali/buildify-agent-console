import {tr} from '../i18n/index.js'
import React,{useState} from 'react'
import * as Select from '@radix-ui/react-select'
import * as Dialog from '@radix-ui/react-dialog'
import {Copy,Check,ChevronDown,X} from 'lucide-react'

import codex from '@lobehub/icons-static-svg/icons/codex-color.svg'
import dsh from '@lobehub/icons-static-svg/icons/deepseek-color.svg'
import workbuddy from '@lobehub/icons-static-svg/icons/workbuddy-color.svg'
import qoder from '@lobehub/icons-static-svg/icons/qoder-color.svg'
import qwen from '@lobehub/icons-static-svg/icons/qwen-color.svg'
import kimi from '@lobehub/icons-static-svg/icons/kimi-color.svg'
import trae from '@lobehub/icons-static-svg/icons/trae-color.svg'

import claude from '@lobehub/icons-static-svg/icons/claudecode-color.svg'
import gemini from '@lobehub/icons-static-svg/icons/geminicli-color.svg'
import copilot from '@lobehub/icons-static-svg/icons/githubcopilot.svg'
import cursor from '@lobehub/icons-static-svg/icons/cursor.svg'
import grok from '@lobehub/icons-static-svg/icons/grok.svg'
import opencode from '@lobehub/icons-static-svg/icons/opencode.svg'

import piagent from '@lobehub/icons-static-svg/icons/pi.svg'

const logos={piagent,claude,gemini,copilot,cursor,grok,opencode,codex,dsh,workbuddy,qoder,qwen,kimi,trae}
// Black marks that need inverting on dark surfaces.
const mono=new Set(['piagent','copilot','cursor','grok','opencode','qoder','kimi'])
export const labels={piagent:'Pi Agent',claude:'Claude Code',gemini:'Gemini CLI',copilot:'GitHub Copilot',cursor:tr("Cursor Agent"),grok:'Grok Build',opencode:'OpenCode',codex:'Codex',dsh:'DSH',workbuddy:'WorkBuddy',qoder:'Qoder',qwen:'Qwen Code',kimi:'Kimi Code',trae:'TRAE CLI'}
export function workspaceHint(message,info,cwd){
 if(info?.setting!=='CURSOR_BIN'||!message.includes('ACP_WORKSPACE_TRUST_REQUIRED'))return message
 return tr("请在工作目录「")+(cwd||tr("服务默认目录"))+tr("」运行 ")+(info.custom?tr("CURSOR_BIN 指定的程序"):info.binary)+tr("，确认是否信任该目录后重试。")
}
export function EngineName({name,children}){
 return <span className="engineName">{logos[name]&&<img className={mono.has(name)?'mono':undefined} src={logos[name]} alt=""/>}<span>{children||labels[name]||name||tr("待选择引擎")}</span></span>
}
export function newLabel(kind){
 const verb=tr("新建").trim()
 return verb+(/[a-z]$/i.test(verb)||/^[a-z]/i.test(kind)?' ':'')+kind
}
export {Avatar,icons} from './mascots.jsx'
export function Choice({engines=false,value='',options,onChange,label,disabled=false}){
 // Radix reserves the empty string for clearing the selection.
 const items=options.map(([id,text])=>[id||'__default',text])
 return <Select.Root value={value||'__default'} onValueChange={v=>onChange(v==='__default'?'':v)} disabled={disabled}>
  <Select.Trigger className="select" aria-label={label}><Select.Value/><Select.Icon><ChevronDown size={15}/></Select.Icon></Select.Trigger>
  <Select.Portal><Select.Content className="menu" position="popper" sideOffset={5} collisionPadding={14}>
   <Select.Viewport>{items.map(([id,text])=><Select.Item key={id} value={id} textValue={text} className="option"><Select.ItemText>{engines&&logos[id]?<EngineName name={id}>{text}</EngineName>:text}</Select.ItemText><Select.ItemIndicator><Check size={16}/></Select.ItemIndicator></Select.Item>)}</Select.Viewport>
  </Select.Content></Select.Portal>
 </Select.Root>
}
export function Modal({title,children,close,kind=''}) {
 return <Dialog.Root open onOpenChange={v=>{if(!v) close()}}><Dialog.Portal>
   <Dialog.Overlay className="overlay"/>
   <Dialog.Content className={'modal '+kind} aria-describedby={undefined}>
    <div className="modalHead"><Dialog.Title>{title}</Dialog.Title><Dialog.Close className="square" aria-label={tr("关闭")}><X/></Dialog.Close></div>
    {children}
   </Dialog.Content>
 </Dialog.Portal></Dialog.Root>
}
export async function api(url,body,signal,method=body?'POST':'GET'){
 const upload=body instanceof Blob
 const headers={'Content-Type':upload?'application/zip':'application/json'}
 headers['X-Studio']='1'
 const r=await fetch(url,{headers,method,body:upload?body:body?JSON.stringify(body):undefined,signal})
 if(r.status===401&&!['/api/studio/access/login','/api/studio/access/setup'].includes(url))window.dispatchEvent(new Event('studio-unauthorized'))
 if(r.status===204)return
 if(r.ok&&r.headers.get('content-type')?.includes('text/event-stream'))return r
 const result=await r.json()
 if(!r.ok){
  const error=Error(result.warning?[result.error,result.warning].map(tr).join(' · '):tr(result.error||result))
  if(url==='/ag-ui'&&r.status===409&&Array.isArray(result.resumeFiles))error.resumeFiles=result.resumeFiles
  throw error
 }
 return result
}
export function Landscape(){
 return <svg className="sky" viewBox="0 0 760 194" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
 <defs>
 <linearGradient id="wash"><stop stopColor="#f0efff"/><stop offset="1" stopColor="#b0bcff"/></linearGradient>
 <linearGradient id="mist"><stop stopColor="#f0efff"/><stop offset=".47" stopColor="#f0efff" stopOpacity="0"/></linearGradient>
 <linearGradient id="ridge" x2="0.5" y2="1"><stop stopColor="#999aff"/><stop offset="1" stopColor="#6753d7"/></linearGradient>
 <radialGradient id="light"><stop stopColor="#fff5df"/><stop offset="1" stopColor="#ffdce5" stopOpacity="0"/></radialGradient>
 </defs>
 <path fill="url(#wash)" d="M0 0H760V194H0z"/>
 <ellipse fill="url(#light)" cx="545" cy="142" rx="340" ry="180"/>
 <circle cx="570" cy="137" r="63" fill="#fffaee" opacity=".91"/>
 <path fill="#f3f1ff" opacity=".7" d="M214 79h159q-8-12-29-9-18-36-53-11-18-6-29 12zM632 56h143V33q-29-13-48 5-23-9-40 12z"/>
 <path fill="#c6c3fb" d="M55 194 257 141l78 5 75-28 79 21 49-7 32 7 110-46 80-21v122z"/>
 <path fill="#a5a4f6" d="m180 194 102-39 64 5 83-17 72 8 65 6 65-42 45-7 84-48v134z"/>
 <path fill="#8988e9" d="m187 194 134-30 52-13 64 5 90 18 98-18 79-46 56-8v92z"/>
 <path fill="url(#ridge)" d="m375 194 70-12 77-3 72-12 85-18 81-26v71z"/>
 <path fill="#5047bb" d="m557 194 121-23 51-17 31-4v44z"/>
 <path fill="none" stroke="#8471dd" strokeDasharray="4 6" strokeLinecap="round" strokeWidth="1.6" d="M140 123q106 27 174-31c59-49 90 19 49 17-44-2 17-85 118-24"/>
 <g transform="translate(471 35) rotate(-7 63 45)">
 <path fill="#fefeff" d="M0 49 136 5 90 95 56 70 35 84 32 62Z"/>
 <path fill="#6251d8" d="m32 62 104-57-86 62-15 17Z"/>
 <path fill="#4433aa" d="m35 84 15-17 13 3Z"/>
 <path fill="#e1e2ff" d="m50 67 86-62-46 90Z"/>
 <path fill="#fff" d="M50 67 136 5 80 76Z"/>
 </g>
 {[[423,38],[643,72],[709,21],[296,31],[475,117]].map(([x,y])=><path key={x} fill="white" transform={'translate('+x+' '+y+')'} d="M0-7Q0 0 6 0 0 0 0 7 0 0-6 0 0 0 0-7"/>)}
 <path fill="url(#mist)" d="M0 0H760V194H0z"/>
 </svg>
}

export function Clip({text,children,title=tr("复制")}){
 const [ok,set]=useState(false)
 return <button className="clip" title={title} aria-label={title} onClick={async()=>{
  try{await navigator.clipboard.writeText(text);set(true);setTimeout(()=>set(false),1500)}
  catch{window.prompt(tr("请复制下方内容"),text)}
 }}>{ok?<Check/>:<Copy/>}{children&&(ok?tr("已复制"):children)}</button>
}
