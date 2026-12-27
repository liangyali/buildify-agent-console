import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,chmodSync,unlinkSync,rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {inspectEngine,inspectEngines,windowsCandidates} from '../src/runtime/engines.js'

test('engine lookup distinguishes missing, non-executable and newly installed files without running them',t=>{
 const cwd=mkdtempSync(join(tmpdir(),'engine-'))
 const file=join(cwd,process.platform==='win32'?'codex-acp.cmd':'codex-acp')
 const config={command:'codex-acp',cwd}
 const check=()=>inspectEngine('codex',config,cwd)
 assert.equal(check().state,'missing')
 assert.equal(check().install,'npm install -g @agentclientprotocol/codex-acp')
 writeFileSync(file,'not executable',{mode:0o600})
 t.after(()=>{unlinkSync(file);rmdirSync(cwd)})
 if(process.platform!=='win32')assert.equal(check().state,'invalid')
 chmodSync(file,0o700)
 assert.equal(check().state,'installed')
 assert.equal(inspectEngine('codex',{command:cwd}).state,'invalid')
})
test('custom JS entries and provider secrets',()=>{
 const status=inspectEngines({
  workbuddy:{command:process.execPath,args:['/missing/workbuddy.mjs'],custom:true},
  dsh:{command:process.execPath,apiKey:'private-test-value'}
 })
 assert.equal(status.workbuddy.state,'missing')
 assert.equal(status.workbuddy.custom,true)
 assert.equal(status.dsh.state,'installed')
 assert.equal(JSON.stringify(status).includes('private-test-value'),false)
})

test('Pi needs both the ACP adapter and the pi executable',t=>{
 const cwd=mkdtempSync(join(tmpdir(),'pi-engine-'))
 const pi=join(cwd,process.platform==='win32'?'pi.exe':'pi')
 const adapter=join(cwd,process.platform==='win32'?'pi-acp.cmd':'pi-acp')
 const check=()=>inspectEngine('piagent',{command:'pi-acp',cwd,requiresPi:true},cwd)
 t.after(()=>{unlinkSync(adapter);unlinkSync(pi);rmdirSync(cwd)})
 assert.equal(check().binary,'pi-acp')
 writeFileSync(adapter,'',{mode:0o700})
 assert.equal(check().binary,'pi')
 assert.equal(check().state,'missing')
 writeFileSync(pi,'',{mode:0o700})
 assert.equal(check().state,'installed')
})

test('Windows lookup handles quoted PATH entries and absolute npm shims',()=>{
 const cwd='C:/workspace'
 const path='"C:/Program Files/nodejs";D:/工具'
 assert.deepEqual(windowsCandidates('dsh',cwd,path,'.EXE;.CMD'),[
  'C:\\Program Files\\nodejs\\dsh.exe','C:\\Program Files\\nodejs\\dsh.cmd','D:\\工具\\dsh.exe','D:\\工具\\dsh.cmd'
 ])
 assert.deepEqual(windowsCandidates('D:\\工具\\kimi.cmd',cwd,path),['D:\\工具\\kimi.cmd'])
})

test('legacy Cursor detects both command names with their own login commands',()=>{
 for(const binary of ['cursor-agent','agent']){
  const status=inspectEngine('cursor',{command:binary,cwd:process.cwd()},'')
  assert.equal(status.binary,binary)
  assert.equal(status.login,binary+' login')
  assert.equal(status.setting,'CURSOR_BIN')
 }
})
