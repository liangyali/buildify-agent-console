import './providers.css'
import {ModelPicker} from '../agents/model-picker.jsx'
import * as Switch from '@radix-ui/react-switch'
import React,{useEffect,useRef,useState} from 'react'
import {tr} from '../../i18n/index.js'
import {Choice,api,labels} from '../../shared/common.jsx'
import {RefreshCw} from 'lucide-react'

export const protocolNames={
  chat:'OpenAI Chat Completions',responses:'OpenAI Responses',
  anthropic:'Anthropic Messages',gemini:'Gemini API',deepseek:'DeepSeek API'
}
export const protocolShort={
  chat:'Chat',responses:'Responses',anthropic:'Anthropic',gemini:'Gemini',deepseek:'DeepSeek'
}
const engineNotes={
  codex:()=>tr("Codex 只支持 Responses 接口。选择 Chat Completions 服务商时，管理台会在本机转换协议，工具调用和流式输出照常可用。"),
  qoder:()=>tr("绑定第三方服务商需要 Qoder CLI 1.2 或更高版本，并使用已登录、支持自定义模型的个人账号。服务账号无法使用自定义模型。"),
  workbuddy:()=>tr("通过会话独立的 CodeBuddy 配置注入第三方模型，无需改写本机 models.json。"),
  grok:()=>tr("通过会话独立的 Grok 配置注入第三方模型。需已安装 Grok Build CLI。"),
  trae:()=>tr("通过会话独立的 TRAE 配置注入第三方模型，自定义模型可不依赖 TRAE 账号登录。"),
  cursor:()=>tr("使用Cursor CLI 登录账号提供的模型，暂不注入自定义地址。")
}

export function ProtocolChips({ids}){
  if(!ids?.length)return null
  return <div className="protocol-chips">{ids.map(id=><span key={id} title={protocolNames[id]}>{protocolShort[id]||id}</span>)}</div>
}

export function ProviderHint({engine,db,compact=false}){
  const supported=db.protocols?.[engine]||[]
  const note=engineNotes[engine]?.()
  return <div className="provider-hint">
    {!compact&&(supported.length?<ProtocolChips ids={supported}/>:note&&<small>{note}</small>)}
    {supported.length>0&&note&&<small>{note}</small>}
  </div>
}

function useProviderModels(settings){
  const [models,setModels]=useState([])
  const [error,fail]=useState('')
  const [busy,wait]=useState(false)
  const {baseUrl,protocol,apiKey,id,clearApiKey}=settings
  const current=useRef()
  useEffect(()=>{
    setModels([]);fail('');wait(false)
    return ()=>current.current?.abort()
  },[baseUrl,protocol,apiKey,id,clearApiKey])
  async function load(){
    current.current?.abort()
    const controller=current.current=new AbortController()
    wait(true);fail('')
    try{
      const data=await api('/api/studio/providers/models',{baseUrl,protocol,apiKey,id,clearApiKey},controller.signal)
      if(!controller.signal.aborted)setModels(data.models)
    }catch(e){if(!controller.signal.aborted)fail(e.message)}
    finally{if(!controller.signal.aborted)wait(false)}
  }
  return {models,error,busy,load}
}

function ModelList({settings}){
  const {models,error,busy,load}=useProviderModels(settings)
  return <>
    <div className="row"><small>{models.length?models.length+tr(" 个模型"):tr("查询列表不会发送对话。")}</small>
      <button type="button" className="link" disabled={!settings.baseUrl||busy} onClick={load}>
        <RefreshCw className={busy?'spin':''}/>{tr("获取模型")}
      </button>
    </div>
    {models.length>0&&<select aria-label={tr("可用模型")} defaultValue="">
      <option disabled value="">{tr("可用模型")}</option>
      {models.map(m=><option key={m} value={m}>{m}</option>)}
    </select>}
    {error&&<small role="alert">{error}</small>}
  </>
}

export function ProviderForm({a,change,db}){
  const linked=db.agents.some(x=>x.providerId&&x.providerId===a.id)
  const protocol=a.protocol||'chat'
  const engines=Object.entries(db.protocols).filter(([,v])=>v.includes(protocol)).map(([id])=>labels[id])
  return <section className="provider-settings">
    <strong>{tr("接口协议")}</strong>
    <Choice label={tr("接口协议")} value={protocol} options={Object.entries(protocolNames)} disabled={linked}
      onChange={protocol=>change({protocol,apiKey:'',baseUrl:''})}/>
    <div className="provider-engines"><small>{tr("适用引擎")}</small><div className="engine-chips">{engines.map(name=><span key={name}>{name}</span>)}</div></div>
    <label>Base URL<input type="url" required disabled={linked} maxLength={2048} value={a.baseUrl||''}
      placeholder={['gemini','anthropic','deepseek'].includes(protocol)?'https://api.example.com':'https://api.example.com/v1'}
      onChange={e=>change({baseUrl:e.target.value})}/></label>
    {['anthropic','gemini'].includes(protocol)&&<small>{tr("填写服务根地址，不含 /v1 或 /v1beta。")}</small>}
    <small>{linked?tr("请先解除 Agent 关联，再修改协议或地址。"):tr("填写服务商提供的完整 API 前缀，也支持本机地址。")}</small>
    <label>API Key<input type="password" autoComplete="new-password" maxLength={2048} value={a.apiKey||''}
      placeholder={a.hasApiKey&&!a.clearApiKey?tr("已配置 · 留空保留，输入新值替换"):tr("绑定本地引擎需要服务商密钥")}
      onChange={e=>change({apiKey:e.target.value,clearApiKey:false})}/></label>
    {a.hasApiKey&&<button type="button" className="link" onClick={()=>change({apiKey:'',clearApiKey:!a.clearApiKey})}>
      {a.clearApiKey?tr("撤销移除"):tr("移除已存密钥")}
    </button>}
    <small>{tr("密钥在本机加密保存，更改服务地址后请重新填写。")}</small>
    <ModelList settings={{...a,protocol}}/>
  </section>
}

function ProviderModel({provider,a,chooseModel}){
  const {models,error,busy,load}=useProviderModels(provider)
  return <>
    <ModelPicker provider={provider} engine={a.engine} value={a.model} items={models.map(value=>({value}))}
      refresh={load} busy={busy} error={error} onChange={chooseModel}/>
    {error&&<small role="alert">{error}</small>}
  </>
}

export function ProviderPicker({a,change,db,engineField,chooseModel}){
  const supported=db.protocols?.[a.engine]||[]
  const [providers,refresh]=useState(db.providers||[])
  useEffect(()=>{
    const reload=()=>api('/api/studio/providers').then(data=>refresh(data.providers)).catch(()=>{})
    window.addEventListener('focus',reload)
    return ()=>window.removeEventListener('focus',reload)
  },[])
  const options=providers.filter(p=>supported.includes(p.protocol)&&p.hasApiKey)
  const selected=options.find(p=>p.id===a.providerId)
  if(!supported.length)return <>{engineField}<ProviderHint engine={a.engine} db={db}/></>
  return <>
    <div className="split">
      {engineField}
      <div className="field">
       <div className="row">{tr("模型服务商")}
        <a href="#/providers" target="_blank" rel="noopener noreferrer">{tr("管理服务商")} ↗</a></div>
       <Choice label={tr("模型服务商")} value={a.providerId||''}
        options={[[ '',tr("沿用引擎默认")],...options.map(p=>[p.id,p.name+' · '+protocolNames[p.protocol]])]}
        onChange={providerId=>change({providerId,modelDirect:false,model:'',imageModel:'',apiKey:'',clearApiKey:false,reasoning_effort:'',collaboration_mode:''})}/>
      </div>
    </div>
    {a.providerId&&!selected&&<small role="alert">{tr("服务商配置已更新，请重新选择。")}</small>}
    {!options.length&&<small>{tr("暂无匹配的服务商，请添加对应协议和密钥。")}</small>}
    {a.engine==='qoder'&&!a.providerId&&<ProviderHint engine={a.engine} db={db} compact/>}
    {selected&&<>
      <ProviderModel key={selected.id} provider={selected} a={a} chooseModel={chooseModel}/>
      <small className="provider-origin">{protocolNames[selected.protocol]} · {selected.baseUrl}</small>
      <div className="field">
        <div className="row">{tr("模型请求绕过代理")}
          <Switch.Root type="button" className="switch" checked={!!a.modelDirect} onCheckedChange={modelDirect=>change({modelDirect})} aria-label={tr("模型请求绕过代理")}><Switch.Thumb/></Switch.Root>
        </div>
        <small>{['codex','opencode'].includes(a.engine)?tr("该引擎按主机绕过代理，包含所有端口，也可能匹配子域名。"):tr("仅为当前 Agent 的引擎设置 NO_PROXY。实际生效范围取决于引擎。")}</small>
      </div>
      {a.engine==='dsh'&&selected.protocol!=='deepseek'&&<small>{tr("通过 DSH 内置的多模型插件调用，工具和权限仍由 DSH 处理。")}</small>}
      <ProviderHint engine={a.engine} db={db} compact/>
      <small>{tr("仅选择可信引擎。密钥会传给引擎进程，模型需支持工具调用。")}</small>
    </>}
  </>
}
