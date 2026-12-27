import {createServer} from 'node:http'
import {timingSafeEqual} from 'node:crypto'
import {ProxyAgent} from 'undici'

// Codex CLI only speaks the Responses API. This loopback bridge lets a Codex
// session use a Chat Completions provider: it converts each /responses request,
// streams the reply back as Responses events, and keeps the key in this process.
const limit=32*1024*1024
const roles={developer:'system',system:'system',user:'user',assistant:'assistant'}

function parts(content){
  if(typeof content==='string')return content
  const list=(Array.isArray(content)?content:[]).map(p=>{
    if(p?.type==='input_text'||p?.type==='output_text'||p?.type==='text')return {type:'text',text:String(p.text??'')}
    if(p?.type==='input_image'&&typeof p.image_url==='string')return {type:'image_url',image_url:{url:p.image_url}}
    if(p?.type==='refusal')return {type:'text',text:String(p.refusal??'')}
    return null
  }).filter(Boolean)
  return list
}
const plain=list=>typeof list==='string'?list:list.every(p=>p.type==='text')?list.map(p=>p.text).join(''):list
const outputText=output=>typeof output==='string'?output:Array.isArray(output)?output.map(p=>p?.text??'').join(''):JSON.stringify(output??'')

export function chatRequest(body){
  const messages=[]
  let reasoning=''
  const items=typeof body.input==='string'?[{type:'message',role:'user',content:body.input}]:Array.isArray(body.input)?body.input:[]
  if(typeof body.instructions==='string'&&body.instructions)messages.push({role:'system',content:body.instructions})
  for(const item of items){
    if(item?.type==='reasoning'){
      reasoning+=(item.summary||[]).map(s=>s?.text||'').join('')+(item.content||[]).map(s=>s?.text||'').join('')
    }else if(item?.type==='message'){
      const role=roles[item.role]||'user'
      const content=plain(parts(item.content))
      const last=messages.at(-1)
      if(role==='assistant'&&reasoning&&last?.role==='assistant'&&!last.tool_calls){
        last.reasoning_content=reasoning
        reasoning=''
      }
      // Merge neighbouring turns of the same role; some providers reject them.
      if(last?.role===role&&role!=='assistant'&&typeof last.content==='string'&&typeof content==='string')last.content+='\n\n'+content
      else messages.push({role,content})
    }else if(item?.type==='function_call'){
      const call={id:item.call_id,type:'function',function:{name:item.name,arguments:item.arguments||''}}
      const last=messages.at(-1)
      if(last?.role==='assistant'&&last.tool_calls)last.tool_calls.push(call)
      else messages.push({role:'assistant',content:null,tool_calls:[call],...(reasoning?{reasoning_content:reasoning}:{})})
      reasoning=''
    }else if(item?.type==='function_call_output'){
      messages.push({role:'tool',tool_call_id:item.call_id,content:outputText(item.output)})
    }
  }
  const tools=[]
  for(const tool of body.tools||[]){
    const add=(t,name)=>tools.push({type:'function',function:{name,description:t.description||'',parameters:t.parameters||{type:'object',properties:{}}}})
    if(tool?.type==='function')add(tool,tool.name)
    // Chat APIs have no tool namespaces. Codex resolves a bare nested name.
    else if(tool?.type==='namespace')for(const t of tool.tools||[])if(t?.type==='function')add(t,t.name)
  }
  // Providers differ on stream_options and parallel_tool_calls, so send only widely accepted fields.
  const request={model:body.model,messages,stream:true}
  if(tools.length){
    request.tools=tools
    if(typeof body.tool_choice==='string')request.tool_choice=body.tool_choice
  }
  return request
}

const usageOf=u=>u?{input_tokens:u.prompt_tokens??0,output_tokens:u.completion_tokens??0,total_tokens:u.total_tokens??(u.prompt_tokens??0)+(u.completion_tokens??0),
  input_tokens_details:{cached_tokens:u.prompt_tokens_details?.cached_tokens??0},output_tokens_details:{reasoning_tokens:u.completion_tokens_details?.reasoning_tokens??0}}:undefined

// Yields parsed Chat Completions stream chunks.
async function* chunks(response){
  const decoder=new TextDecoder()
  let buffer=''
  for await(const piece of response.body){
    buffer+=decoder.decode(piece,{stream:true})
    let cut
    while((cut=buffer.search(/\r?\n\r?\n/))>=0){
      const block=buffer.slice(0,cut)
      buffer=buffer.slice(cut+(buffer[cut]==='\r'?4:2))
      const data=block.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n')
      if(!data||data==='[DONE]')continue
      yield JSON.parse(data)
    }
  }
}

async function relay(res,upstream,model){
  const id='resp_'+Date.now().toString(36)
  let seq=0
  const send=(type,fields)=>res.write('event: '+type+'\ndata: '+JSON.stringify({type,sequence_number:seq++, ...fields})+'\n\n')
  const base={id,object:'response',created_at:Math.floor(Date.now()/1000),model,status:'in_progress',output:[]}
  res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache'})
  send('response.created',{response:base})
  send('response.in_progress',{response:base})
  const output=[]
  let index=0,text=null,think=null,finish=null,usage
  const calls=[]
  const openThink=()=>{
    think={id:'rs_'+id,text:''}
    send('response.output_item.added',{output_index:index,item:{id:think.id,type:'reasoning',summary:[]}})
  }
  const closeThink=()=>{
    if(!think)return
    const item={id:think.id,type:'reasoning',summary:[{type:'summary_text',text:think.text}]}
    send('response.output_item.done',{output_index:index++,item})
    output.push(item)
    think=null
  }
  const openText=()=>{
    closeThink()
    text={id:'msg_'+id,text:''}
    send('response.output_item.added',{output_index:index,item:{id:text.id,type:'message',status:'in_progress',role:'assistant',content:[]}})
    send('response.content_part.added',{item_id:text.id,output_index:index,content_index:0,part:{type:'output_text',text:'',annotations:[]}})
  }
  const closeText=()=>{
    if(!text)return
    const where={item_id:text.id,output_index:index,content_index:0}
    send('response.output_text.done',{...where,text:text.text})
    send('response.content_part.done',{...where,part:{type:'output_text',text:text.text,annotations:[]}})
    const item={id:text.id,type:'message',status:'completed',role:'assistant',content:[{type:'output_text',text:text.text,annotations:[]}]}
    send('response.output_item.done',{output_index:index++,item})
    output.push(item)
    text=null
  }
  try{
    for await(const chunk of chunks(upstream)){
      if(chunk.usage)usage=chunk.usage
      if(chunk.error)throw Error('upstream')
      const choice=chunk.choices?.[0]
      if(!choice)continue
      const delta=choice.delta||{}
      const thought=delta.reasoning_content??delta.reasoning
      if(typeof thought==='string'&&thought){
        if(!think&&!text)openThink()
        if(think){
          think.text+=thought
          send('response.reasoning_summary_text.delta',{item_id:think.id,output_index:index,summary_index:0,delta:thought})
        }
      }
      if(typeof delta.content==='string'&&delta.content){
        if(!text)openText()
        text.text+=delta.content
        send('response.output_text.delta',{item_id:text.id,output_index:index,content_index:0,delta:delta.content})
      }
      for(const [position,call] of (delta.tool_calls||[]).entries()){
        closeThink()
        closeText()
        // Most providers number parallel calls; a few only send the id.
        const known=call.id?calls.findIndex(c=>c?.call_id===call.id):-1
        const slot=call.index??(known>=0?known:calls.filter(Boolean).length+position)
        let state=calls[slot]
        if(!state){
          state=calls[slot]={slot,id:'fc_'+id+'_'+slot,call_id:call.id||'call_'+id+'_'+slot,name:'',args:'',at:index+calls.filter(Boolean).length}
          send('response.output_item.added',{output_index:state.at,item:{id:state.id,type:'function_call',status:'in_progress',call_id:state.call_id,name:'',arguments:''}})
        }
        if(call.id)state.call_id=call.id
        if(call.function?.name&&!state.name)state.name=call.function.name
        if(call.function?.arguments){
          state.args+=call.function.arguments
          send('response.function_call_arguments.delta',{item_id:state.id,output_index:state.at,delta:call.function.arguments})
        }
      }
      if(choice.finish_reason)finish=choice.finish_reason
    }
    closeThink()
    closeText()
    for(const state of calls.filter(Boolean)){
      send('response.function_call_arguments.done',{item_id:state.id,output_index:state.at,arguments:state.args})
      const item={id:state.id,type:'function_call',status:'completed',call_id:state.call_id,name:state.name,arguments:state.args}
      send('response.output_item.done',{output_index:state.at,item})
      output.push(item)
    }
    const incomplete=finish==='length'
    send(incomplete?'response.incomplete':'response.completed',{response:{...base,status:incomplete?'incomplete':'completed',output,
      ...(incomplete?{incomplete_details:{reason:'max_output_tokens'}}:{}),usage:usageOf(usage)}})
  }catch{
    send('response.failed',{response:{...base,status:'failed',output,error:{code:'upstream_error',message:'模型服务的流式响应中断'}}})
  }
  res.end()
}

function proxyFor(url){
  const env=process.env
  const list=(env.NO_PROXY||env.no_proxy||'').split(/[\s,]+/).filter(Boolean)
  const host=url.hostname
  if(list.includes('*')||list.some(entry=>{
    const name=entry.replace(/:\d+$/,'').replace(/^\*?\.?/,'')
    return host===name||host.endsWith('.'+name)
  }))return
  const proxy=url.protocol==='https:'?(env.HTTPS_PROXY||env.https_proxy):(env.HTTP_PROXY||env.http_proxy)
  const all=proxy||env.ALL_PROXY||env.all_proxy
  if(all&&/^https?:/.test(all))return new ProxyAgent(all)
}

export async function chatBridge({baseUrl,key,modelDirect:direct}){
  const target=baseUrl.replace(/\/+$/,'').replace(/\/chat\/completions$/i,'')+'/chat/completions'
  const secret=Buffer.from('Bearer '+key)
  const dispatchers=[]
  const server=createServer(async(req,res)=>{
    const reply=(status,message)=>{
      res.writeHead(status,{'content-type':'application/json'})
      res.end(JSON.stringify({error:{message,type:'bridge_error'}}))
    }
    const auth=Buffer.from(String(req.headers.authorization||''))
    if(auth.length!==secret.length||!timingSafeEqual(auth,secret))return reply(401,'Unauthorized')
    if(req.method!=='POST'||!/^\/v1\/responses\/?$/.test(req.url))return reply(404,'Not found')
    let body
    try{
      const pieces=[]
      let size=0
      for await(const piece of req){
        size+=piece.length
        if(size>limit)return reply(413,'Request too large')
        pieces.push(piece)
      }
      body=JSON.parse(Buffer.concat(pieces).toString())
    }catch{return reply(400,'Invalid JSON')}
    const abort=new AbortController()
    res.once('close',()=>abort.abort())
    let upstream
    try{
      const url=new URL(target)
      const dispatcher=direct?undefined:proxyFor(url)
      if(dispatcher)dispatchers.push(dispatcher)
      upstream=await fetch(url,{method:'POST',signal:abort.signal,redirect:'error',dispatcher,
        headers:{'content-type':'application/json',accept:'text/event-stream',authorization:'Bearer '+key},
        body:JSON.stringify(chatRequest(body))})
    }catch{
      if(!res.destroyed)reply(502,'无法连接模型服务')
      return
    }
    // Pass the status through so Codex reports authentication, quota and rate limits.
    if(!upstream.ok){
      await upstream.body?.cancel()
      return reply(upstream.status,'模型服务 HTTP '+upstream.status)
    }
    await relay(res,upstream,body.model)
  })
  await new Promise((resolve,reject)=>{
    server.once('error',reject)
    server.listen(0,'127.0.0.1',resolve)
  })
  let closed=false
  return {baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',close(){
    if(closed)return
    closed=true
    server.close()
    server.closeAllConnections()
    for(const d of dispatchers)d.close().catch(()=>{})
  }}
}
