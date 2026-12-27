import {timeline} from './activity.js'
import { randomUUID } from 'node:crypto'

export function stream(res, threadId, runId, source, options) {
  res.writeHead(200, {'Content-Type':'text/event-stream; charset=utf-8',
    'Cache-Control':'no-cache, no-transform', 'X-Accel-Buffering':'no'})
  let messageId, paused=false
  function emit(type, fields) {
    const permission=fields.value?.permission
    if(options?.requests&&permission?.requestId){
      if(permission.state==='waiting'){
        const {title,kind,step}=fields.value
        options.requests.set(permission.requestId,{...permission,title,kind,step})
      }else options.requests.delete(permission.requestId)
    }
    if (res.destroyed) return
    const ready=res.write('data: ' + JSON.stringify({type, timestamp:Date.now(), ...fields}) + '\n\n')
    if (!ready && source && !paused) {
      paused=true
      source.pause()
      const resume=()=>{
        res.off('drain',resume)
        res.off('close',resume)
        paused=false
        source.resume()
      }
      res.once('drain',resume)
      res.once('close',resume)
    }
  }
  function endText() {
    if (messageId) emit('TEXT_MESSAGE_END', {messageId})
    messageId = undefined
  }
  emit('RUN_STARTED', {threadId, runId})
  const activity=timeline(emit,options)
  return {
    items:activity.items,
    context(value){emit('CUSTOM',{name:'acp.context_usage',value})},
    permissionMode(value){emit('CUSTOM',{name:'acp.permission_mode',value})},
    permission(update){
      endText()
      activity.update(update)
    },
    update(update) {
      const {sessionUpdate,content}=update
      if(sessionUpdate==='studio_model_retry'&&[1,2].includes(update.attempt)){
        emit('CUSTOM',{name:'acp.model_retry',value:{attempt:update.attempt}})
        return
      }
      if(sessionUpdate==='agent_thought_chunk'){
        endText()
        activity.update({sessionUpdate:'thinking'})
        return
      }
      if (sessionUpdate === 'agent_message_chunk' && content?.type === 'text' && content.text) {
        activity.endThinking()
        if (!messageId) {
          messageId = randomUUID()
          emit('TEXT_MESSAGE_START', {messageId, role:'assistant'})
        }
        emit('TEXT_MESSAGE_CONTENT', {messageId, delta:content.text})
      } else if (['tool_call','tool_call_update','plan','permission_denied'].includes(sessionUpdate)) {
        endText()
        activity.update({...update,permission:undefined})
      }
    },
    finish(result, error, usage, sessionUsage) {
      activity.endThinking()
      endText()
      if (error) emit('RUN_ERROR', {message:error.message,usage,sessionUsage})
      else emit('RUN_FINISHED', {threadId,runId,result:{stopReason:result.stopReason,usage,sessionUsage}})
      if(!res.destroyed)res.end()
    }
  }
}
