const allowed = new Set(['model','reasoning_effort','collaboration_mode'])
export class OptionError extends Error {}

function shortName(value) {
  try {
    const pair = JSON.parse(value)
    if (Array.isArray(pair) && pair.length === 2 && typeof pair[1] === "string") return pair[1]
  } catch {}
  return value
}

export function choices(session) {
  const supported = (Array.isArray(session.options)?session.options:[]).filter(o => allowed.has(o?.id) && Array.isArray(o.options))
  const models = session.legacyModels
  if (Array.isArray(models?.availableModels) && models.availableModels.length && !supported.some(o=>o.id === 'model')) {
    supported.push({id:'model',name:'Model',currentValue:models.currentModelId,
      options:models.availableModels.map(m=>({name:m.name,value:m.modelId}))})
  }
  return supported.map(o => {
    const items = o.options.flatMap(group => group?.options ?? [group]).filter(item=>typeof item?.value==='string' && item.value)
    const aliases=new Map()
    for(const item of items){
      const key=shortName(item.value)
      aliases.set(key,(aliases.get(key)||0)+1)
    }
    const options = items.map(({name,value}) => {
      const alias = o.id === 'model' ? shortName(value) : value
      const unique = aliases.get(alias) === 1
      return {name,value:unique ? alias : value,acpValue:value}
    })
    return {id:o.id,name:o.name,options,
      currentValue:options.find(item => item.acpValue === o.currentValue)?.value ?? o.currentValue}
  })
}

export async function configure(session, props) {
  // A model change may replace the available reasoning levels.
  for (const id of allowed) {
    if (!Object.hasOwn(props,id)) continue
    const option = choices(session).find(o => o.id === id)
    const item = option?.options.find(x => x.value === props[id] || x.acpValue === props[id])
    if (!item) throw new OptionError('Unsupported ' + id + '. Check /options')
    if (option.currentValue === item.value) continue
    if (id === 'model' && session.legacyModels && !session.options.some(o=>o.id==='model' && Array.isArray(o.options))) {
      await session.request('session/set_model',{sessionId:session.id,modelId:item.acpValue})
      session.legacyModels.currentModelId = item.acpValue
      continue
    }
    const result = await session.request('session/set_config_option',
      {sessionId:session.id,configId:id,value:item.acpValue})
    if (Array.isArray(result?.configOptions)) session.options = result.configOptions
    if (!session.options.some(o => o.id === id && o.currentValue === item.acpValue))
      throw new OptionError('Agent did not confirm ' + id)
  }
}

// A short model name alone cannot identify the intended DSH provider.
export async function selectProviderModel(session,engine,model){
  const option=choices(session).find(x=>x.id==='model')
  const mismatch=()=>new OptionError('引擎未确认所选服务商模型，请检查协议、模型 ID 或 CLI 版本')
  if(!option)throw mismatch()
  if(engine==='dsh'){
    const provider=session.providerProtocol==='deepseek'?'deepseek-official':'buildify'
    const pair=JSON.stringify([provider,model])
    if(!option.options.some(item=>item.acpValue===pair))throw mismatch()
    await configure(session,{model:pair})
    const raw=session.options?.find(o=>o.id==='model'&&Array.isArray(o.options))
    if((raw?.currentValue??session.legacyModels?.currentModelId)!==pair)throw mismatch()
    return
  }
  if(engine==='kimi'){
    if(!option.options.some(x=>x.value==='__kimi_env_model__'&&x.name===model))throw mismatch()
    return configure(session,{model:'__kimi_env_model__'})
  }
  const id=['piagent','opencode','qoder'].includes(engine)?'buildify/'+model:model
  const match=option.options.find(x=>x.acpValue===id||engine==='qwen'&&qwenModel(x,model)||engine==='workbuddy'&&(
    x.acpValue===model||x.acpValue==='custom-local:'+model||x.value===model||x.name===model
  ))
  if(match)return configure(session,{model:match.acpValue})
  const current=option.currentValue
  if(current===id||engine==='qwen'&&qwenRuntimeId(current,model)||engine==='workbuddy'&&(current===model||current==='custom-local:'+model))return
  throw mismatch()
}

// Qwen Code 0.32 reports runtime IDs such as $runtime|openai|deepseek-flash(openai).
function qwenRuntimeId(value,model){
  if(value===model)return true
  const match=/^\$runtime\|([^|]+)\|(.+)\(\1\)$/.exec(value||'')
  return !!match&&match[2]===model
}
function qwenModel(item,model){
  return qwenRuntimeId(item.acpValue,model)||qwenRuntimeId(item.value,model)||item.name===model
}
