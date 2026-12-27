// Pi loads this extension only for Studio's RPC process.
export function capOutput(payload,provider,limit){
 if(provider!=='openrouter'||!payload||typeof payload!=='object')return
 const keys=['max_tokens','max_completion_tokens','max_output_tokens'].filter(key=>key in payload)
 if(!keys.length)return {...payload,max_tokens:limit}
 const result={...payload}
 for(const key of keys){
  if(result[key]==null||result[key]>limit)result[key]=limit
 }
 return result
}
export default function install(pi){
 const configured=Number(process.env.PI_OPENROUTER_MAX_TOKENS)
 const limit=Number.isSafeInteger(configured)&&configured>0?configured:4096
 pi.on('message_end',({message})=>{
  if(message?.role!=='assistant'||!message.usage||message.stopReason==='error'&&!message.usage.totalTokens)return
  const {input,output,cacheRead,cacheWrite,totalTokens}=message.usage
  const usage={inputTokens:input,outputTokens:output,cachedReadTokens:cacheRead,cachedWriteTokens:cacheWrite,totalTokens}
  for(const key of Object.keys(usage)){
   if(!Number.isSafeInteger(usage[key])||usage[key]<0)delete usage[key]
  }
  if(Object.keys(usage).length)process.stderr.write('studio-usage '+JSON.stringify(usage)+'\n')
 })
 pi.on('before_provider_request',(event,ctx)=>capOutput(event.payload,ctx.model?.provider,limit))
}
