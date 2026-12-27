import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {studio} from '../src/studio/studio.js'
import {readPackage} from '../adapters/skills/read.js'

const zip=readFileSync(new URL('../public/skill-example.zip',import.meta.url))
test('preview, save, reload, edit, replace and detach a Skill with files',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'studio-skills-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const file=join(dir,'registry.json')
 const invalidated=[]
 const load=()=>studio(file,{codex:{cwd:dir}},id=>invalidated.push(id))
 let db=load()
 async function post(url,body,status=200){
  let response
  await db.handle({method:'POST',url:'/api/studio/'+url},body,(code,data)=>{assert.equal(code,status);response=data})
  return response
 }
 const preview=await post('skills/preview',zip)
 assert.equal(preview.name,'writing-coach')
 assert.deepEqual(preview.files,['SKILL.md','references/style.md'])
 assert.ok(!existsSync(file))
 const body={name:preview.name,content:preview.content,packageToken:preview.token}
 const skill=await post('skills',body)
 const path='skills/'+skill.id
 await post(path,body,422)
 const folder=s=>join(dir,'skill-packages',s.bundle.key)
 const agent=await post('agents',{name:'Writer',engine:'codex',skills:[skill.id]})
 db=load()
 assert.ok(db.runtime(db.find(agent.agentId)).instructions.includes(folder(skill)))
 assert.match(readFileSync(join(folder(skill),'references/style.md'),'utf8'),/编辑规则/)
 await post(path,{name:skill.name,content:'updated'})
 assert.equal(readFileSync(join(folder(skill),'SKILL.md'),'utf8'),'updated')
 const next=await post(path,{...body,packageToken:(await post('skills/preview',zip)).token})
 assert.equal(next.id,skill.id)
 assert.ok(!existsSync(folder(skill)))
 assert.ok(db.runtime(db.find(agent.agentId)).instructions.includes(folder(next)))
 assert.ok(invalidated.includes(agent.agentId))
 await post(path,{name:skill.name,content:'plain',detachBundle:true})
 assert.ok(!existsSync(folder(next)))
 assert.ok(db.runtime(db.find(agent.agentId)).instructions.endsWith('plain'))
 const last=await post('skills',{...body,name:'unused',packageToken:(await post('skills/preview',zip)).token})
 await db.handle({url:'/api/studio/skills/'+last.id,method:'DELETE'},null,code=>assert.equal(code,200))
 assert.ok(!existsSync(folder(last)))
})
test('reject malformed ZIPs, links, unsafe paths and duplicates',async()=>{
 await assert.rejects(readPackage(Buffer.from('invalid')))
 const symlink=Buffer.from(zip)
 symlink.writeUInt32LE(0xa1ff0000,symlink.indexOf(Buffer.from([80,75,1,2]))+38)
 await assert.rejects(readPackage(symlink),/符号链接/)
 const mutate=(from,to)=>Buffer.from(zip.toString('latin1').replaceAll(from,to),'latin1')
 await assert.rejects(readPackage(mutate('writing-coach/','../1234567890/')))
 await assert.rejects(readPackage(mutate('SKILL.md','other.md')),/只能包含/)
 const first=zip.indexOf(Buffer.from([80,75,1,2]))
 const end=zip.lastIndexOf(Buffer.from([80,75,5,6]))
 const entry=zip.subarray(first,zip.indexOf(Buffer.from([80,75,1,2]),first+4))
 const tail=Buffer.from(zip.subarray(end))
 tail.writeUInt16LE(3,8)
 tail.writeUInt16LE(3,10)
 tail.writeUInt32LE(end-first+entry.length,12)
 await assert.rejects(readPackage(Buffer.concat([zip.subarray(0,end),entry,tail])),/重复路径/)
})
