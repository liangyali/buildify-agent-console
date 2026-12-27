import {randomUUID} from 'node:crypto'
import {mkdirSync,writeFileSync,rmSync,renameSync,lstatSync} from 'node:fs'
import {dirname,join} from 'node:path'

export function skillPackages(file){
 const root=join(dirname(file),'skill-packages')
 const drafts=new Map()
 function folder(bundle){
  if(!/^[a-f0-9-]{36}$/.test(bundle.key))throw Error('Skill 目录无效')
  return join(root,bundle.key)
 }
 function discard(key){
  clearTimeout(drafts.get(key)?.timer)
  drafts.delete(key)
 }
 async function preview(bytes){
  let readPackage
  try{({readPackage}=await import('../../adapters/skills/read.js'))}
  catch{throw Error('请先在项目目录运行 npm run install:skills')}
  const draft=await readPackage(bytes)
  const token=randomUUID()
  const {name,description,content,resources,total}=draft
  const files=['SKILL.md',...resources.keys()]
  drafts.set(token,{...draft,files,timer:setTimeout(()=>discard(token),1800000).unref()})
  let size=0
  for(const item of drafts.values())size+=item.total
  while(size>48*1024*1024||drafts.size>16){
   const [key,item]=drafts.entries().next().value
   size-=item.total
   discard(key)
  }
  return {name,description,content,files,token}
 }
 function remove(bundle){
  try{rmSync(folder(bundle),{recursive:true,force:true})}
  catch{console.warn('旧 Skill 文件清理失败，请检查本地目录权限')}
 }
 function writeMain(bundle,content){
  const dir=folder(bundle)
  if(!lstatSync(dir).isDirectory())throw Error('Skill 目录不可用')
  const tmp=join(dir,randomUUID())
  writeFileSync(tmp,content,{mode:0o600,flag:'wx'})
  renameSync(tmp,join(dir,'SKILL.md'))
 }
 // Finish all disk changes synchronously with the registry update.
 function commit(previous,row,body,save){
  const old=previous?.bundle
  const draft=row&&body.packageToken?drafts.get(body.packageToken):null
  if(row&&body.packageToken&&!draft)throw Error('上传预览已过期，请重新上传 Skill 包')
  let created,updated=false
  try{
   if(draft){
    const bundle={key:randomUUID(),files:draft.files,description:draft.description}
    mkdirSync(root,{recursive:true,mode:0o700})
    if(!lstatSync(root).isDirectory())throw Error()
    const base=folder(bundle)
    mkdirSync(base,{mode:0o700})
    created=bundle
    writeMain(bundle,row.content)
    for(const [path,data] of draft.resources){
     const target=join(base,path)
     mkdirSync(dirname(target),{recursive:true,mode:0o700})
     writeFileSync(target,data,{flag:'wx',mode:0o600})
    }
    row.bundle=bundle
   }else if(row&&old&&!body.detachBundle){
    row.bundle=old
    if(row.content!==previous.content){
     writeMain(old,row.content)
     updated=true
    }
   }
   save()
  }catch{
   if(created)remove(created)
   if(updated)writeMain(old,previous.content)
   throw Error('Skill 保存失败，请检查包内文件名和本地目录权限')
  }
  if(draft)discard(body.packageToken)
  if(old&&old!==row?.bundle)remove(old)
 }
 function instructions(skill){
  let text='## '+skill.name+'\n'
  if(skill.bundle){
   const base=folder(skill.bundle)
   if(!lstatSync(base).isDirectory())throw Error('Skill 目录不可用')
   text+='此 Skill 的相对路径基于 '+base+'，请按需读取配套文件。\n'
  }
  return text+skill.content
 }
 return {preview,commit,instructions}
}
