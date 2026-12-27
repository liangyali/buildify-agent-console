// Count prompt results or individually committed model calls. ACP usage_update is a context snapshot, not a delta.
export const counters=['totalTokens','inputTokens','outputTokens','cachedReadTokens','cachedWriteTokens','thoughtTokens']
const valid=n=>Number.isSafeInteger(n)&&n>=0
export function contextUsage(update){
 if(update?.sessionUpdate==='usage_update'&&valid(update.used)&&valid(update.size)&&update.size>0)
  return {used:update.used,size:update.size}
}
export function promptUsage(result,context){
 const source=result?.usage??result?._meta?.quota?.token_count??result?._meta?.usage
 const usage={}
 const aliases={
  inputTokens:source?.prompt_tokens,outputTokens:source?.completion_tokens,
  cachedReadTokens:source?.cachedInputTokens??source?.cacheReadTokens??source?.prompt_cache_hit_tokens??source?.prompt_tokens_details?.cached_tokens??source?.cache_read_input_tokens,
  cachedWriteTokens:source?.cacheWriteTokens??source?.cache_creation_input_tokens,
  thoughtTokens:source?.reasoningOutputTokens??source?.completion_tokens_details?.reasoning_tokens
 }
 for(const key of counters){
  const snake=key.replace(/[A-Z]/g,c=>'_'+c.toLowerCase())
  const n=source?.[key]??source?.[snake]??aliases[key]
  if(valid(n))usage[key]=n
 }
 if(context)usage.context=context
 return Object.keys(usage).length?usage:undefined
}
export function accumulate(previous,usage){
 const next={turns:(previous?.turns??0)+1,reportedTurns:(previous?.reportedTurns??0)+Number(usage?.totalTokens!=null)}
 for(const key of counters){
  if(previous?.[key]!=null||usage?.[key]!=null)next[key]=(previous?.[key]??0)+(usage?.[key]??0)
 }
 return next
}

// A prompt can span several model calls separated by tools. Never add
// the prompt summary to its own individual calls.
export function turnMeter(){
 let calls,context
 return {
  update(event){
   const snapshot=contextUsage(event)
   if(snapshot)context=snapshot
   if(event.sessionUpdate==='studio_usage'){
    const usage=promptUsage(event)
    if(usage)calls=accumulate(calls,usage)
   }
   return snapshot
  },
  finish(result){
   const summary=promptUsage(result,context)
   if(!calls||calls.reportedTurns!==calls.turns&&summary?.totalTokens!=null)return summary
   const {turns,reportedTurns,...usage}=calls
   if(turns!==reportedTurns)delete usage.totalTokens
   if(context)usage.context=context
   return usage
  }
 }
}
