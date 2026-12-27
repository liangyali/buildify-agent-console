import test from 'node:test'
import assert from 'node:assert/strict'
import {timeline} from '../src/bridge/activity.js'
import {toolPreview} from '../src/bridge/tool-preview.js'

test('live previews merge by tool ID, without writing argument values to history',()=>{
 const events=[]
 const t=timeline((_,e)=>events.push(e.value.step),{details:true})
 t.update({sessionUpdate:'tool_call',toolCallId:'a',kind:'read',title:'读取文件',toolName:'read_file',rawInput:{path:'demo.md',headers:{Authorization:'private'},apiKey:'private',content:'private'}})
 t.update({sessionUpdate:'tool_call',toolCallId:'b',kind:'other',rawInput:{name:'mcp__search',arguments:{query:'demo query',limit:2}}})
 t.update({sessionUpdate:'tool_call_update',toolCallId:'a',status:'completed',rawInput:{offset:9}})
 assert.equal(events[1].toolName,'mcp__search')
 assert.equal(events[2].toolName,'read_file')
 assert.equal(Object.fromEntries(events[2].parameters).path,'demo.md')
 assert.equal(Object.fromEntries(events[2].parameters).offset,'9')
 assert.doesNotMatch(JSON.stringify(events),/private/)
 assert.doesNotMatch(JSON.stringify(t.items),/demo|parameters/)
})

test('Pi bash titles become live command previews, with exit codes',()=>{
 for(const details of [true,false]){
  let step
  const t=timeline((_,e)=>step=e.value.step,{details,pi:true})
  t.update({sessionUpdate:'tool_call',toolCallId:'a',kind:'execute',title:'npm test',_meta:{terminal_info:{cwd:'/demo'}}})
  t.update({sessionUpdate:'tool_call_update',toolCallId:'a',status:'completed',_meta:{terminal_exit:{exit_code:0}}})
  assert.equal(step.toolName,'bash')
  assert.equal(step.exitCode,0)
  assert.deepEqual(step.parameters,details?[['command','npm test'],['cwd','/demo']]:undefined)
  assert.doesNotMatch(JSON.stringify(t.items),/npm test|demo/)
 }
})

test('sensitive strings, nested content and long inputs are bounded',()=>{
 const rows=toolPreview({rawInput:{command:['curl','-H','Authorization: Bearer private'],url:'https://demo.com/?key=private',password:'private',query:'测试 '.repeat(350),body:{field:'private'}}})
 assert.doesNotMatch(JSON.stringify(rows),/private/)
 assert.ok(Object.fromEntries(rows).query.endsWith('…'))
 assert.equal(toolPreview({rawInput:{command:'API_KEY=private npm test'}})[0][1],'已隐藏敏感信息')
})
