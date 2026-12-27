import {parentPort,workerData} from 'node:worker_threads'
import {fromBufferPromise} from 'yauzl'
import {SaxesParser} from 'saxes'

const {format,bytes}=workerData
let text=''
function add(s){
 if(text.length+s.length>160000)throw Error('limit')
 text+=s
}
async function pdf(){
 const {getDocumentProxy}=await import('unpdf')
 const doc=await getDocumentProxy(bytes,{isEvalSupported:false,useSystemFonts:false,verbosity:0})
 try{
  if(doc.numPages>200)throw Error('limit')
  for(let n=1;n<=doc.numPages;n++){
   const page=await doc.getPage(n)
   const {items}=await page.getTextContent()
   for(const item of items)if(item.str)add(item.str+(item.hasEOL?'\n':' '))
   add('\n')
   page.cleanup()
  }
 }finally{await doc.loadingTask.destroy()}
}
function parse(xml,open,chunk,close){
 const parser=new SaxesParser()
 parser.on('doctype',()=>{throw Error('doctype')})
 parser.on('opentag',open)
 parser.on('text',chunk)
 parser.on('cdata',chunk)
 parser.on('closetag',node=>close(node.name))
 parser.write(xml).close()
}
async function office(){
 const zip=await fromBufferPromise(Buffer.from(bytes),{strictFileNames:true})
 const parts=new Map()
 let remaining=12*1024*1024
 try{
  if(zip.entryCount>2000)throw Error('limit')
  for await(const entry of zip.eachEntry()){
   const name=entry.fileName
   if(format==='docx'?name!=='word/document.xml':!/^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/.test(name))continue
   if(entry.uncompressedSize>remaining||entry.isEncrypted())throw Error('limit')
   const chunks=[]
   for await(const chunk of await zip.openReadStreamPromise(entry)){
    remaining-=chunk.length
    if(remaining<0)throw Error('limit')
    chunks.push(chunk)
   }
   parts.set(name,Buffer.concat(chunks).toString('utf8'))
  }
 }finally{zip.close()}
 if(format==='docx'){
  let reading=false
  parse(parts.get('word/document.xml')||'',({name})=>{
   reading=name==='w:t'
   if(name==='w:tab')add('\t')
   if(name==='w:br')add('\n')
  },s=>{if(reading)add(s)},name=>{
   reading=false
   if(name==='w:p')add('\n')
  })
  return
 }
 const strings=[]
 let value='',read=false,type,ref=''
 if(parts.has('xl/sharedStrings.xml'))parse(parts.get('xl/sharedStrings.xml'),({name})=>{
  if(name==='si')value=''
  read=name==='t'
 },s=>{if(read)value+=s},name=>{
  read=false
  if(name==='si')strings.push(value)
 })
 for(const [name,xml] of parts){
  if(!name.startsWith('xl/worksheets'))continue
  let started=false
  parse(xml,node=>{
   if(node.name==='c'){type=node.attributes.t;ref=node.attributes.r||'';value=''}
   read=node.name==='v'||node.name==='t'
  },s=>{if(read)value+=s},tag=>{
   read=false
   if(tag==='c'&&value){
    if(!started){add('\n['+name.slice(14,-4)+']\n');started=true}
    add(ref+'='+(type==='s'?strings[Number(value)]??'':value)+'\t')
   }
   if(tag==='row')add('\n')
  })
 }
}
try{
 if(format==='pdf')await pdf()
 else await office()
 parentPort.postMessage({text:text.trim()})
}catch(e){
 parentPort.postMessage({error:e.message==='limit'?'文档过大，请拆分后重试':'文档解析失败，请检查格式或移除密码'})
}
