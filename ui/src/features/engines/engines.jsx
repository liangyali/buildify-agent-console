import {ProviderHint,ProtocolChips,protocolNames} from '../providers/providers.jsx'
import {tr} from '../../i18n/index.js'
import React,{useEffect,useState} from 'react'
import {Terminal,Bot,ChevronRight,Check,Copy,Search,RefreshCw,TriangleAlert,Plus,Plug} from 'lucide-react'
import {api,labels,EngineName,workspaceHint} from '../../shared/common.jsx'

export const unavailable=info=>!!info&&info.state!=='installed'
export function InstallCommand({text}){
 const [copied,set]=useState(false)
 return <div className="command"><code>{text}</code><button type="button" aria-label={tr("复制命令")} onClick={async()=>{
  try{await navigator.clipboard.writeText(text);set(true);setTimeout(()=>set(false),1800)}
  catch{window.prompt(tr("复制命令"),text)}
 }}>{copied?<Check/>:<Copy/>}{copied?tr("已复制"):tr("复制")}</button></div>
}
export function InstallHelp({info,engine,recheck}){
 const [busy,set]=useState(false),[error,fail]=useState('')
 const invalid=info.custom||info.state==='invalid'
 return <div className="installHelp">
  <strong><TriangleAlert/>{labels[engine]} {invalid?tr("路径不可用"):tr("未检测到安装")}</strong>
  <p>{invalid?tr("请检查 ")+info.setting+tr("、文件路径和执行权限。修改环境配置后重启代理。"):tr("在本机终端运行以下命令，完成后重新检测。")}</p>
  <InstallCommand text={info.install}/>
  {recheck&&<button type="button" className="link" disabled={busy} onClick={async()=>{
    set(true);fail('')
    try{const result=await recheck();if(unavailable(result[engine]))fail(tr("仍未检测到可用命令，请检查 PATH 或重启代理。"))}
    catch(e){fail(e.message)}finally{set(false)}
  }}><RefreshCw className={busy?'spin':''}/>{tr("重新检测")}</button>}
  {error&&<small role="status">{error}</small>}
 </div>
}
export function EngineSettings({name,db,cwd,info,create,recheck}){
 const [result,set]=useState(''),[busy,wait]=useState(false)
 useEffect(()=>{set('')},[info])
 async function check(){
  const data={threadId:crypto.randomUUID(),forwardedProps:{agent:name}}
  wait(true);set('')
  try{
   const {warning}=await api('/ag-ui/options',data,AbortSignal.timeout(60000))
   set(warning||tr("ACP 连接成功 · 尚未验证模型权限"))
  }catch(e){set(e.message.includes('ACP_AUTH_REQUIRED')?tr("需要登录"):e.name==='TimeoutError'?tr("连接超时"):workspaceHint(e.message,info,cwd))}
  finally{await api('/ag-ui/cancel',data).catch(()=>{});wait(false)}
 }
 return <div className="engineCard">
 <div className="row"><h3><EngineName name={name}/></h3>
 {unavailable(info)?<span className="badge off">{tr("不可用")}</span>:<span className="badge"><i/>{tr("已检测到命令")}</span>}</div>
 <ProviderHint engine={name} db={db}/>
 {info?.binary&&<div className="binary"><Terminal size={15}/><code title={info.binary}>{info.binary}</code></div>}
 {unavailable(info)?<InstallHelp info={info} engine={name} recheck={recheck}/>:<>
 <div className="row"><button className="link" disabled={busy} onClick={check}><Plug/>{busy?tr("连接中…"):tr("测试连接")}</button></div>
 {result&&<div role="status" className="connection">{result}</div>}
 {name!=='grok'&&name!=='cursor'&&(result===tr("需要登录")||result.includes('401'))&&<InstallCommand text={info.login}/>}
 {name==='piagent'&&<small>{tr("在 pi 中使用 /login 配置模型服务。")}</small>}
 <details><summary>{tr("查看安装命令")}</summary><InstallCommand text={info.install}/></details></>}

 {name==='cursor'&&<div className="runtime"><strong>{tr("Cursor CLI")}</strong><small>{tr("沿用 Cursor 账号与原有配置。优先使用 cursor-agent --trust acp，兼容 agent --trust acp。自定义路径请设置 CURSOR_BIN。")}</small><InstallCommand text={info.login}/></div>}
 {name==='grok'&&<div className="runtime"><strong>{tr("连接 Grok Build")}</strong><small>{tr("安装后在终端登录，然后重新检测。代理通过 grok agent stdio 连接。")}</small><InstallCommand text={info.login}/></div>}
 {!unavailable(info)&&<button className="createEngine" onClick={()=>create(name)}><Plus/>{tr("新建 Agent")}</button>}
 </div>
}
export function Engines({status,agents,protocols={}}){
 const [query,search]=useState(''),[scope,filter]=useState(0)
 const entries=Object.entries(status||{}).sort((a,b)=>Number(unavailable(a[1]))-Number(unavailable(b[1])))
 const groups=[entries,entries.filter(([,v])=>!unavailable(v)),entries.filter(([,v])=>unavailable(v))]
 const visible=groups[scope].filter(([key,v])=>[key,labels[key],v.binary,v.setting,key==='qoder'?'qcoder':'',...(protocols[key]||[]).map(id=>protocolNames[id]||id)].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
 return <>
 <div className="toolbar">
 <div className="tabs">{[tr("全部"),tr("已检测到"),tr("不可用")].map((name,i)=><button key={i} aria-pressed={scope===i} className={scope===i?'current':''} onClick={()=>filter(i)}>{name}<span>{groups[i].length}</span></button>)}</div>
 <div className="search"><Search/><input aria-label={tr("搜索引擎、命令或协议")} placeholder={tr("搜索引擎、命令或协议")} type="search" value={query} onChange={e=>search(e.target.value)}/></div>
 </div>
 <div className="engines">{visible.map(([name,info])=>{
  const supported=protocols[name]||[]
  return <article key={name} className="catalog-item engine-tile">
 <div className="row"><h3><EngineName name={name}/></h3><span className={'engine-state '+(unavailable(info)?'absent':'')}><i/>{unavailable(info)?tr("不可用"):tr("已检测到")}</span></div>
 <div className={'engine-support'+(supported.length?'':' account')}><span>{supported.length?tr("支持第三方模型"):tr("仅账号模型")}</span>{supported.length?<ProtocolChips ids={supported}/>:null}</div>
 <div className="engine-foot">
  <div className="engine-count"><Bot size={15}/>{agents.filter(a=>a.engine===name).length} {tr("个 Agent")}</div>
  <a className="open-item" href={'#/engines/'+name} aria-label={tr("查看详情 · ")+labels[name]}>{unavailable(info)?tr("安装指引"):tr("查看详情")}<ChevronRight size={15}/></a>
 </div>
 </article>})}</div>
 {!visible.length&&<div className="empty"><h3>{tr("没有匹配的引擎")}</h3><button onClick={()=>{search('');filter(0)}}>{tr("清除筛选")}</button></div>}</>
}
