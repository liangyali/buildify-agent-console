import {rm} from 'node:fs/promises'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {Readable,Writable} from 'node:stream'
import {once} from 'node:events'
import {bridge} from '../server.js'
import {DatabaseSync} from 'node:sqlite'
import {prepareMessage} from '../src/studio/attachments.js'

const png=readFileSync('public/brand.png')
function setup(t,dir=mkdtempSync(join(tmpdir(),'studio-media-'))){
 const engine={command:process.execPath,args:[resolve('fixtures/agent.js')],cwd:dir}
 const server=bridge({agents:{codex:{...engine,args:[...engine.args,'--media']},dsh:{...engine,args:[...engine.args,'--dsh'],visionPatch:resolve('dsh-vision.patch.yml')}},studioFile:join(dir,'registry.json')})
 t.after(()=>{server.shutdown();return rm(dir,{recursive:true,force:true,maxRetries:8})})
 return async(url,headers={},body,method=body?'POST':'GET')=>{
  const req=Readable.from(body?[Buffer.isBuffer(body)?body:Buffer.from(JSON.stringify(body))]:[])
  Object.assign(req,{method,url,headers:{host:'localhost','content-type':'application/json',...headers}})
  const chunks=[],out={}
  const res=new Writable({write(chunk,enc,next){chunks.push(chunk);next()}})
  res.setHeader=(k,v)=>out[k]=v
  res.writeHead=(status,h)=>{out.status=status;out.raw=h['Content-Disposition']}
  const done=once(res,'finish')
  server.emit('request',req,res)
  await done
  const data=Buffer.concat(chunks)
  out.data=out.raw?data:!data.length||data.toString().startsWith('data:')?data.toString():JSON.parse(data)
  return out
 }
}

test('attachments stay private, preserve block order and follow history deletion',async t=>{
 const call=setup(t)
 const path='/api/studio/access'
 const setupResult=await call(path+'/setup',{'x-studio':'1'},{user:'tester',password:'only-test-12345'})
 const admin={cookie:setupResult['Set-Cookie'].split(';')[0],'x-studio':'1'}
 const key=async name=>({'x-api-key':(await call(path+'/keys',admin,{action:'create',name,days:7})).data.secret})
 const a=await key('a'),b=await key('b')
 const {agentId:codexId}=(await call('/api/studio/agents',admin,{name:'代码',engine:'codex'})).data
 const {agentId:dshId}=(await call('/api/studio/agents',admin,{name:'研究',engine:'dsh'})).data
 const upload=await call('/api/files',{...a,'content-type':'image/png','x-file-name':encodeURIComponent('图片.png')},png)
 assert.equal(upload.status,201)
 const {fileId}=upload.data
 const url='/api/files/'+fileId
 const preview='/files/'+fileId
 assert.equal(upload.data.url,preview)
 assert.equal((await call(preview)).status,401)
 assert.equal((await call(preview,b)).status,404)
 assert.equal((await call(preview,a,null,'DELETE')).status,405)
 assert.match((await call(preview,a)).raw,/^inline;/)
 assert.deepEqual((await call(preview,a)).data,png)
 assert.match((await call(url,a)).raw,/^attachment;/)
 const sameSite={cookie:admin.cookie,'sec-fetch-site':'same-origin'}
 assert.equal((await call(preview,sameSite)).status,404)
 assert.equal((await call('/api/agents',sameSite)).status,401)
 assert.equal((await call(url)).status,401)
 assert.deepEqual((await call(url,a)).data,png)
 assert.equal((await call(url,b)).status,404)
 assert.equal((await call(url,b,null,'DELETE')).status,404)
 const base={threadId:'demo',runId:'one',forwardedProps:{agentId:codexId}}
 const caps=(await call('/ag-ui/options',a,base)).data.promptCapabilities
 assert.deepEqual(caps,{image:true,audio:true})
 const content=[{type:'text',text:'start'},{type:'image',url:preview},{type:'text',text:'end'}]
 const input={...base,messages:[{role:'user',content}]}
 assert.equal((await call('/ag-ui',b,input)).status,404)
 const turn=await call('/ag-ui',a,input)
 assert.ok(turn.data.includes('start|image:image/png:'+png.length+'|end'))
 assert.deepEqual((await call(preview,sameSite)).data,png)
 assert.equal((await call(preview,{...sameSite,'sec-fetch-site':'cross-site'})).status,401)
 assert.equal((await call(preview,b)).status,404)
 const history='/api/studio/agents/'+codexId+'/history/'+turn['X-Session-Id']
 assert.deepEqual((await call(history,admin)).data.items[0].attachments,[{fileId,url:preview,name:'图片.png',mimeType:'image/png',size:png.length}])
 assert.equal((await call(history,admin,null,'DELETE')).status,200)
 assert.equal((await call(url,a)).status,404)
 assert.equal((await call(preview,sameSite)).status,404)
 const unsupported=await call('/ag-ui',b,{...input,forwardedProps:{agentId:dshId},messages:[{role:'user',content:[{type:'image',mimeType:'image/png',data:png.toString('base64')}]}]})
 assert.match(unsupported.data,/RUN_ERROR.*图片/)
 const text=await call('/api/files',{...a,'content-type':'text/plain'},Buffer.from('local file'))
 assert.equal((await call('/api/files/'+text.data.fileId,a,null,'DELETE')).status,204)
})
test('attachments validate type, limits and remote images before forwarding',async()=>{
 const part={type:'file',name:'笔记.md',data:Buffer.from('hello 中文').toString('base64')}
 const result=await prepareMessage([part])
 assert.match(result.blocks[0].text,/hello 中文/)
 for(const bad of [{...part,data:'%%%'},{...part,name:'../a.txt'},{...part,mimeType:'image/png'},{...part,type:'video'},{type:'image',url:'https://127.0.0.1/image.png'}])
  await assert.rejects(prepareMessage([bad],{}))
 await assert.rejects(prepareMessage(Array(7).fill(part)),{status:413})
})
test('chat attachments accept source files and keep unread binary files',async()=>{
 const source=await prepareMessage([{type:'file',name:'app.ts',mimeType:'video/mp2t',data:Buffer.from('export const n = 1\n').toString('base64')}])
 assert.match(source.blocks[0].text,/export const n = 1/)
 const python=await prepareMessage([{type:'file',name:'main.py',data:Buffer.from('print("ok")\n').toString('base64')}])
 assert.match(python.blocks[0].text,/print\("ok"\)/)
 const binary=await prepareMessage([{type:'file',name:'bundle.zip',mimeType:'application/zip',data:Buffer.from([0x50,0x4b,0x03,0x04,0,1,2,3,0xff]).toString('base64')}])
 assert.match(binary.blocks[0].text,/二进制附件/)
 assert.equal(binary.files[0].name,'bundle.zip')
})
test('extract PDF text, DOCX body and XLSX shared strings locally',async()=>{
 for(const [ext,expected] of [['pdf','Test PDF'],['docx','Word 测试'],['xlsx','A1=Excel 测试\tB1=42']]){
  const name='text.'+ext
  const result=await prepareMessage([{type:'file',name,data:readFileSync('fixtures/'+name).toString('base64')}])
  assert.ok(result.blocks[0].text.includes(expected))
 }
})
test('DSH negotiates image support on startup and returns to Pro after a vision turn',async t=>{
 const call=setup(t)
 const account=await call('/api/studio/access/setup',{'x-studio':'1'},{user:'tester',password:'only-test-12345'})
 const admin={cookie:account['Set-Cookie'].split(';')[0],'x-studio':'1'}
 const profile=(await call('/api/studio/agents',admin,{engine:'dsh',name:'Research',model:'deepseek-v4-pro'})).data
 const {agentId}=profile
 const key={'x-api-key':(await call('/api/studio/access/keys',admin,{action:'create',agentId,name:'client',days:7})).data.secret}
 const base={threadId:'demo',forwardedProps:{agentId}}
 const run=(headers,content)=>call('/ag-ui',headers,{...base,useImageModel:true,runId:'demo',messages:[{role:'user',content}]})
 const image=[{type:'image',mimeType:'image/png',data:png.toString('base64')}]
 assert.match((await run(key,image)).data,/RUN_ERROR.*deepseek-flash/)
 assert.match((await run(admin,image)).data,/deepseek-flash image/)
 assert.match((await run(admin,'next')).data,/deepseek-v4-pro text/)
 await call('/api/studio/agents/'+agentId,admin,{...profile,imageModel:'deepseek-flash'})
 assert.equal((await call('/ag-ui/options',key,base)).data.promptCapabilities.image,true)
 assert.match((await run(key,'first')).data,/deepseek-v4-pro text/)
 assert.match((await run(key,image)).data,/deepseek-flash image/)
 assert.match((await run(key,'last')).data,/deepseek-v4-pro text/)
})

test('cold Studio continuation requests approval before reusing a saved image, including after a cancelled retry',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'studio-resume-'))
 const call=setup(t,dir)
 const setupResult=await call('/api/studio/access/setup',{'x-studio':'1'},{user:'tester',password:'only-test-12345'})
 const admin={cookie:setupResult['Set-Cookie'].split(';')[0],'x-studio':'1'}
 const {agentId:codexId}=(await call('/api/studio/agents',admin,{name:'代码',engine:'codex'})).data
 const base={threadId:'image',forwardedProps:{agentId:codexId},background:true}
 const send=(content,runId,historyId)=>call('/ag-ui',admin,{...base,runId,historyId,messages:[{role:'user',content}]})
 const first=await send([{type:'text',text:'提取图片信息'},{type:'image',name:'test.png',mimeType:'image/png',data:png.toString('base64')}],'one')
 const id=first['X-Session-Id']
 await call('/ag-ui/cancel',admin,base)
 // Simulate records written before provider error envelopes were classified.
 const db=new DatabaseSync(join(dir,'history.sqlite'))
 try{
  const error='Warning: Model metadata for test not found.\n\n'+JSON.stringify({type:'error',status:400,error:{code:'model_not_found'}})
  db.prepare('UPDATE turns SET answer=? WHERE conversation=?').run(error,id)
  db.prepare(`INSERT INTO turns(owner,conversation,threadId,runId,engine,started,question,answer,status)
    VALUES(?,?,?,?,?,?,?,?,?)`).run('agents/'+codexId,id,'image','aborted','codex',Date.now(),'继续','错误的任务方向','cancelled')
 }finally{db.close()}
 const check=await send('继续','retry',id)
 assert.equal(check.status,409)
 assert.equal(check.data.resumeFiles[0].name,'test.png')
 const path='/api/studio/agents/'+codexId+'/history/'+id
 assert.equal((await call(path,admin)).data.items.length,2)
 const retry=await send([{type:'text',text:'继续'},{type:'file',fileId:check.data.resumeFiles[0].fileId}],'retry',id)
 assert.equal(retry['X-Session-Id'],id)
 assert.doesNotMatch(retry.data,/model_not_found|错误的任务方向/)
 assert.match(retry.data,/提取图片信息.*当前请求.*继续.*image:image\/png:/)
 const warm=await send('继续','warm',id)
 assert.equal(warm.status,200)
 assert.doesNotMatch(warm.data,/此前对话|image:image/)
})
