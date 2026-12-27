import {randomUUID} from 'node:crypto'
import {Worker} from 'node:worker_threads'

const maxBytes=8*1024*1024
const formats={
 png:'image/png',jpg:'image/jpeg',webp:'image/webp',gif:'image/gif',wav:'audio/wav',mp3:'audio/mpeg',
 txt:'text/plain',md:'text/markdown',csv:'text/csv',json:'application/json',pdf:'application/pdf',
 docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
}
const binaries=new Set(['png','jpg','webp','gif','wav','mp3','pdf','docx','xlsx'])
const aliases={'image/jpg':'image/jpeg','audio/x-wav':'audio/wav','audio/mp3':'audio/mpeg','text/x-markdown':'text/markdown',
 'application/javascript':'text/javascript','text/javascript':'text/javascript','application/xml':'text/xml'}
function fail(message,status=422){throw Object.assign(Error(message),{status})}
function decode(data){
 if(typeof data!=='string'||!data||data.length>Math.ceil(maxBytes/3)*4||data.length%4||!/^[a-zA-Z0-9+/]+={0,2}$/.test(data))fail('请提供有效的 Base64 附件')
 return Buffer.from(data,'base64')
}
function sniff(bytes){
 const head=bytes.subarray(0,12).toString('latin1')
 if(head.startsWith('\x89PNG\r\n\x1a\n'))return 'png'
 if(head.startsWith('\xff\xd8\xff'))return 'jpg'
 if(head.startsWith('RIFF')&&head.endsWith('WEBP'))return 'webp'
 if(head.startsWith('GIF87a')||head.startsWith('GIF89a'))return 'gif'
 if(head.startsWith('RIFF')&&head.endsWith('WAVE'))return 'wav'
 if(head.startsWith('%PDF-'))return 'pdf'
}
function utf8(bytes){
 try{
  const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
  return text.includes('\0')?null:text
 }catch{return null}
}
function file({name,mimeType,data,bytes},kind){
 if(!bytes)bytes=decode(data)
 if(!bytes.length||bytes.length>maxBytes)fail('附件必须非空且不超过 8 MiB',413)
 if(name!=null&&(typeof name!=='string'||!name.trim()||name.length>180||/[\\/\x00-\x1f\x7f]/.test(name)))fail('附件名称无效')
 let mime=typeof mimeType==='string'?mimeType.split(';')[0].trim().toLowerCase():''
 const ext=name?.includes('.')?name.split('.').pop().toLowerCase():''
 const mapped=ext==='jpeg'?'jpg':ext
 if(!mime||mime==='application/octet-stream')mime=formats[mapped]||''
 if(ext==='csv'&&mime==='application/vnd.ms-excel')mime='text/csv'
 mime=aliases[mime]||mime
 let format=Object.keys(formats).find(k=>formats[k]===mime)
 if(!binaries.has(format))format=sniff(bytes)||format
 if(binaries.has(format)){
  mime=formats[format]
  const type=mime.startsWith('image/')?'image':mime.startsWith('audio/')?'audio':'file'
  if(kind&&kind!=='file'&&kind!==type)fail('附件类型与内容不匹配')
  const head=bytes.subarray(0,12).toString('latin1')
  const valid={png:head.startsWith('\x89PNG\r\n\x1a\n'),jpg:head.startsWith('\xff\xd8\xff'),webp:head.startsWith('RIFF')&&head.endsWith('WEBP'),
   gif:head.startsWith('GIF87a')||head.startsWith('GIF89a'),wav:head.startsWith('RIFF')&&head.endsWith('WAVE'),
   mp3:head.startsWith('ID3')||bytes[0]===255&&(bytes[1]&224)===224,pdf:head.startsWith('%PDF-'),
   docx:head.startsWith('PK\x03\x04'),xlsx:head.startsWith('PK\x03\x04')}
  if(valid[format]===false)fail('附件文件头与声明的格式不符')
  return {fileId:'file_'+randomUUID(),type,name:name||'attachment.'+format,mimeType:mime,size:bytes.length,bytes,format}
 }
 if(mime.startsWith('image/')||mime.startsWith('audio/')||kind==='image'||kind==='audio')
  fail('不支持该图片或音频格式，请使用 PNG、JPEG、WebP、GIF、MP3 或 WAV',415)
 if(kind&&kind!=='file')fail('附件类型与内容不匹配')
 const text=utf8(bytes)
 format=text==null?'bin':'txt'
 if(format==='txt'&&!(mime.startsWith('text/')||mime==='application/json'||mime==='application/javascript'||mime==='application/xml'))
  mime=formats[mapped]||'text/plain'
 if(format==='bin')mime=mime||'application/octet-stream'
 return {fileId:'file_'+randomUUID(),type:'file',name:name||(format==='bin'?'attachment.bin':'attachment.txt'),mimeType:mime,size:bytes.length,bytes,format}
}
function extract({format,bytes}){
 if(format==='bin')return '这是二进制附件，无法提取文字。'
 if(!['pdf','docx','xlsx'].includes(format)){
  const text=utf8(bytes)
  if(text==null)fail('文本附件必须为 UTF-8 编码')
  return text
 }
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('../../adapters/files/extract.js',import.meta.url),{workerData:{format,bytes},resourceLimits:{maxOldGenerationSizeMb:160}})
  const timer=setTimeout(()=>finish({error:'解析附件超时，请拆分后重试'}),15000)
  let done=false
  function finish({text,error}){
   if(done)return
   done=true
   clearTimeout(timer)
   worker.terminate()
   if(error)reject(Object.assign(Error(error),{status:422}))
   else resolve(text)
  }
  worker.once('message',finish)
  worker.once('error',()=>finish({error:'文档读取失败，请检查文件或安装附件解析依赖'}))
  worker.once('exit',()=>finish({error:'文档解析中断'}))
 })
}

export function fileStore(db){
 db.exec(`
  PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS attachments(fileId TEXT PRIMARY KEY, principal TEXT NOT NULL, name TEXT NOT NULL,
    mimeType TEXT NOT NULL, size INTEGER NOT NULL, bytes BLOB NOT NULL, expires INTEGER);
  CREATE TABLE IF NOT EXISTS turn_files(turn INTEGER REFERENCES turns(id) ON DELETE CASCADE,
    fileId TEXT REFERENCES attachments(fileId) ON DELETE CASCADE, PRIMARY KEY(turn,fileId));
  CREATE INDEX IF NOT EXISTS file_links ON turn_files(fileId);
  CREATE TRIGGER IF NOT EXISTS clean_attachment AFTER DELETE ON turn_files BEGIN
   DELETE FROM attachments WHERE fileId=OLD.fileId AND NOT EXISTS(SELECT 1 FROM turn_files WHERE fileId=OLD.fileId);
  END;
 `)
 const cleanup=()=>db.prepare('DELETE FROM attachments WHERE expires<=?').run(Date.now())
 cleanup()
 const timer=setInterval(()=>{
  try{cleanup()}catch{console.error('未能清理过期附件，将在下一轮重试')}
 },60000).unref()
 const add=db.prepare('INSERT INTO attachments VALUES(?,?,?,?,?,?,?)')
 function save(f,principal,expires=null){
  add.run(f.fileId,principal,f.name,f.mimeType,f.size,f.bytes,expires)
 }
 function get(fileId,principal,admin=false){
  if(typeof fileId!=='string')fail('需要 fileId')
  const row=db.prepare('SELECT * FROM attachments WHERE fileId=? AND (principal=? OR (? AND expires IS NULL)) AND (expires IS NULL OR expires>?)').get(fileId,principal,+admin,Date.now())
  if(!row)fail('附件不存在、无权访问或已过期',404)
  return row
 }
 async function handle(req,res,reply,principal,id,admin,preview=false){
  try{
   if(id){
    if(!['GET','DELETE'].includes(req.method))return reply(405,'Method not allowed')
    const row=get(id,principal,admin)
    if(req.method==='DELETE'){
     db.prepare('DELETE FROM attachments WHERE fileId=?').run(id)
     return reply(204,null)
    }
    const disposition=preview&&['image/png','image/jpeg','image/webp','image/gif'].includes(row.mimeType)?'inline':'attachment'
    res.writeHead(200,{'Content-Type':row.mimeType,'Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'Cache-Control':'no-store','Content-Disposition':disposition+"; filename*=UTF-8''"+encodeURIComponent(row.name)})
    return res.end(row.bytes)
   }
   if(req.method!=='POST'||admin)return reply(405,'Method not allowed')
   const chunks=[]
   let size=0
   for await(const chunk of req){
    if((size+=chunk.length)>maxBytes)fail('单个附件最多 8 MiB',413)
    chunks.push(chunk)
   }
   let name
   try{name=decodeURIComponent(req.headers['x-file-name']||'')}catch{fail('X-File-Name 编码无效')}
   const f=file({name:name||undefined,mimeType:req.headers['content-type'],bytes:Buffer.concat(chunks)})
   cleanup()
   if(db.prepare('SELECT coalesce(sum(size),0) AS size FROM attachments WHERE principal=? AND expires IS NOT NULL').get(principal).size+size>64*1024*1024)fail('待发送附件已满，请先删除未使用的附件',413)
   const expiresAt=Date.now()+3600000
   save(f,principal,expiresAt)
   const {fileId,type,mimeType}=f
   return reply(201,{fileId,url:'/files/'+fileId,type,mimeType,name:f.name,size,expiresAt})
  }catch(e){return reply(e.status||500,e.status?e.message:'附件处理失败')}
 }
 return {handle,get,close:()=>clearInterval(timer),
  link(turn,files,principal){
   for(const f of files){
    if(f.uploaded){
     get(f.fileId,principal)
     db.prepare('UPDATE attachments SET expires=NULL WHERE fileId=?').run(f.fileId)
    }else save(f,principal)
    db.prepare('INSERT OR IGNORE INTO turn_files VALUES(?,?)').run(turn,f.fileId)
   }
  },
  list:turn=>db.prepare("SELECT fileId,'/files/' || fileId AS url,name,mimeType,size FROM attachments JOIN turn_files USING(fileId) WHERE turn=? ORDER BY turn_files.rowid").all(turn)
 }
}

export async function prepareMessage(content,store,principal){
 const files=[],blocks=[],texts=[]
 let size=0,chars=0
 for(const part of content){
  if(part?.type==='text'&&typeof part.text==='string'){
   if(part.text.trim()){texts.push(part.text);blocks.push({type:'text',text:part.text})}
   continue
  }
  if(!['image','audio','file'].includes(part?.type))fail('消息仅支持 text、image、audio 和 file')
  if(files.length>=6)fail('每轮最多 6 个附件',413)
  if([part.fileId,part.data,part.url].filter(v=>v!=null).length!==1)fail('请指定唯一的 fileId、data 或 url')
  let f
  const localId=part.fileId??(typeof part.url==='string'?/^\/files\/(file_[a-f0-9-]{36})$/.exec(part.url)?.[1]:undefined)
  if(localId!=null){
   if(!store)fail('当前服务未启用上传功能')
   const row=store.get(localId,principal)
   f={...file({...row,bytes:Buffer.from(row.bytes)},part.type),fileId:row.fileId,uploaded:true}
  }else if(part.url!=null){
   if(!store||part.type!=='image'||typeof part.url!=='string'||part.url.length>4096)fail('仅图片支持远程地址')
   let remote
   try{remote=await (await import('../../adapters/files/remote.js')).imageUrl(part.url,maxBytes)}
   catch{fail('图片获取失败，请使用可直接访问的公网 HTTPS 图片或上传文件')}
   f=file({...remote,name:part.name},'image')
  }else f=file({name:part.name,data:part.data,mimeType:part.mimeType},part.type)
  if((size+=f.size)>maxBytes)fail('每轮附件合计最多 8 MiB',413)
  files.push(f)
  if(f.type==='file'){
   const text=await extract(f)
   if(f.format!=='bin'&&!text.trim())fail('附件中没有可读取的文字，扫描件请转换为图片发送')
   if((chars+=text.length)>160000)fail('附件文字超过 16 万字符，请拆分',413)
   blocks.push({type:'text',text:'[附件 '+JSON.stringify(f.name)+']\n'+text+'\n[附件结束]'})
  }else blocks.push({type:f.type,data:f.bytes.toString('base64'),mimeType:f.mimeType})
 }
 if(!files.length&&!texts.length)fail('请输入消息或选择附件')
 return {files,blocks,question:texts.join('\n')||files.map(f=>f.name).join('、')}
}
