import React,{useEffect,useId,useLayoutEffect,useRef,useState} from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import {Box,Check,ChevronDown,RefreshCw,Search,X} from 'lucide-react'
import {tr} from '../../i18n/index.js'
import {EngineName} from '../../shared/common.jsx'
import './model-picker.css'

function modelName(item){
 return typeof item.name==='string'&&item.name&&item.name.toLowerCase()!==item.value.toLowerCase()?item.name:item.value
}

function ModelOptions({items,value,manual,current,busy,error,select}){
 const [query,search]=useState('')
 const [index,focus]=useState(null)
 const list=useRef(null)
 const id=useId()
 const term=query.trim(),normalized=term.toLowerCase()
 const choices=new Map()
 for(const item of items)choices.set(item.value,item)
 const selected=items.find(m=>m.value===value||m.acpValue===value)
 if(value&&!selected)choices.set(value,{value,retained:true})
 const words=normalized.split(/\s+/)
 const matches=[...choices.values()].filter(m=>{
  const label=(modelName(m)+' '+m.value).toLowerCase()
  return words.every(word=>label.includes(word))
 })
 const count=matches.filter(m=>!m.retained).length
 const active=selected?.value??value
 const rank=m=>normalized?m.value.toLowerCase()===normalized?0:m.value.toLowerCase().startsWith(normalized)?1:2:m.value===active?0:1
 matches.sort((a,b)=>rank(a)-rank(b))
 if(!manual&&!term)matches.unshift({value:'',name:tr("沿用引擎默认"),subtitle:current})
 const custom=manual&&term&&!choices.has(term)
 if(custom&&!matches.length)matches.push({value:term,name:tr("使用自定义模型 ID"),custom:true})
 const initial=term?0:Math.max(0,matches.findIndex(m=>m.value===active))
 const at=Math.min(index??initial,matches.length-1)
 useEffect(()=>{list.current?.children[at]?.scrollIntoView({block:'nearest'})},[at,query])
 function keyDown(e){
  if(e.nativeEvent.isComposing||e.keyCode===229)return
  if(e.key==='Enter'){
   e.preventDefault()
   if(matches[at])select(matches[at].value)
  }else if(['ArrowDown','ArrowUp'].includes(e.key)&&matches.length){
   e.preventDefault()
   focus((at+(e.key==='ArrowDown'?1:-1)+matches.length)%matches.length)
  }
 }
 return <>
  <div className="model-search"><Search size={17}/>
   <input role="combobox" aria-expanded="true" aria-controls={id} aria-autocomplete="list"
    aria-activedescendant={at>=0?id+'-'+at:undefined} aria-label={tr("搜索模型")} autoComplete="off"
    maxLength={512} placeholder={manual?tr("搜索模型或输入完整模型 ID"):tr("搜索模型名称或 ID")}
    value={query} onChange={e=>{search(e.target.value);focus(0)}} onKeyDown={keyDown}/>
  </div>
  <div className="model-feedback" role="status">
   {busy?tr("正在读取模型…"):error?<span role="alert">{error}</span>:count+tr(" 个模型")}
   {custom&&!matches[0]?.custom&&<button type="button" onClick={()=>select(term)}>{tr("使用自定义模型 ID")}</button>}
  </div>
  <div ref={list} id={id} className="model-options" role="listbox" aria-label={tr("可用模型")} aria-busy={busy}>
   {matches.map((item,i)=><div key={item.value} id={id+'-'+i} role="option" aria-selected={item.value===active}
     data-active={at===i} onMouseDown={e=>e.preventDefault()} onClick={()=>select(item.value)}>
    <Box size={16}/>
    <div><span>{modelName(item)}</span>
     {(item.subtitle||item.value&&modelName(item)!==item.value)&&<small>{item.subtitle||item.value}</small>}
    </div>
    {item.retained&&<span className="model-current">{tr("当前选择")}</span>}
    {item.value===active&&<Check size={17}/>}
   </div>)}
  </div>
  {!busy&&!matches.length&&<div className="model-empty">{manual?tr("可直接输入服务商提供的模型 ID"):tr("没有匹配的结果")}</div>}
 </>
}

export function ModelPicker({engine,provider,value,items,current,busy,error,refresh,disabled,onChange}){
 const [open,setOpen]=useState(false)
 // The parent editor can still own Escape while Radix mounts the nested layer.
 useLayoutEffect(()=>{
  if(!open)return
  function escape(event){
   if(event.key!=='Escape'||event.isComposing||event.keyCode===229)return
   event.preventDefault()
   event.stopPropagation()
   setOpen(false)
  }
  window.addEventListener('keydown',escape,true)
  return ()=>window.removeEventListener('keydown',escape,true)
 },[open])
 const selected=items.find(item=>item.value===value||item.acpValue===value)
 const text=selected?modelName(selected):value||(provider?tr("选择模型或输入 ID"):tr("沿用引擎默认"))
 const subtitle=selected&&text!==selected.value?selected.value:!value&&!provider?current:''
 return <div className="field model-field">
  <div className="row">{tr("模型")}
   <button type="button" className="link" disabled={disabled||busy} onClick={refresh}>
    <RefreshCw size={13} className={busy?'spin':''}/>{tr("刷新模型")}
   </button>
  </div>
  <Dialog.Root open={open} onOpenChange={next=>{
    setOpen(next)
    if(next&&provider&&!items.length&&!busy)refresh()
  }}>
   <Dialog.Trigger type="button" disabled={disabled} className="model-trigger" aria-label={tr("模型")} aria-description={value||text} title={value||text}>
    <Box size={17}/><span>{disabled&&!value?tr("请先安装引擎"):text}</span>
    {subtitle&&<small>{subtitle}</small>}<ChevronDown size={16}/>
   </Dialog.Trigger>
   <Dialog.Portal>
    <Dialog.Overlay className="overlay model-shade"/>
    <Dialog.Content className="modal model-dialog" onOpenAutoFocus={e=>{
      e.preventDefault();e.currentTarget.querySelector('input')?.focus()
    }}>
     <div className="model-heading">
      <div><Dialog.Title>{tr("选择模型")}</Dialog.Title>
       <Dialog.Description asChild><div><EngineName name={engine}/>{provider&&<span> / {provider.name}</span>}</div></Dialog.Description>
      </div>
      <button className="square" type="button" disabled={busy} onClick={refresh} aria-label={tr("刷新模型")}><RefreshCw size={16} className={busy?'spin':''}/></button>
      <Dialog.Close type="button" className="square" aria-label={tr("关闭")}><X size={17}/></Dialog.Close>
     </div>
     <ModelOptions items={items} value={value} current={current} manual={!!provider} busy={busy} error={error}
      select={model=>{onChange(model);setOpen(false)}}/>
    </Dialog.Content>
   </Dialog.Portal>
  </Dialog.Root>
 </div>
}
