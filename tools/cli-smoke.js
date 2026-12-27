import assert from 'node:assert/strict'
import {promisify} from 'node:util'
import {execFile,execFileSync} from 'node:child_process'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'

const root=mkdtempSync(join(tmpdir(),'studio cli 测试-'))
const dir=join(root,'数据')
const cwd=join(root,'项目 A')
mkdirSync(cwd)
mkdirSync(dir)
const env={...process.env,AGENT_STUDIO_HOME:dir}
for(const k of ['PORT','HOST','BRIDGE_TOKEN','STUDIO_TOKEN','AGENT_CWD'])delete env[k]
// Exercise a real npm-style Windows shim in a path containing spaces.
env.MOCK_NODE=process.execPath
env.MOCK_AGENT=resolve('fixtures/agent.js')
env.CODEX_ACP=join(cwd,process.platform==='win32'?'mock agent.cmd':'mock agent')
writeFileSync(env.CODEX_ACP,process.platform==='win32'?
 '@echo off\r\n"%MOCK_NODE%" "%MOCK_AGENT%" %*\r\n':
 '#!/bin/sh\nexec "$MOCK_NODE" "$MOCK_AGENT" "$@"\n',{mode:0o700})
const program=resolve(process.argv[2]||'cli.js')
const cli=(...args)=>execFileSync(process.execPath,[program,...args],{env,encoding:'utf8',timeout:25000,stdio:['ignore','pipe','pipe']})
const status=()=>JSON.parse(cli('status','--json'))
const server=createServer()
server.listen(0,'127.0.0.1')
await once(server,'listening')
const port=String(server.address().port)
server.close()
await once(server,'close')
const headers={authorization:'Bearer test-local-only','X-Studio':'1'}
writeFileSync(join(dir,'.env'),'BRIDGE_TOKEN=test-local-only\nPORT='+port+'\n')
try{
 assert.equal(status().running,false)
 const first=JSON.parse(cli('start','--cwd',cwd,'--json'))
 assert.equal(first.running,true)
 assert.equal(first.port,Number(port))
 assert.equal(first.pid,JSON.parse(cli('start','--json')).pid)
 assert.equal((await fetch(first.url+'health')).status,401)
 const data=await (await fetch(first.url+'api/studio',{headers})).json()
 assert.equal(data.defaultDirs.codex,first.cwd)
 assert.equal((await fetch(first.url)).status,200)
 assert.equal((await fetch(first.url+'studio.js')).status,200)
 const archive=await (await fetch(first.url+'skill-example.zip')).arrayBuffer()
 const preview=await fetch(first.url+'api/studio/skills/preview',{method:'POST',headers:{...headers,'Content-Type':'application/zip'},body:archive})
 assert.equal(preview.status,200)
 assert.equal((await preview.json()).name,'writing-coach')
 assert.match(cli('engines'),/codex.+installed/)
 const chat=await fetch(first.url+'ag-ui',{method:'POST',headers:{...headers,'Content-Type':'application/json'},
  body:JSON.stringify({threadId:'demo',runId:'one',forwardedProps:{agent:'codex'},messages:[{role:'user',content:'CLI_TEST'}]}),
  signal:AbortSignal.timeout(10000)})
 assert.equal(chat.status,200)
 assert.match(await chat.text(),/CLI_TEST.*RUN_FINISHED/s)
 const history=first.url+'api/studio/engines/codex/history/'+chat.headers.get('x-session-id')
 assert.throws(()=>cli('run','--port','12345'))
 // Let the HTTP client process socket close events while the server restarts.
 const next=JSON.parse((await promisify(execFile)(process.execPath,[program,'restart','--json'],{env,timeout:25000})).stdout)
 assert.notEqual(first.pid,next.pid)
 assert.equal(first.url,next.url)
 assert.equal((await fetch(next.url+'health',{headers})).status,200)
 assert.equal((await (await fetch(history,{headers})).json()).items[0].answer,'CLI_TEST1')
 assert.equal(JSON.parse(cli('stop','--json')).running,false)
 assert.match(cli('stop'),/服务未运行/)
 assert.equal(status().running,false)
 assert.doesNotMatch(cli('logs'),/test-local-only/)
 assert.match(cli('logs'),/Agent Console http:/)
 assert.ok(readFileSync(join(dir,'history.sqlite')).length)
 console.log('CLI smoke passed',process.platform,process.version)
}finally{
 cli('stop')
 rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:200})
}
