import test from 'node:test'
import assert from 'node:assert/strict'
import {apply} from '../dsh-usage.mjs'
import install from '../adapters/pi/limit.js'
import {turnMeter,promptUsage} from '../src/bridge/usage.js'
import {Session} from '../src/bridge/acp.js'

test('DSH counts only this ACP session, merges tool rounds and omits message content',t=>{
 const meter=turnMeter()
 const receiver={isDsh:true,id:'s',update:event=>meter.update(event)}
 let onEvent
 apply({on(name,callback){assert.equal(name,'session/event');onEvent=callback}})
 const lines=[]
 const writer=t.mock.method(process.stdout,'write',line=>{lines.push(line);return true})
 const event={type:'assistant/message',data:{message:{content:'private'},usage:{
  inputTokens:100,outputTokens:15,cacheReadTokens:70,cacheWriteTokens:10,totalTokens:195,other:'private'
 }}}
 try{
  onEvent({header:{id:'s'}},{type:'tool/result',data:event.data})
  for(const id of ['s','other','s'])onEvent({header:{id}},event)
 }finally{writer.mock.restore()}
 assert.equal(lines.length,3)
 for(const line of lines){
  assert.ok(!line.includes('private'))
  Session.prototype.receive.call(receiver,JSON.parse(line))
 }
 assert.deepEqual(meter.finish({usage:{totalTokens:390}}),{totalTokens:390,inputTokens:200,outputTokens:30,cachedReadTokens:140,cachedWriteTokens:20})
})
test('Pi forwards only assistant usage and excludes message text and cost',t=>{
 let end
 install({on(name,fn){if(name==='message_end')end=fn}})
 const lines=[]
 const writer=t.mock.method(process.stderr,'write',line=>{lines.push(line);return true})
 const usage={input:11,output:12,cacheRead:2,cacheWrite:0,totalTokens:25,cost:{total:1}}
 try{
  for(const role of ['user','assistant'])end({message:{role,usage,content:'private'}})
 }finally{writer.mock.restore()}
 assert.equal(lines.length,1)
 assert.deepEqual(JSON.parse(lines[0].slice('studio-usage '.length)),{inputTokens:11,outputTokens:12,cachedReadTokens:2,cachedWriteTokens:0,totalTokens:25})
})
test('provider usage aliases and incomplete readings do not invent totals',()=>{
 assert.deepEqual(promptUsage({_meta:{usage:{prompt_tokens:130,completion_tokens:10,total_tokens:140,prompt_cache_hit_tokens:30,completion_tokens_details:{reasoning_tokens:5}}}}),{inputTokens:130,outputTokens:10,totalTokens:140,cachedReadTokens:30,thoughtTokens:5})
 const meter=turnMeter()
 for(const usage of [{inputTokens:8,totalTokens:10},{inputTokens:2,totalTokens:-1}])meter.update({sessionUpdate:'studio_usage',usage})
 assert.deepEqual(meter.finish(),{inputTokens:10})
 assert.deepEqual(meter.finish({usage:{totalTokens:20}}),{totalTokens:20})
})
