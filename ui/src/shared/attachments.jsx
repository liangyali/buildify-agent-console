import {tr} from '../i18n/index.js'
import React,{useEffect,useState,createContext,useContext} from 'react'
import {AttachmentPrimitive as Attachment} from '@assistant-ui/react'
import {FileText,Download,X} from 'lucide-react'
import './attachments.css'

export const UploadedFiles=createContext({})
export const attachments={
 accept:'*',
 async add({file}){
  return {id:crypto.randomUUID(),file,name:file.name,type:file.type?.startsWith('image/')?'image':'document',contentType:file.type,
   status:{type:'requires-action',reason:'composer-send'}}
 },
 async send(item){return {...item,status:{type:'complete'},content:[]}},
 async remove(){}
}
export async function uploadParts(items,text,signal,onUpload){
 if(!items?.length)return text
 if(items.length>6||items.reduce((sum,a)=>sum+a.file.size,0)>8*1024*1024)throw Error(tr("每轮最多 6 个附件，合计不超过 8 MiB"))
 const parts=text.trim()?[{type:'text',text}]:[]
 for(const {file,id} of items){
  const res=await fetch('/api/files',{method:'POST',signal,body:file,headers:{'X-Studio':'1',
   'X-File-Name':encodeURIComponent(file.name),'Content-Type':file.type||'application/octet-stream'}})
  const data=await res.json()
  if(!res.ok)throw Error(tr(data.error||data))
  onUpload(id,data)
  parts.push({type:data.type,fileId:data.fileId})
 }
 return parts
}
export function FileChip({item,draft=false}){
 const uploaded=useContext(UploadedFiles)[item.id]
 const fileId=item.fileId||uploaded?.fileId||(/^file_[a-f0-9-]{36}$/.test(item.id)?item.id:'')
 const [local,setLocal]=useState('')
 const [error,fail]=useState(false)
 const mime=item.mimeType||uploaded?.mimeType||item.contentType||item.file?.type
 const image=/^image\/(png|jpe?g|webp|gif)$/i.test(mime)||(!mime&&/\.(png|jpe?g|webp|gif)$/i.test(item.name))
 const src=image&&(fileId?'/files/'+fileId:local)
 async function load(){
  if(item.file)return item.file
  const res=await fetch('/api/studio/files/'+fileId,{headers:{'X-Studio':'1'}})
  if(!res.ok)throw Error(tr("无法读取附件"))
  return res.blob()
 }
 useEffect(()=>{
  fail(false)
  if(!image||fileId||!item.file)return
  const url=URL.createObjectURL(item.file)
  setLocal(url)
  return ()=>URL.revokeObjectURL(url)
 },[fileId,item.file,image])
 async function download(){
  try{
   const url=URL.createObjectURL(await load())
   const link=document.createElement('a')
   link.href=url;link.download=item.name;link.click()
   setTimeout(()=>URL.revokeObjectURL(url),30000)
  }catch{fail(true)}
 }
 const size=item.size??item.file?.size
 return <span className="file-chip">
  {src&&!error?<a href={src} target="_blank" rel="noreferrer" title={tr("查看原图")}><img alt={item.name} src={src} onError={()=>fail(true)}/></a>:<FileText size={17}/>}
  <span title={item.name}>{item.name}<small>{error?tr("预览失败"):size?Math.ceil(size/1024)+' KB':tr("空文件")}</small></span>
  {draft?<Attachment.Remove type="button" aria-label={tr("移除 ")+item.name}><X size={14}/></Attachment.Remove>:
   <button type="button" onClick={download} aria-label={tr("下载 ")+item.name}><Download size={14}/></button>}
 </span>
}
export function Files({items}){
 return items?.length?<div className="file-chips">{items.map(item=><FileChip key={item.fileId||item.id} item={item}/>)}</div>:null
}
