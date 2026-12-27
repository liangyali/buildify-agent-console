import {fromBufferPromise} from 'yauzl'
import {parseDocument} from 'yaml'
import {crc32} from 'node:zlib'

class PackageError extends Error {}
function reject(message){throw new PackageError(message)}

function metadata(content){
 const match=/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(content)
 if(!match)return {}
 try{
  const doc=parseDocument(match[1],{schema:'failsafe'})
  if(doc.errors.length)reject('SKILL.md 的 YAML 信息格式有误')
  const field=k=>typeof doc.get(k)==='string'?doc.get(k).trim():''
  return {name:field('name'),description:field('description').slice(0,512)}
 }catch{reject('SKILL.md 的 YAML 信息格式有误')}
}

export async function readPackage(bytes){
 if(!Buffer.isBuffer(bytes)||bytes.length>8*1024*1024)reject('请上传不超过 8 MiB 的 ZIP 或 .skill 文件')
 const files=new Map(),seen=new Set()
 let zip,total=0
 try{
  zip=await fromBufferPromise(bytes,{strictFileNames:true})
  if(zip.entryCount>512)reject('压缩包目录项过多')
  for await(const entry of zip.eachEntry()){
   const path=entry.fileName.normalize('NFC')
   const dir=path.endsWith('/')
   const parts=(dir?path.slice(0,-1):path).split('/')
   const mode=(entry.externalFileAttributes>>>16)&0xf000
   if(mode && mode!==(dir?0x4000:0x8000))reject('不支持符号链接或特殊文件')
   if(entry.isEncrypted())reject('请先移除压缩包密码')
   if(parts.some(p=>!p||p==='.'||p==='..'||/[:\\\x00-\x1f\x7f]/.test(p))||path.length>320||parts.length>18)
    reject('包内存在无效路径或目录层级过深')
   if(dir||parts.includes('__MACOSX')||parts.at(-1)==='.DS_Store'||parts.at(-1).startsWith('._'))continue
   if(parts.some(p=>/^(\.git|\.env(?:\..*)?|node_modules|\.agent-studio|agent-console|\.ssh)$/i.test(p)))reject('请移除环境文件、私有配置或依赖目录后重新打包')
   if(seen.has(path.toLowerCase()))reject('包内存在重复路径')
   seen.add(path.toLowerCase())
   if(files.size>=200||entry.uncompressedSize>16*1024*1024-total)reject('解压后最多 200 个文件、16 MiB')
   const stream=await zip.openReadStreamPromise(entry)
   const chunks=[]
   for await(const chunk of stream){
    total+=chunk.length
    if(total>16*1024*1024)reject('解压内容超过 16 MiB')
    chunks.push(chunk)
   }
   const data=Buffer.concat(chunks)
   if(crc32(data)!==entry.crc32)reject('文件校验失败，请重新打包')
   files.set(path,data)
  }
  const entries=[...files.keys()].filter(p=>/(^|\/)SKILL\.md$/i.test(p))
  if(entries.length!==1)reject('每个包需要且只能包含一个 SKILL.md')
  const root=entries[0].slice(0,-8)
  const resources=new Map()
  for(const [path,data] of files){
   if(!path.startsWith(root))reject('所有配套文件都应放在 SKILL.md 所在目录内')
   if(path!==entries[0])resources.set(path.slice(root.length),data)
  }
  const content=new TextDecoder('utf-8',{fatal:true}).decode(files.get(entries[0])).trim()
  if(!content||content.length>64000||content.includes('\0'))reject('SKILL.md 需为 1 至 64000 字符的 UTF-8 正文')
  const info=metadata(content)
  const name=info.name||root.split('/').at(-2)||content.match(/^#\s+(.+)$/m)?.[1]||''
  return {name:name.slice(0,64),description:info.description||'',content,resources,total}
 }catch(e){
  if(e instanceof PackageError)throw e
  throw Error('无法解析 Skill 包，请检查 ZIP 格式、文件路径和 UTF-8 编码')
 }finally{zip?.close()}
}
