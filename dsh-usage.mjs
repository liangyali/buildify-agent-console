// DSH's ACP adapter only forwards context occupancy. Send the committed
// model invocation's numeric counters on the same ordered JSON-RPC stream.
export const name='studio-token-usage'
export function apply(ctx){
 ctx.on('session/event',(session,event)=>{
  if(event.type!=='assistant/message'||!event.data?.usage)return
  const {inputTokens,outputTokens,totalTokens,cacheReadTokens,cacheWriteTokens,reasoningTokens}=event.data.usage
  const usage={inputTokens,outputTokens,totalTokens,cachedReadTokens:cacheReadTokens,cachedWriteTokens:cacheWriteTokens,thoughtTokens:reasoningTokens}
  for(const key of Object.keys(usage)){
   if(!Number.isSafeInteger(usage[key])||usage[key]<0)delete usage[key]
  }
  if(!Object.keys(usage).length)return
  const params={sessionId:session.header.id,usage}
  process.stdout.write(JSON.stringify({jsonrpc:'2.0',method:'_studio/usage',params})+'\n')
 })
}
