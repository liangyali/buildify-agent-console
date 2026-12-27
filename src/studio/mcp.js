import {proxyEndpoint} from '../runtime/proxy.js'

export function visibleMcp({sealed,...row}){
 return {...row,hasCredential:!!sealed}
}

function binding(s){
 return Buffer.from(JSON.stringify([s.id,s.url,s.authType,s.headerName]))
}

export function mcpStore(store,commands){
 function parse(body,previous,id,testing=false){
  if(body.commandId){
   if(typeof body.commandId!=='string'||!Object.hasOwn(commands,body.commandId))throw Error('请先在本地配置命令')
   return {commandId:body.commandId}
  }
  if(typeof body.url!=='string'||body.url.length>2048||!URL.canParse(body.url))throw Error('请填写有效的 MCP 地址')
  const url=new URL(body.url)
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw Error('请输入不含凭据、查询参数或片段的 HTTP(S) 地址')
  const authType=body.authType??previous?.authType??'none'
  const row={url:url.href,authType}
  if(body.dshDirect===true || (body.dshDirect===undefined && previous?.dshDirect && previous.url===row.url)){
   proxyEndpoint(row.url)
   row.dshDirect=true
  }
  if(authType==='none')return row
  if(!['bearer','header'].includes(authType))throw Error('不支持的认证方式')
  if(url.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname)){
   if(body.allowInsecure!==true)throw Error('远程 HTTP 会明文发送凭证，请改用 HTTPS 或确认风险')
   row.allowInsecure=true
  }
  const headerName=authType==='bearer'?'Authorization':body.headerName
  if(typeof headerName!=='string'||!/^[a-zA-Z][a-zA-Z0-9_-]{0,62}$/.test(headerName)||
    /^(host$|connection$|content-|transfer-|cookie$|proxy-|upgrade$|te$|trailer$|expect$|sec-|origin$|accept$|mcp-)/i.test(headerName))
   throw Error('请使用有效的认证请求头名称，例如 X-API-Key')
  row.headerName=headerName
  const context=binding({...row,id})
  if(body.credential==null||body.credential===''){
   if(!previous?.sealed||!binding(previous).equals(context))throw Error('请填写凭证，地址或认证方式变化后需重新输入')
   row.sealed=previous.sealed
  }else{
   if(typeof body.credential!=='string'||!/^[\x20-\x7e]{1,8192}$/.test(body.credential)||!body.credential.trim())throw Error('凭证格式无效')
   if(testing)return row
   row.sealed=store.seal(body.credential.trim(),context)
  }
  return row
 }
 function runtime(s,draft){
  if(s.commandId){
   if(!Object.hasOwn(commands,s.commandId))throw Error('MCP command unavailable')
   const {command,args=[],env=[]}=commands[s.commandId]
   return {name:s.name,command,args,env}
  }
  const headers=[]
  if(s.authType && s.authType!=='none'){
   const value=draft?.trim()||store.open(s.sealed,binding(s))
   headers.push({name:s.headerName,value:s.authType==='bearer'?'Bearer '+value:value})
  }
  return {type:'http',name:s.name,url:s.url,headers}
 }
 return {parse,runtime}
}
