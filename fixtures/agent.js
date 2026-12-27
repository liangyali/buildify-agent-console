import {createInterface} from 'node:readline'
const vision=process.argv.some(arg=>arg.endsWith('dsh-vision.patch.yml'))
let visionModel='deepseek-flash'
let turn = 0
let pending,sessionDir
for await (const line of createInterface({input:process.stdin})) {
  const {id,method,params,result} = JSON.parse(line)
  const send = obj => console.log(JSON.stringify({jsonrpc:'2.0',...obj}))
  const reply = result => send({id,result})
  const update = update => send({method:'session/update',params:{sessionId:'s',update}})
  if (method === 'initialize') reply({protocolVersion:1,agentCapabilities:{promptCapabilities:vision?{image:true}:process.argv.includes('--media')?{image:true,audio:true}:undefined,mcpCapabilities:{http:true}}})
  if (method === 'session/new' && process.argv.includes('--open-retry')){
    reply({sessionId:'s',models:{currentModelId:'buildify/fixture',availableModels:[{modelId:'buildify/fixture',name:'fixture'}]}})
    continue
  }
  if (method === 'session/new') sessionDir=params.cwd
  if (method === 'session/new') reply({sessionId:'s',models:vision||process.argv.includes('--dsh')?{currentModelId:visionModel,availableModels:['deepseek-flash','deepseek-v4-pro'].map(modelId=>({modelId,name:modelId}))}:process.argv.includes('--acp') ? {
    currentModelId:'auto',availableModels:[{modelId:'auto',name:'Auto'},{modelId:'pro',name:'Pro'}]
  } : undefined})
  if(method==='session/set_model'&&(vision||process.argv.includes('--dsh'))){visionModel=params.modelId;reply({});continue}
  if (method === 'session/set_model' && params.modelId === 'pro') reply({})
  if (method === 'session/prompt') {
    if(vision){
      update({sessionUpdate:'agent_message_chunk',content:{type:'text',text:visionModel+' '+params.prompt.map(p=>p.type).join(',')}})
      reply({stopReason:'end_turn'})
      continue
    }
    if(process.argv.includes('--media')){
      const summary=params.prompt.map(p=>p.type==='text'?p.text:p.type+':'+p.mimeType+':'+Buffer.from(p.data,'base64').length)
      update({sessionUpdate:'agent_message_chunk',content:{type:'text',text:summary.join('|')}})
      reply({stopReason:'end_turn'})
      continue
    }
    const prompt = params.prompt[0].text
    const text = prompt==='report-cwd' ? [process.cwd(),sessionDir,process.env.PWD].join('|') : prompt
    if (text.startsWith('expect-') && (process.env.AGUI_DSH_API_KEY !== text.slice(7)
        || process.env.DEEPSEEK_API_KEY || process.env.BRIDGE_TOKEN)) process.exit(3)
    if (text === 'last-line') {
      console.log('')
      update({sessionUpdate:'agent_message_chunk',content:{type:'text',text:'final'}})
      // Close the input handle too so Windows delivers EOF for the unterminated line.
      process.stdin.destroy()
      await new Promise(done=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,result:{stopReason:'end_turn'}}),done))
      break
    }
    if(text.endsWith('usage-demo')){
      update({sessionUpdate:'usage_update',used:800,size:8192})
      update({sessionUpdate:'usage_update',used:1024,size:8192})
      update({sessionUpdate:'agent_message_chunk',content:{type:'text',text:'usage ok'}})
      reply({stopReason:'end_turn',usage:text.endsWith('context-usage-demo')?null:{
        totalTokens:1024,inputTokens:700,outputTokens:24,cachedReadTokens:300,cachedWriteTokens:0,thoughtTokens:12,_meta:{hidden:'private'}
      }})
      continue
    }
    if(process.argv.includes('--open-retry')){
      const log='ERROR service=llm providerID=buildify small=false agent=build error=ECONNRESET sensitive'
      console.error(log.replace('small=false','small=true'))
      console.error(log)
      console.error(log)
      if(text==='recover'){
        await new Promise(resolve=>setTimeout(resolve,70))
        update({sessionUpdate:'agent_message_chunk',content:{type:'text',text:'resumed'}})
        reply({stopReason:'end_turn'})
      }else{
        await new Promise(resolve=>setTimeout(resolve,1100))
        console.error(log)
        await new Promise(resolve=>setTimeout(resolve,1100))
        console.error(log)
      }
      continue
    }
    if(text==='reject-model-demo'){
      const error={type:'error',status:400,error:{code:'model_not_found'}}
      update({sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Warning: Model metadata for test not found.\n\n'+JSON.stringify(error)}})
      reply({stopReason:'end_turn'})
      continue
    }
    if (text === 'hang') continue
    if(text==='empty-auth'||text==='empty-turn'||text==='recovered'){
      if(text!=='empty-turn')console.error('ERROR service=llm providerID=openai small=false error=Incorrect API key provided: sensitive')
      if(text==='recovered')update({sessionUpdate:'agent_message_chunk',content:{type:'text',text:'ok'}})
      reply({stopReason:'end_turn'})
      continue
    }
    if (text === 'exit') process.exit(2)
    pending = id
    if(text.endsWith('confirm-demo')){
      const toolCall={toolCallId:'file',kind:'read',title:'读取 README.md',toolName:'read_file',rawInput:{path:'README.md',limit:80,headers:{Authorization:'private'}}}
      update({...toolCall,sessionUpdate:'tool_call',status:'pending'})
      send({id:'confirm',method:'session/request_permission',params:{sessionId:'s',toolCall,options:[
        {kind:'allow_always',optionId:'all',name:'Always'},
        ...(text.endsWith('permanent-confirm-demo')?[]:[{kind:'allow_once',optionId:'once',name:'Once'}]),
        {kind:'reject_once',optionId:'no',name:'Reject'}
      ]}})
      continue
    }
    if(text.endsWith('activity-demo')){
      for(let i=0;i<3;i++)update({sessionUpdate:'agent_thought_chunk',content:{type:'text',text:'private'}})
      await new Promise(resolve=>setTimeout(resolve,300))
      const plan=status=>update({sessionUpdate:'plan',entries:[{content:'检查项目文件',status}]})
      plan('in_progress')
      update({sessionUpdate:'tool_call',kind:'read',title:'README.md',toolCallId:'a',status:'in_progress',rawInput:'private'})
      update({sessionUpdate:'tool_call',kind:'execute',title:'API_KEY=private',toolCallId:'b',status:'pending'})
      await new Promise(resolve=>setTimeout(resolve,350))
      update({sessionUpdate:'tool_call_update',toolCallId:'a',status:'completed',content:[{type:'content',content:{type:'text',text:'private'}}]})
      plan('completed')
    }
    for (const part of [text,String(++turn)])
      update({sessionUpdate:'agent_message_chunk',content:{type:'text',text:part}})
    send({id:'ask',method:'session/request_permission',params:{toolCall:{toolCallId:'b'}}})
  }
  if(id==='confirm'){
    const selected=result.outcome.optionId
    if(selected==='once')update({sessionUpdate:'tool_call_update',toolCallId:'file',status:'completed'})
    update({sessionUpdate:'agent_message_chunk',content:{type:'text',text:selected||'cancelled'}})
    send({id:pending,result:{stopReason:'end_turn'}})
  }
  if (id === 'ask' && result.outcome.outcome === 'cancelled')
    send({id:pending,result:{stopReason:'end_turn'}})
}
