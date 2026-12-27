import test from 'node:test'
import assert from 'node:assert/strict'
import {permissionQueue} from '../src/bridge/permissions.js'

test('permission expiry, cleanup and permanent-only options never grant access',async()=>{
 const pending=new Map(),states=[],answers=[]
 const events={permission:e=>states.push(e.permission.state)}
 const params={toolCall:{toolCallId:'a'},options:[{kind:'allow_once',optionId:'yes'}]}
 const respond=id=>answers.push(id)
 const first=permissionQueue(pending,events,'dir',Date.now()+60000)
 first.ask({...params,options:[{kind:'allow_always',optionId:'all'}]},respond)
 first.ask(params,respond)
 first.clear()
 const last=permissionQueue(pending,events,'dir',Date.now()+30)
 last.ask(params,respond)
 await new Promise(resolve=>setTimeout(resolve,60))
 assert.equal(pending.size,0)
 assert.deepEqual(answers,[undefined,undefined,undefined])
 assert.deepEqual(states,['unavailable','waiting','cancelled','waiting','expired'])
})

test('Studio can approve queued and future single-use requests and return to asking',()=>{
 const pending=new Map(),answers=[]
 let valid=true
 const policy={interactive:true,mayAutoApprove:()=>valid,setAutomatic(enabled){this.automatic=enabled}}
 const queue=permissionQueue(pending,{permission(){}},'dir',Date.now()+60000,'studio',policy)
 const ask=()=>queue.ask({toolCall:{toolCallId:'a'},options:[
  {kind:'allow_always',optionId:'all'},{kind:'allow_once',optionId:'once'},{kind:'reject_once',optionId:'no'}
 ]},id=>answers.push(id))
 ask();ask()
 const first=[...pending.values()][0]
 assert.equal(first.decide('reject',true),false)
 assert.equal(first.decide(1,true),false)
 valid=false
 assert.equal(first.decide(0,true),false)
 valid=true
 assert.equal(first.decide(0,true),true)
 assert.equal(pending.size,0)
 ask()
 valid=false
 ask()
 assert.deepEqual(answers,['once','once','once','no'])
 policy.setAutomatic(false)
 ask()
 assert.equal(pending.size,1)
 queue.clear()
})
