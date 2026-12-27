import {identifyTool,toolPreview,label} from './tool-preview.js'
export {label}
function summary(content){
 if(!Array.isArray(content))return
 let files=0,chars=0,blocks=0
 for(const block of content){
  if(block?.type==='diff')files++
  else if(block?.type==='content'&&typeof block.content?.text==='string')chars+=block.content.text.length
  else blocks++
 }
 return [files&&files+' 处变更',chars&&chars+' 字符输出',blocks&&blocks+' 个结果块'].filter(Boolean).join(' · ')||undefined
}

export function timeline(emit,{pi=false,details=false,textOffset}={}){
 const previews=new WeakMap()
 const items=[],calls=new Map()
 let thinking,plan
 function publish(name,value,step){
  if(step&&step.index===undefined){
   if(items.length<100){
    if(textOffset)step.textOffset=textOffset()
    step.index=items.length
    items.push(step)
   }else step=undefined
  }
  if(step&&previews.has(step))step={...step,parameters:previews.get(step)}
  emit('CUSTOM',{name:'acp.'+name,value:{...value,step}})
 }
 function endThinking(){
  if(!thinking)return
  thinking.end=Date.now()
  publish('thinking',{status:'completed'},thinking)
  thinking=undefined
 }
 function update(update){
  const {sessionUpdate:name,toolCallId,title,status,kind,entries,content,permission}=update
  const start=Date.now()
  if(name==='thinking'){
   if(!thinking){
    thinking={type:'thinking',start}
    publish(name,{status:'in_progress'},thinking)
   }
   return
  }
  endThinking()
  if(name==='plan'){
   if(!Array.isArray(entries))return
   plan??={type:'plan',start}
   plan.entries=entries.slice(0,30).map(e=>({content:label(e?.content),status:['pending','in_progress','completed'].includes(e?.status)?e.status:'pending',priority:['low','medium','high'].includes(e?.priority)?e.priority:undefined})).filter(e=>e.content)
   publish(name,{entries:plan.entries},plan)
   return
  }
  const id=typeof toolCallId==='string'?toolCallId:undefined
  const tool=calls.get(id)??{type:'tool',start,status:'pending'}
  if(id&&items.length<100)calls.set(id,tool)
  if(typeof kind==='string')tool.kind=['read','edit','delete','move','search','execute','think','fetch','switch_mode','other'].includes(kind)?kind:'other'
  const effective={...update,kind:tool.kind}
  const nameHint=identifyTool(effective,pi)
  if(nameHint&&(!tool.toolName||nameHint!==title))tool.toolName=nameHint
  if(details){
   const rows=toolPreview(effective,pi)
   if(rows.length){
    const merged=new Map(previews.get(tool))
    for(const [key,value] of rows)if(merged.has(key)||merged.size<12)merged.set(key,value)
    previews.set(tool,[...merged])
   }
  }
  const exit=update._meta?.terminal_exit?.exit_code
  if(Number.isInteger(exit))tool.exitCode=exit
  const safeTitle=pi&&tool.kind==='execute'?undefined:label(title)
  if(safeTitle)tool.title=safeTitle
  tool.summary=summary(content)??tool.summary
  if(permission){
   tool.permission=permission.state
   if(permission.state==='waiting')tool.status='pending'
   if(permission.state==='allowed')tool.status='in_progress'
  }
  if(name==='permission_denied')tool.status='denied'
  else if(!tool.end&&['pending','in_progress','completed','failed','cancelled'].includes(status))tool.status=status
  if(!['pending','in_progress'].includes(tool.status))tool.end??=start
  publish(name,{toolCallId:id,title:tool.title??label(title),status,kind:tool.kind,permission},tool)
 }
 return {items,update,endThinking}
}
