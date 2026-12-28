import {rm} from 'node:fs/promises'
import test from 'node:test'
import assert from 'node:assert/strict'
import { realpathSync, mkdtempSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import { once } from 'node:events'
import { bridge } from '../server.js'

test('persist profiles, restrict management, deliver instructions and detach stale threads',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'studio-'))
  const studioFile=join(dir,'registry.json')
  const config={studioFile,adminToken:'manage',token:'manage',agents:{dsh:{apiKey:'fake-default',command:process.execPath,args:[resolve('fixtures/agent.js')],cwd:process.cwd()},codex:{command:process.execPath,args:[resolve('fixtures/agent.js')],cwd:process.cwd()}}}
  let server=bridge(config)
  t.after(()=>{server.shutdown();return rm(dir,{recursive:true,force:true,maxRetries:8})})
  async function call(url,body,method=body?'POST':'GET',auth='manage',headers={}){
    const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[])
    Object.assign(req,{url,method,headers:{host:'localhost','content-type':'application/json','x-studio':'1',authorization:'Bearer '+auth,...headers}})
    let data='',status
    const res=new Writable({write(chunk,enc,next){data+=chunk;next()}})
    res.writeHead=n=>{status=n}
    const finished=once(res,'finish')
    server.emit('request',req,res)
    await finished
    return {status,data:data.startsWith('data:')?data:JSON.parse(data)}
  }
  assert.equal((await call('/api/studio',null,'GET','other')).status,401)
  assert.deepEqual((await call('/api/studio')).data.agents,[])
  const savedKey=(await call('/api/studio/agents',{name:'DSH Key',engine:'dsh',apiKey:'fake-stored'})).data
  const message={threadId:'key-test',runId:'one',forwardedProps:{agentId:savedKey.agentId},messages:[{role:'user',content:'expect-fake-stored'}]}
  assert.match((await call('/ag-ui',message)).data,/RUN_FINISHED/)
  message.messages[0].content='expect-fake-request'
  assert.match((await call('/ag-ui',message,'POST','manage',{'x-deepseek-api-key':'fake-request'})).data,/RUN_FINISHED/)
  await call('/api/studio/agents/'+savedKey.agentId,null,'DELETE')
  unlinkSync(join(dir,'credentials.key'))
  const mock=config.agents.codex
  config.agents.codex={command:join(dir,'missing')}
  const missing=await call('/api/studio/engines')
  assert.equal(missing.data.codex.state,'missing')
  const failed=await call('/ag-ui/options',{threadId:'check',forwardedProps:{agent:'codex'}})
  assert.equal(failed.status,503)
  assert.equal(failed.data.install,missing.data.codex.install)
  config.agents.codex=mock
  assert.equal((await call('/api/studio/engines')).data.codex.state,'installed')
  const skill=(await call('/api/studio/skills',{name:'总结',content:'三点摘要'})).data
  const mcp=(await call('/api/studio/mcp',{name:'docs',url:'https://example.org/mcp'})).data
  const profile={icon:'pen',name:'写作',engine:'codex',prompt:'简洁',skills:[skill.id],mcp:[mcp.id]}
  assert.equal((await call('/api/studio/agents',{...profile,icon:'https://example.com/image.png'})).status,422)
  const {agentId}=(await call('/api/studio/agents',profile)).data
  assert.ok(agentId)
  assert.equal((await call('/api/studio/skills/'+skill.id,null,'DELETE')).status,409)
  server.shutdown()
  server=bridge(config)
  const list=(await call('/api/agents')).data.agents
  assert.equal(list[0].agentId,agentId)
  assert.equal(list[0].icon,'pen')
  assert.equal(list[0].prompt,undefined)
  const body={threadId:'one',runId:'one',messages:[{role:'user',content:'你好'}],forwardedProps:{agentId}}
  const run=()=>call('/ag-ui',body)
  assert.match((await run()).data,/简洁.*三点摘要.*你好/)
  assert.match((await run()).data,/"delta":"2"/)
  await call('/api/studio/skills/'+skill.id,{name:'总结',content:'四点摘要'})
  const result=(await run()).data
  assert.match(result,/四点摘要/)
  assert.match(result,/"delta":"1"/)
  assert.equal((await call('/ag-ui',{...body,forwardedProps:{agentId,model:'other'}})).status,422)
  const path='/api/studio/agents/'+agentId
  for(const cwd of ['relative',studioFile,join(dir,'missing')])
    assert.equal((await call(path,{...profile,cwd})).status,422)
  const folder=realpathSync(mkdtempSync(join(dir,'中文 项目-')))
  const saveDir=cwd=>call(path,{...profile,prompt:'',skills:[],cwd})
  assert.equal((await saveDir(folder)).data.cwd,folder)
  assert.equal((await call('/api/agents')).data.agents[0].cwd,undefined)
  body.messages[0].content='report-cwd'
  assert.ok((await run()).data.includes(JSON.stringify([folder,folder,folder].join('|')).slice(1,-1)))
  await call('/ag-ui/cancel',{threadId:'one',forwardedProps:{agentId}})
  await rm(folder,{recursive:true,maxRetries:8})
  assert.equal((await run()).status,422)
  await saveDir('')
  assert.ok((await run()).data.includes(JSON.stringify(Array(3).fill(process.cwd()).join('|')).slice(1,-1)))
  await call('/api/studio/agents/'+agentId,{...profile,enabled:false})
  assert.equal((await run()).status,404)
  assert.equal((await call('/api/studio/agents/'+agentId,null,'DELETE')).status,200)
  assert.equal((await call('/api/studio/skills/'+skill.id,null,'DELETE')).status,200)
})
