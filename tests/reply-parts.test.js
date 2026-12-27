import test from 'node:test'
import assert from 'node:assert/strict'
import {timeline} from '../src/bridge/activity.js'
import {replyParts} from '../ui/src/features/chat/reply-parts.js'

test('tool completion preserves the original boundary and groups adjacent tools',()=>{
 let text='检查中 🔍\n'
 const events=timeline(()=>{},{textOffset:()=>text.length})
 for(const toolCallId of ['a','b'])events.update({sessionUpdate:'tool_call',toolCallId,kind:'read',status:'in_progress'})
 text+='\n结果'
 events.update({sessionUpdate:'tool_call_update',toolCallId:'a',status:'completed'})
 const saved=JSON.parse(JSON.stringify(events.items))
 const parts=replyParts(text,saved)
 assert.deepEqual(parts.map(p=>p.type),['text','data','text'])
 assert.equal(parts[1].data.length,2)
 assert.equal(parts[1].data[0].status,'completed')
 assert.equal(parts[0].text,'检查中 🔍\n')
 assert.equal(parts[0].text+parts[2].text,text)
})

test('old history keeps activity before the answer and supports tool-only turns',()=>{
 const steps=[{index:0,type:'thinking'}]
 assert.deepEqual(replyParts('answer',steps),[{type:'data',name:'activity',data:steps},{type:'text',text:'answer'}])
 assert.equal(replyParts('',steps).length,1)
 assert.deepEqual(replyParts('',null),[])
})
