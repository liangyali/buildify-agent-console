import {randomUUID} from 'node:crypto'
import {label} from './activity.js'

// Request IDs and choices stay in memory. Only the outcome goes into history.
export function permissionQueue(approvals,events,cwd,deadline,owner,policy){
 const pending=new Map()
 function ask({options,toolCall},respond){
  const {toolCallId}=toolCall??{}
  const notify=(name,permission)=>events.permission({
   ...toolCall,sessionUpdate:'permission_'+name,permission,status:undefined
  })
  const valid=Array.isArray(options)&&options.length<=32?options.filter(o=>typeof o?.optionId==='string'&&o.optionId):[]
  const unique=valid.filter(o=>valid.filter(v=>v.optionId===o.optionId).length===1)
  const once=unique.filter(o=>o.kind==='allow_once')
  const reject=unique.find(o=>o.kind==='reject_once')
  const expiresAt=Math.min(deadline,Date.now()+120000)
  if(!once.length||typeof toolCallId!=='string'||!toolCallId||pending.size>=10||expiresAt<=Date.now()){
   respond()
   notify('denied',{state:'unavailable'})
   return
  }
  if(policy?.automatic){
   const allowed=policy.mayAutoApprove()
   respond(allowed?once[0].optionId:reject?.optionId)
   notify(allowed?'granted':'denied',{state:allowed?'allowed':'rejected',automatic:true})
   return
  }
  const requestId=randomUUID()
  const timer=setTimeout(()=>settle('expired'),expiresAt-Date.now())
  function settle(state,optionId){
   clearTimeout(timer)
   pending.delete(cancel)
   approvals.delete(requestId)
   respond(optionId)
   notify(state==='allowed'?'granted':'denied',{requestId,state})
  }
  const cancel=()=>settle('cancelled')
  pending.set(cancel,()=>{
   if(Date.now()>=expiresAt)return settle('expired')
   if(policy.mayAutoApprove())settle('allowed',once[0].optionId)
   else settle('rejected',reject?.optionId)
  })
  function decide(decision,allowRemaining=false){
   if(!approvals.has(requestId))return false
   if(Date.now()>=expiresAt){settle('expired');return false}
   if(allowRemaining){
    if(!policy?.interactive||!Number.isInteger(decision)||!once[decision]||!policy.mayAutoApprove())return false
    policy.setAutomatic(true)
    settle('allowed',once[decision].optionId)
    for(const approve of pending.values())approve()
   }else if(decision==='reject')settle('rejected',reject?.optionId)
   else if(Number.isInteger(decision)&&once[decision])settle('allowed',once[decision].optionId)
   else return false
   return true
  }
  approvals.set(requestId,{owner,decide,expiresAt})
  notify('request',{canAllowRemaining:policy?.interactive||undefined,requestId,expiresAt,cwd:label(cwd),state:'waiting',choices:once.map(o=>label(o.name)||'允许一次')})
 }
 return {ask,clear(){for(const cancel of pending.keys())cancel()}}
}
