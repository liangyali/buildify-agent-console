import {ModelPicker} from './model-picker.jsx'
import {ProviderPicker,ProviderForm} from '../providers/providers.jsx'
import {tr} from '../../i18n/index.js'
import {InstallHelp,InstallCommand,unavailable} from '../engines/engines.jsx'
import React,{useEffect,useState} from 'react'
import * as Switch from '@radix-ui/react-switch'
import {FolderOpen,Check,Upload,Plug,KeyRound,PackageOpen} from 'lucide-react'
import {Avatar,Choice,Modal,api,icons,labels,newLabel,workspaceHint} from '../../shared/common.jsx'

async function crop(file){
 if(!file||file.size>5242880||!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error(tr("请选择 5 MB 以内的 PNG、JPEG 或 WebP 图片"))
 const image=await createImageBitmap(file)
 const canvas=document.createElement('canvas')
 canvas.width=canvas.height=128
 const side=Math.min(image.width,image.height)
 canvas.getContext('2d').drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,128,128)
 image.close()
 return canvas.toDataURL()
}
function Runtime({a,change,db,recheck}){
 const info=db.engineStatus?.[a.engine]
 const missing=unavailable(info)
 const [rev,refresh]=useState(0),[list,setList]=useState([]),[status,setStatus]=useState(''),[busy,setBusy]=useState(true)
 useEffect(()=>{
  if(!a.engine||missing||a.providerId){setStatus('');setBusy(false);setList([]);return}
  let active=true
  const body={threadId:crypto.randomUUID(),forwardedProps:{agent:a.engine}}
  setBusy(true);setStatus(tr("正在读取模型…"))
  const ctrl=new AbortController()
  const timer=setTimeout(()=>ctrl.abort(),60000)
  api('/ag-ui/options',body,ctrl.signal).then(result=>{
   if(!active)return
   setList(result.options)
   const m=result.options.find(o=>o.id==='model')
   setStatus((result.warning && (a.engine==='dsh'?tr("服务默认凭证查询失败，当前显示内置模型。请单独测试 Agent 密钥。"):result.warning)) || (m?.options.length?tr("共 ")+m.options.length+tr(" 个模型")+(m.currentValue?tr(" · 默认 ")+m.currentValue:""):tr("该引擎未返回模型列表")))
  }).catch(e=>{if(active)setStatus(e.name==='AbortError'?tr("读取超时，请重试"):e.message.includes('sign in through the agent CLI')?tr("请先在对应 CLI 登录，再刷新模型"):workspaceHint(e.message,info,db.defaultDirs?.[a.engine]))})
  .finally(()=>{
   clearTimeout(timer)
   if(active)setBusy(false)
   api('/ag-ui/cancel',body).catch(()=>{})
  })
  return ()=>{active=false;ctrl.abort()}
 },[a.engine,rev,missing,a.providerId])
 function choices(key){
  const found=list.find(o=>o.id===key)
  const items=found?.options.map(x=>[x.value,x.name&&x.name.toLowerCase()!==x.value.toLowerCase()?x.name+' · '+x.value:x.value])||[]
  if(a[key]&&!items.some(([v])=>a[key]===v))items.unshift([a[key],a[key]+tr("（已保存）")])
  return [['',tr("沿用默认")],...items]
 }
 if(!a.engine)return <section className="runtime">
  <strong>{tr("请选择本地引擎")}</strong>
  <Choice engines label={tr("引擎")} options={[[ '',tr("待选择引擎")],...db.engines.map(e=>[e,labels[e]||e])]} onChange={engine=>{
   if(!engine)return
   const provider=db.providers.find(p=>p.id===a.providerId)
   const keep=provider?.hasApiKey&&db.protocols[engine]?.includes(provider.protocol)
   change({engine,hasApiKey:false,providerId:keep?a.providerId:'',model:keep?a.model:''})
  }}/>
  {a.baseUrl&&<small>{a.baseUrl} · {a.model} · {tr("请在模型服务商中重新配置地址和密钥。")}</small>}
 </section>
 const modelOption=list.find(o=>o.id==='model')
 const chooseModel=model=>{if(model!==a.model)change({model,imageModel:''})}
 const engineField=(
 <div className="field">{tr("引擎")}<Choice engines label={tr("引擎")} value={a.engine} options={db.engines.map(e=>[e,(labels[e]||e)+(unavailable(db.engineStatus?.[e])?tr(" · 不可用"):'')])} onChange={engine=>change({engine,providerId:'',modelDirect:false,hasApiKey:false,imageModel:'',model:'',reasoning_effort:'',collaboration_mode:'',apiKey:'',clearApiKey:false})}/></div>
 )
 return <section className="runtime">
 <strong>{tr("运行配置")}</strong>
 <ProviderPicker a={a} change={change} db={db} engineField={engineField} chooseModel={chooseModel}/>
 {!a.providerId&&<>
  <ModelPicker engine={a.engine} value={a.model} items={modelOption?.options||[]} current={modelOption?.currentValue}
   busy={busy} error={!modelOption?.options.length?status:undefined} refresh={()=>refresh(rev+1)} disabled={missing} onChange={chooseModel}/>
  {!missing&&<small role="status">{status}</small>}
  {status.includes(tr("CLI 登录"))&&info&&<InstallCommand text={info.login}/>}
 </>}
 {missing&&<InstallHelp engine={a.engine} info={info} recheck={recheck}/>}
 {!a.providerId&&['reasoning_effort','collaboration_mode'].map(k=>{
  const title=k==='reasoning_effort'?tr("推理强度"):tr("协作模式")
  return (a[k]||list.some(o=>o.id===k))?<div key={k} className="field">{title}<Choice label={title} value={a[k]} options={choices(k)} onChange={v=>change({[k]:v})}/></div>:null
 })}
 </section>
}

function DeepSeekKey({a,change}){
 const [busy,setBusy]=useState(false),[result,setResult]=useState(null)
 async function check(){
  setBusy(true);setResult(null)
  try{
   const {count}=await api('/api/studio/dsh/test',{agentId:a.agentId,apiKey:a.apiKey,clearApiKey:a.clearApiKey},AbortSignal.timeout(15000))
   setResult({draft:a,text:tr("验证通过 · 可查询 ")+count+tr(" 个模型")})
  }catch(e){setResult({draft:a,failed:true,text:e.message})}
  finally{setBusy(false)}
 }
 return <section className="runtime">
 <div className="row"><strong><KeyRound size={14}/> DeepSeek API Key</strong>
 {a.hasApiKey&&<button type="button" className="link" onClick={()=>change({apiKey:'',clearApiKey:!a.clearApiKey})}>{a.clearApiKey?tr("撤销移除"):tr("移除已存密钥")}</button>}</div>
 <input type="password" aria-label="DeepSeek API Key" autoComplete="new-password" spellCheck={false} maxLength={512} value={a.apiKey||''}
  placeholder={a.clearApiKey?tr("保存后移除，恢复默认"):a.hasApiKey?tr("已配置 · 留空保留，输入新值替换"):tr("可选 · 留空沿用服务或 CLI 默认凭证")}
  onChange={e=>change({apiKey:e.target.value,clearApiKey:false})}/>
 <div className="row"><small>{tr("密钥在本机加密保存。测试只向 DeepSeek 官方查询模型列表。")}</small>
 <button type="button" disabled={busy} onClick={check}>{busy?tr("验证中…"):tr("测试密钥")}</button></div>
 {result?.draft===a&&<div className="probeResult" role={result.failed?'alert':'status'}>{result.text}</div>}
 </section>
}

function McpSettings({a,change,db,input}){
 const [testing,setTesting]=useState(false),[result,setResult]=useState(null)
 const auth=a.authType||'none'
 let insecure=false
 try{
  const url=new URL(a.url)
  insecure=url.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname)
 }catch{}
 async function test(){
  setTesting(true);setResult(null)
  try{
   const {count}=await api('/api/studio/mcp/test',a,AbortSignal.timeout(16000))
   setResult({draft:a,text:tr("连接成功 · 发现 ")+count+tr(" 个工具")})
  }catch(e){setResult({draft:a,failed:true,text:e.name==='TimeoutError'?tr("连接超时"):e.message})}
  finally{setTesting(false)}
 }
 return <>
 <div className="field">{tr("接入方式")}<Choice value={a.commandId} onChange={commandId=>change({commandId,credential:''})} label={tr("接入方式")} options={[[ '', 'HTTP'],...db.commands.map(c=>[c,tr("本地命令 · ")+c])]}/></div>
 {!a.commandId?<><label>{tr("HTTP 服务地址")}<input required maxLength={2048} value={a.url} onChange={e=>change({url:e.target.value,dshDirect:false,allowInsecure:false})}/></label>
 <div className="field"><div className="row">{tr("DSH 直连此服务")}<Switch.Root type="button" className="switch" checked={!!a.dshDirect} onCheckedChange={dshDirect=>change({dshDirect})} aria-label={tr("DSH 直连此服务")}><Switch.Thumb/></Switch.Root></div>
 <small>{tr("仅在 DSH 子进程中将此主机和端口加入 NO_PROXY。测试连接使用管理台的网络环境。")}</small></div>
 <section className="runtime">
 <div className="row"><strong><KeyRound size={14}/> {tr("访问凭证")}</strong>{a.hasCredential&&auth!=='none'&&<small>{tr("已保存 · 留空保留")}</small>}</div>
 <Choice label={tr("认证方式")} value={auth} options={[['none',tr("无需认证")],['bearer','Bearer Token'],['header',tr("自定义请求头 · API Key")]]} onChange={authType=>change({authType,credential:'',headerName:'X-API-Key',allowInsecure:false})}/>
 {auth==='header'&&input('headerName',tr("请求头名称"),63,true)}
 {auth!=='none'&&<>
 <label>{auth==='bearer'?'Token':tr("请求头值")}<input type="password" autoComplete="new-password" spellCheck={false} required={!a.hasCredential} maxLength={8192} placeholder={a.hasCredential?tr("输入新值可替换，切换为无需认证可删除"):auth==='bearer'?tr("只填写 Token，无需 Bearer 前缀"):tr("输入 API Key")} value={a.credential||''} onChange={e=>change({credential:e.target.value})}/></label>
 <small>{tr("凭证在本地加密保存。更换地址或认证头需重新输入。仅授权可信引擎。")}</small>
 {insecure&&<label className="insecure"><input type="checkbox" checked={!!a.allowInsecure} onChange={e=>change({allowInsecure:e.target.checked})}/>{tr("确认通过 HTTP 明文发送凭证，建议改用 HTTPS")}</label>}
 </>}
 </section></>:<small>{tr("本地命令和环境变量由 .agent-studio/commands.json 管理。测试会启动所选命令。")}</small>}
 <div className="row"><button type="button" disabled={testing||(!a.commandId&&!a.url)} onClick={test}><Plug/>{testing?tr("正在测试…"):tr("测试连接")}</button>
 <small>{tr("仅握手并查询工具，不执行工具。")}</small></div>
 {result?.draft===a&&<div className="probeResult" role={result.failed?'alert':'status'}>{result.text}</div>}
 <small>{tr("名称仅支持英文、数字、短横线或下划线。请只连接可信服务。")}</small>
 </>
}

export function Editor({initialFile,recheck,kind,title,record,db,close,saved}){
 const [a,set]=useState({...(kind==='providers'?{protocol:'chat'}:{}),name:'',cwd:'',description:'',engine:'codex',icon:'bot',enabled:true,skills:[],mcp:[],model:'',url:'',content:'',prompt:'',...record})
 const [error,fail]=useState(''),[busy,wait]=useState(false)
 const change=part=>set(prev=>({...prev,...part}))
 const id=a.agentId||a.id
 const path='/api/studio/'+kind+(id?'/'+id:'')
 async function execute(fn){
  wait(true);fail('')
  try{await fn()}catch(e){fail(e.message)}finally{wait(false)}
 }
 const input=(key,label,max,required=false)=> <label>{label}<input required={required} maxLength={max} value={a[key]} onChange={e=>change({[key]:e.target.value})}/></label>
 const [dragging,drag]=useState(false)
 const upload=async f=>{
  if(!f)return
  if(kind==='agents')return change({icon:await crop(f)})
  if(f.size>8388608)throw Error(tr("请选择不超过 8 MiB 的文件"))
  if(/\.(zip|skill)$/i.test(f.name)){
   const result=await api('/api/studio/skills/preview',f)
   change({name:a.name||result.name||f.name.replace(/\.[^.]+$/,'').slice(0,64),content:result.content,
    packageToken:result.token,bundle:{files:result.files,description:result.description},detachBundle:false})
  }else if(/\.md$/i.test(f.name)){
   const content=await f.text()
   if(content.length>64000)throw Error(tr("正文超过 64000 字符"))
   change({content})
  }else throw Error(tr("请选择 .zip、.skill 或 .md 文件"))
 }
 useEffect(()=>{if(initialFile)execute(()=>upload(initialFile))},[initialFile])
 const chooseFile=e=>{
  const f=e.target.files[0]
  e.target.value=''
  if(f&&!busy)execute(()=>upload(f))
 }
 const file=<label className="file"><Upload/>{tr("上传")}<input type="file" disabled={busy} accept="image/jpeg,image/png,image/webp" onChange={chooseFile}/></label>
 return <Modal title={id?tr("编辑")+" "+title:newLabel(title)} close={close} kind="editor">
 <form onSubmit={e=>{
  e.preventDefault()
  if(busy)return
  if(kind==='agents'&&a.providerId&&!a.model.trim()){
   const picker=e.currentTarget.querySelector('.model-trigger')
   if(picker){picker.focus();picker.click();return}
  }
  execute(async()=>saved(await api(path,a)))
 }}>
 <div className="fields">
 {kind==='agents'?<>
 <div className="identity"><Avatar id={a.icon}/>{input('name',tr("Agent 名称"),64,true)}</div>
 <div className="presets">{Object.entries(icons).map(([v,[,name]])=><button key={v} type="button" title={name} aria-label={name} aria-pressed={a.icon===v} onClick={()=>change({icon:v})}><Avatar id={v}/></button>)}{file}</div>
 {input('description',tr("简介"),200)}
 <Runtime recheck={recheck} key={a.engine} a={a} change={change} db={db}/>
 <div className="field">
  <div className="row"><label htmlFor="cwd">{tr("工作目录")}</label>{a.cwd&&<button type="button" className="link" onClick={()=>change({cwd:''})}>{tr("恢复默认")}</button>}</div>
  <div className="row cwd"><input id="cwd" value={a.cwd} maxLength={4096} spellCheck={false} onChange={e=>change({cwd:e.target.value})} placeholder={db.defaultDirs?.[a.engine]||tr("默认工作目录")}/>
  {db.canPickDirectory&&<button type="button" disabled={busy} onClick={()=>execute(async()=>{
    const {cwd}=await api('/api/studio/pick-directory',{})
    if(cwd)change({cwd})
  })}><FolderOpen/>{tr("选择文件夹")}</button>}</div>
  <small>{tr("留空沿用默认目录。请输入可信项目的绝对路径，也支持 ~/。")}</small>
 </div>
 {!a.providerId&&a.engine==='dsh'&&['deepseek-v4-pro','deepseek-v4-flash'].includes(a.model)&&<div className="field">
  <div className="row">{tr("含图消息使用 DeepSeek Flash")}
   <Switch.Root type="button" className="switch" checked={a.imageModel==='deepseek-flash'} onCheckedChange={v=>change({imageModel:v?'deepseek-flash':''})} aria-label={tr("含图消息使用 DeepSeek Flash")}><Switch.Thumb/></Switch.Root>
  </div>
  <small>{tr("当前模型仅支持文本。开启后，管理台和 API 中含图片的整轮消息将使用 deepseek-flash，纯文字继续使用")} {a.model}{tr("。需要账号支持该模型。")}</small>
 </div>}
 {!a.providerId&&a.engine==='dsh'&&<DeepSeekKey a={a} change={change}/>}
 <label>{tr("提示词")}<textarea rows="4" maxLength={32000} value={a.prompt} onChange={e=>change({prompt:e.target.value})} placeholder={tr("描述角色、工作步骤和输出要求")}/></label>
 {a.engine==='piagent'&&<small>{tr("当前 Pi 适配器不转发 MCP，请在 Pi 中单独配置。")}</small>}
 {(a.engine==='piagent'&&!a.mcp.length?['skills']:['skills','mcp']).map(k=><div key={k} className="field">{k==='skills'?'Skills':tr("MCP 服务")}
 <div className="tags">{db[k].length?db[k].map(x=><button key={x.id} type="button" aria-pressed={a[k].includes(x.id)} onClick={()=>change({[k]:a[k].includes(x.id)?a[k].filter(v=>v!==x.id):[...a[k],x.id]})}>{a[k].includes(x.id)&&<Check/>}{x.name}</button>):<small>{tr("还未添加资源，可在侧栏中创建。")}</small>}</div></div>)}
 <div className="field">{tr("并发限制")}
  <Choice label={tr("并发限制")} value={a.maxConcurrency==null?'none':'custom'}
   options={[['none',tr("不限并发")],['custom',tr("自定义并发数")]]}
   onChange={v=>change({maxConcurrency:v==='none'?null:1})}/>
  {a.maxConcurrency!=null&&<label>{tr("最大并发数")}<input name="maxConcurrency" type="number" inputMode="numeric" min="1" step="1" required
   value={a.maxConcurrency} onChange={e=>change({maxConcurrency:e.target.value===''?'':e.target.valueAsNumber})}/></label>}
  <small>{a.maxConcurrency==null?tr("每个新会话会启动独立进程，请根据本机资源选择。"):tr("管理台和所有密钥共享名额，等待授权计入并发，空闲会话不计入。超限返回 429。")}{db.sessionLimit!=null&&tr(" 服务全局会话上限为 ")+db.sessionLimit+'。'}</small>
 </div>
 <div className="row">{tr("允许通过 ID 调用")}<Switch.Root type="button" className="switch" checked={a.enabled} onCheckedChange={enabled=>change({enabled})} aria-label={tr("允许调用")}><Switch.Thumb/></Switch.Root></div>
 <small>{tr("提示词和 Skill 正文会随每轮消息发送。仅调整并发数会保留会话，修改其他配置后旧会话将结束。")}</small>
 </>:<>
 {kind==='skills'&&<>
 <label className={'skill-drop'+(dragging?' active':'')} onDragOver={e=>{e.preventDefault();drag(true)}} onDragLeave={()=>drag(false)}
  onDrop={e=>{e.preventDefault();drag(false);if(!busy)execute(()=>upload(e.dataTransfer.files[0]))}}>
  <PackageOpen size={24}/><strong>{busy?tr("正在处理…"):a.bundle?tr("点击或拖入新的 Skill 包替换"):tr("点击选择或拖入 Skill 包")}</strong>
  <small>{tr("ZIP / .skill · 最多 8 MiB · 支持单独导入 Markdown")}</small>
  <input type="file" aria-label={tr("选择 Skill 文件")} disabled={busy} accept=".zip,.skill,.md" onChange={chooseFile}/>
 </label>
 <div className="row"><small>{tr("每包一个 SKILL.md，解压后最多 200 个文件、16 MiB。")}</small><a className="skill-example" href="/skill-example.zip" download>{tr("下载示例包")}</a></div>
 {a.bundle?<section className="runtime skill-files">
  <div className="row"><strong>{a.packageToken?tr("待保存"):tr("已保存")} · {a.bundle.files.length} {tr("个文件")}</strong>
  <button type="button" className="link" disabled={busy} onClick={()=>change({bundle:null,packageToken:null,detachBundle:true})}>{tr("仅保留正文")}</button></div>
  {a.bundle.description&&<small>{a.bundle.description}</small>}
  <ul>{a.bundle.files.map(path=><li key={path}>{path}</li>)}</ul>
  <small>{tr("导入时不会运行脚本。请确认来源可信后再绑定 Agent。")}</small>
 </section>:<small>{a.detachBundle?tr("保存后会移除原包的配套文件。"):tr("references、scripts 和 assets 等目录与 SKILL.md 放在同一级。")}</small>}
 </>}
 {input('name',tr("名称"),64,true)}
 {kind==='providers'?<ProviderForm a={a} change={change} db={db}/>:kind==='skills'?<><label>{tr("Skill 正文")}<textarea rows={a.bundle?7:12} required maxLength={64000} value={a.content} onChange={e=>change({content:e.target.value})}/></label></>:<>
 <McpSettings a={a} change={change} db={db} input={input}/></>}
 <small>{tr("更新后会重置关联会话。")}</small></>}
 </div>
 {error&&<div role="alert">{error}</div>}
 <div className="actions"> <button type="button" onClick={close}>{tr("取消")}</button><button className="primary" disabled={busy}>{busy?tr("处理中…"):tr("保存")}</button></div>
 </form></Modal>
}
