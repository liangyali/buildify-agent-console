// Treat provider payloads as untrusted. Only display known operational fields.
const hidden='已隐藏敏感信息'
const sensitive=/authorization|bearer\s|token|password|passwd|secret|api[-_ ]?key|cookie|credential|private[-_ ]?key|sk-[\w-]{8}|gh[pousr]_|AKIA[A-Z0-9]{16}|:\/\/[^/\s]+@|密钥|密码|凭证|--(?:user|auth|header)\b|(?:^|\s)-[uHp]\s|[?&][^\s=]+=|\b[A-Z_][A-Z_0-9]*=\S|[\w+-]{48,}/i
export function label(value){
 if(typeof value!=='string')return
 if(sensitive.test(value))return hidden
 return value.replace(/\s+/g,' ').trim().slice(0,200)
}
const fields=/^(?:file_?path|file|path|paths|dir|directory|cwd|work_?dir|root|command|cmd|query|pattern|glob|url|method|limit|offset|line|start_?line|end_?line|timeout(?:_?ms)?|recursive|include|exclude|sort|page|count|mode|language|repo|branch|ref|server|tool|name|tool_?name)$/i
function preview(value){
 if(typeof value==='number'||typeof value==='boolean')return String(value)
 if(typeof value!=='string')return '已省略'
 if(sensitive.test(value)||/[\r\n]/.test(value))return hidden
 return value.length>400?value.slice(0,400)+'…':value
}
export function identifyTool(update,pi){
 const {rawInput:input,_meta:meta,title,kind}=update
 const candidates=[update.toolName,update.name,meta?.toolName,meta?.claudeCode?.toolName,input?.toolName,input?.tool,input?.function?.name]
 if(input?.arguments||input?.parameters)candidates.push(input.name)
 if(pi&&kind==='execute')candidates.push('bash')
 if(typeof title==='string'&&!title.includes('.'))candidates.push(title)
 const name=candidates.find(v=>typeof v==='string'&&/^[\w.:-]{1,100}$/.test(v)&&!sensitive.test(v))
 return name
}
export function toolPreview(update,pi){
 const {rawInput,input,locations,_meta,kind,title}=update
 let args=rawInput??input??update.arguments
 if(typeof args==='string'&&args.length<=16384&&args.trimStart().startsWith('{')){
  try{args=JSON.parse(args)}catch{return []}
 }
 const rows=new Map()
 function add(key,value){
  if(rows.size>=12||value==null||rows.has(key))return
  const safe=/^[\w.-]{1,64}$/.test(key)&&!sensitive.test(key)
  if(!safe){rows.set('敏感参数',hidden);return}
  if(!fields.test(key)){
   rows.set(key,typeof value==='string'?'已省略 · '+value.length+' 字符':'已省略')
   return
  }
  if(Array.isArray(value)){
   const values=value.slice(0,8).map(preview)
   const joined=values.join(' ')
   rows.set(key,values.includes(hidden)?hidden:preview(joined)+(value.length>8?'…':''))
  }else rows.set(key,preview(value))
 }
 if(args&&typeof args==='object'&&!Array.isArray(args)){
  const nested=args.arguments??args.parameters??args.function?.arguments
  const data=nested&&typeof nested==='object'&&!Array.isArray(nested)?nested:args
  for(const key of Object.keys(data).slice(0,12))add(key,data[key])
 }else if(args!=null)add('input',args)
 if(pi&&kind==='execute'&&title&&title!=='bash'&&!rows.has('cmd'))add('command',title)
 add('cwd',_meta?.terminal_info?.cwd)
 if(Array.isArray(locations)&&locations[0]){
  if(!rows.has('file_path')&&!rows.has('filePath'))add('path',locations[0].path)
  add('line',locations[0].line)
 }
 return [...rows]
}
