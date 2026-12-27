import {mcpNetworkHint} from '../../src/bridge/diagnostics.js'
import {Client,StreamableHTTPClientTransport} from '@modelcontextprotocol/client'
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio'
import {cliPath} from '../../src/runtime/engines.js'

export async function probe(config){
 const client=new Client({name:'agent-studio',version:'1.0.0'})
 const signal=AbortSignal.timeout(12000)
 let status,transport,networkHint
 try{
  if(config.type==='http'){
   transport=new StreamableHTTPClientTransport(new URL(config.url),{
    requestInit:{headers:Object.fromEntries(config.headers.map(h=>[h.name,h.value])),redirect:'manual'},
    fetch:async(url,init)=>{
     const response=await fetch(url,{...init,redirect:'manual',signal:init.signal?AbortSignal.any([signal,init.signal]):signal}).catch(error=>{
      if(init.method==='POST')networkHint=mcpNetworkHint(error.cause?.code)
      throw error
     })
     if(init.method==='POST'&&!response.ok)status=response.status
     return response
    }
   })
  }else{
   transport=new StdioClientTransport({command:config.command,args:config.args,stderr:'ignore',
    env:{PATH:cliPath(),...Object.fromEntries(config.env.map(e=>[e.name,e.value]))}})
  }
  await client.connect(transport,{signal,timeout:12000})
  const tools=client.getServerCapabilities()?.tools ? (await client.listTools({},{signal,timeout:12000})).tools : []
  return {ok:true,count:tools.length}
 }catch{
  if(networkHint)throw Error(networkHint)
  if(signal.aborted)throw Error('连接超时，请检查服务状态和网络')
  if(status===401||status===403)throw Error('HTTP '+status+'，请检查凭证和访问权限')
  if(status>=300&&status<400)throw Error('服务返回重定向，请直接填写最终 MCP 地址')
  if(status)throw Error('HTTP '+status+'，请检查 MCP 服务地址和协议')
  throw Error('无法完成 MCP 握手或读取工具列表，请检查服务和接入方式')
 }finally{
  if(transport?.sessionId)await transport.terminateSession().catch(()=>{})
  await client.close().catch(()=>{})
 }
}
