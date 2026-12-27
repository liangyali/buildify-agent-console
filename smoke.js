import {bridge} from './server.js'
import {once} from 'node:events'
import assert from 'node:assert/strict'
const server = bridge({agents:{mock:{command:process.execPath,args:['fixtures/agent.js'],cwd:process.cwd()}}})
server.listen(0,'127.0.0.1')
await once(server,'listening')
try {
  const url = 'http://127.0.0.1:' + server.address().port
  const post = content => fetch(url+'/ag-ui/mock',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({threadId:'demo',runId:'demo',messages:[{role:'user',content}]})})
  const response = await post('你好')
  assert.match(await response.text(),/你好.*RUN_FINISHED/s)
  const hanging = await post('hang')
  await hanging.body.cancel()
  for (let i=0;i<30;i++) {
    await new Promise(resolve=>setTimeout(resolve,50))
    if (!(await (await fetch(url+'/health')).json()).sessions) break
  }
  assert.equal((await (await fetch(url+'/health')).json()).sessions,0)
  console.log('HTTP SSE and disconnect OK')
} finally { server.shutdown() }
