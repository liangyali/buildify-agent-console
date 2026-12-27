import {LanguagePicker} from '../../i18n/LanguagePicker.jsx'
import {ThemePicker} from '../../app/ThemePicker.jsx'
import {tr,locale} from '../../i18n/index.js'
import React,{useEffect,useState} from 'react'
import {Bot,Layers,Eye,EyeOff,ArrowRight,ChevronDown,KeyRound,LockKeyhole,LogOut,ShieldCheck,Trash2} from 'lucide-react'
import {api,Choice,Clip,Modal,Landscape} from '../../shared/common.jsx'
import './access.css'
const root='/api/studio/access'
function Credentials({info,done,change=false}){
 const [busy,wait]=useState(false),[error,fail]=useState('')
 const create=change||info.setup
 async function submit(e){
  e.preventDefault()
  const data=Object.fromEntries(new FormData(e.currentTarget))
  if(create&&data.password!==data.repeat)return fail(tr("两次输入的密码不一致"))
  delete data.repeat
  wait(true);fail('')
  try{done(await api(root+(change?'/password':create?'/setup':'/login'),data))}
  catch(e){fail(e.message)}
  finally{wait(false)}
 }
 return <form onSubmit={submit} className="credentials">
  {change?<label>{tr("当前密码")}<input type="password" autoComplete="current-password" name="current" required/></label>:<label>{tr("管理员账号")}<input name="user" required maxLength={48} autoComplete="username" placeholder={tr("输入账号")} autoFocus/></label>}
  {info.requiresToken&&<label>{tr("现有管理令牌")}<input type="password" name="token" required placeholder={tr("STUDIO_TOKEN 或原管理令牌")} autoComplete="off"/></label>}
  <label>{create?tr("设置新密码"):tr("密码")}<input type="password" name="password" required minLength={create?12:1} maxLength={256} placeholder={create?tr("至少 12 个字符"):tr("输入密码")} autoComplete={create?'new-password':'current-password'}/></label>
  {create&&<label>{tr("确认新密码")}<input type="password" name="repeat" required autoComplete="new-password" placeholder={tr("再次输入密码")}/></label>}
  {error&&<div role="alert">{error}</div>}
  <button className="primary" disabled={busy}>{busy?tr("正在验证…"):change?tr("保存新密码"):create?tr("创建账号并进入"):tr("登录")}<ArrowRight/></button>
 </form>
}

export function Gate({children}){
 const [info,set]=useState(null),[error,fail]=useState('')
 useEffect(()=>{
  const check=()=>api(root).then(set).catch(e=>fail(e.message))
  check()
  window.addEventListener('focus',check)
  window.addEventListener('studio-unauthorized',check)
  return ()=>{
   window.removeEventListener('focus',check)
   window.removeEventListener('studio-unauthorized',check)
  }
 },[])
 useEffect(()=>{
  if(!info?.expires)return
  const timer=setTimeout(()=>set({...info,user:null,expires:null}),Math.max(0,info.expires-Date.now()))
  return ()=>clearTimeout(timer)
 },[info])
 if(!info)return <div className="empty" role="status">{error||tr("正在检查登录状态…")}{error&&<button onClick={()=>location.reload()}>{tr("重试")}</button>}</div>
 if(info.user)return children(info,set)
 return <div className="sign-in">
  <div className="sign-panel">
   <div className="sign-brand"><img src="/brand.png" alt=""/>Agent Console<ThemePicker/><LanguagePicker/></div>
   <h1>{info.setup?tr("创建本地管理员"):tr("欢迎回来")}</h1>
   <p>{info.setup?tr("首次使用，请为本机工作空间设置登录账号。"):tr("登录后继续管理本机的 Agent 和工具。")}</p>
   <Credentials info={info} done={set}/>
   <small><ShieldCheck size={15}/>{location.host} {tr("· 本地工作空间")}</small>
  </div>
  <div className="sign-art" aria-hidden="true"><Landscape/></div>
 </div>
}

export function Account({info,set,toast}){
 const [editing,edit]=useState(false)
 return <div className="account">
  <details onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))e.currentTarget.open=false}} onKeyDown={e=>{if(e.key==='Escape')e.currentTarget.open=false}}>
   <summary aria-label={tr("账号设置")}><b>{Array.from(info.user)[0]}</b><span>{info.user}</span><ChevronDown size={14}/></summary>
   <div className="popup" onClick={e=>{if(e.target.closest('button'))e.currentTarget.parentElement.open=false}}>
    <div className="account-title"><strong>{info.user}</strong><span>{tr("本地管理员")}</span></div>
    <button onClick={()=>location.hash='/api'}><KeyRound/>{tr("API 密钥")}</button>
    <button onClick={()=>edit(true)}><LockKeyhole/>{tr("修改密码")}</button>
    <button onClick={async()=>{try{set(await api(root+'/logout',{}))}catch(e){toast(e.message)}}}><LogOut/>{tr("退出登录")}</button>
   </div>
  </details>
  {editing&&<Modal title={tr("修改密码")} close={()=>edit(false)}><Credentials info={info} change done={next=>{set(next);edit(false);toast(tr("密码已修改，其他登录已失效"))}}/></Modal>}
 </div>
}

const date=t=>new Date(t).toLocaleDateString(locale,{year:'numeric',month:'2-digit',day:'2-digit'})
function NewKey({secret}){
 const [visible,show]=useState(false)
 const Icon=visible?EyeOff:Eye
 const label=visible?tr("隐藏密钥"):tr("显示密钥")
 return <div className="fields">
  <div className="secret-notice"><ShieldCheck size={20}/><div><strong>{tr("请先复制并保存密钥")}</strong><p>{tr("关闭窗口后，将无法再次查看完整密钥。")}</p></div></div>
  <div className="new-key">
   <code>{visible?secret:secret.slice(0,11)+'••••••••••••••••'}</code>
   <div><button type="button" className="square" aria-label={label} title={label} onClick={()=>show(!visible)}><Icon/></button><Clip text={secret} title={tr("复制完整密钥")}>{tr("复制")}</Clip></div>
  </div>
 </div>
}
export function Keys({agents,creating,close,refresh}){
 const [data,set]=useState(null),[secret,reveal]=useState(''),[error,fail]=useState(''),[busy,wait]=useState(false)
 const [scope,choose]=useState(agents.find(a=>a.enabled)?.agentId||''),[days,period]=useState('30')
 const load=()=>api(root+'/keys').then(set).catch(e=>fail(e.message))
 useEffect(()=>{load()},[refresh])
 async function update(action,fields){
  wait(true);fail('')
  try{
   const next=await api(root+'/keys',{action,...fields})
   if(next?.secret)reveal(next.secret)
   await load()
  }catch(e){fail(e.message)}finally{wait(false)}
 }
 function dismiss(){if(!busy){reveal('');fail('');close()}}
 return <section className="key-panel">
  <div className="key-heading">
   <div><h2>{tr("API 密钥")}</h2><p>{tr("仅供外部程序调用，无管理权限。")}<a href="#/docs/permissions">{tr("工具授权说明 ↗")}</a> {data?.legacy?tr("环境变量 BRIDGE_TOKEN 仍然有效。"):''}</p></div>
   {data&&<div className="key-quota"><span>{tr("已创建")} <b>{data.items.length}</b> / 100</span><progress max="100" value={data.items.length}/></div>}
  </div>
  {!creating&&error&&<div role="alert">{error}</div>}
  {!data&&!error&&<div className="no-keys" role="status">{tr("正在加载密钥…")}</div>}
  {data&&!data.items.length&&<div className="no-keys"><KeyRound size={23}/><strong>{tr("还没有 API 密钥")}</strong><p>{tr("点击上方「创建密钥」，为应用指定调用范围和有效期。")}</p></div>}
  {!!data?.items.length&&<div className="key-columns" aria-hidden="true"><span>{tr("名称与密钥前缀")}</span><span>{tr("调用范围")}</span><span>{tr("有效期")}</span><span>{tr("状态")}</span><span>{tr("操作")}</span></div>}
  {data?.items.map(k=>{
   const expired=k.expires&&k.expires<=Date.now()
   const Scope=k.agentId?Bot:Layers
   const target=k.agentId?agents.find(a=>a.agentId===k.agentId)?.name||tr("Agent 已删除"):tr("全部 Agent 和引擎")
   return <div className="key-line" key={k.id}>
    <div className="key-identity"><span><KeyRound size={17}/></span><div><strong>{k.name}</strong><code>{k.prefix}<span>••••••</span></code></div></div>
    <div className="scope-cell"><div className="key-scope"><Scope size={15}/><span>{target}</span></div>
     <label className="grant"><input type="checkbox" checked={!!k.canApprove} disabled={busy||!!expired} onChange={e=>{
      const canApprove=e.target.checked
      if(!canApprove||confirm(tr("允许「")+k.name+tr("」通过 API 确认自己发起的工具请求？持有该密钥的程序可批准单次操作。")))update('permissions',{id:k.id,canApprove})
     }}/>{tr("工具确认权限")}</label>
     <label className="grant"><input type="checkbox" checked={!!k.canAutoApprove} disabled={busy||!!expired} onChange={e=>{
      const canAutoApprove=e.target.checked
      if(!canAutoApprove||confirm(tr("允许「")+k.name+tr("」使用全部授权模式？应用可在无需逐次确认的情况下执行命令、修改文件。")))update('permissions',{id:k.id,canAutoApprove})
     }}/>{tr("允许自动授权")}</label>
    </div>
    <div className="key-dates">{k.expires?date(k.expires)+tr(" 到期"):tr("长期有效")}<small>{date(k.created)} {tr("创建")}</small></div>
    <span className={'key-state '+(expired?'expired':k.enabled?'enabled':'disabled')}><i/>{expired?tr("已过期"):k.enabled?tr("使用中"):tr("已停用")}</span>
    <div className="key-actions">{!expired&&<button disabled={busy} onClick={()=>update(k.enabled?'disable':'enable',{id:k.id})}>{k.enabled?tr("停用"):tr("启用")}</button>}
    <button disabled={busy} onClick={()=>{if(confirm(tr("永久撤销「")+k.name+tr("」？使用它的程序将无法继续发起调用。")))update('revoke',{id:k.id})}}><Trash2 size={14}/>{tr("撤销")}</button></div>
   </div>
  })}
  {creating&&<Modal title={secret?tr("保存 API 密钥"):tr("创建 API 密钥")} close={dismiss}>
   {secret?<><NewKey secret={secret}/><div className="actions"><button className="primary" disabled={busy} onClick={dismiss}>{tr("已保存")}</button></div></>:<form onSubmit={e=>{e.preventDefault();update('create',{name:e.currentTarget.elements.namedItem('keyName').value,agentId:scope,days:Number(days),canApprove:e.currentTarget.elements.namedItem('canApprove').checked,canAutoApprove:e.currentTarget.elements.namedItem('canAutoApprove').checked})}}>
    <div className="fields">
     <label>{tr("密钥名称")}<input name="keyName" required maxLength={60} placeholder={tr("例如：本机知识助手")} autoFocus/></label>
     <label>{tr("调用范围")}<Choice label={tr("调用范围")} value={scope} onChange={choose} options={[...agents.filter(a=>a.enabled).map(a=>[a.agentId,a.name]),['',tr("全部 Agent 和引擎")]]}/></label>
     <label>{tr("有效期")}<Choice label={tr("有效期")} value={days} onChange={period} options={['7','30','90','365','0'].map(n=>[n,n==='0'?tr("长期有效"):n+tr(" 天")])}/></label>
     <label className="grant"><input type="checkbox" name="canApprove"/>{tr("允许通过 API 确认工具调用")}</label>
     <label className="grant"><input type="checkbox" name="canAutoApprove"/>{tr("允许自动授权（可免确认执行命令和修改文件）")}</label>
     <small>{tr("开启后，持有此密钥的程序可允许或拒绝自己发起的单次工具操作。仅为可信客户端开启。")}</small>
     {error&&<div role="alert">{error}</div>}
    </div><div className="actions"><button type="button" onClick={dismiss}>{tr("取消")}</button><button className="primary" disabled={busy}>{tr("生成密钥")}</button></div>
   </form>}
  </Modal>}
 </section>
}
