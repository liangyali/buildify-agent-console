export function endpoint(raw){
  if(typeof raw!=='string'||raw.length>2048||/[?#\\\x00-\x1f]/.test(raw))throw Error('请填写有效的模型服务地址')
  let url
  try{url=new URL(raw.trim())}catch{throw Error('请填写有效的模型服务地址')}
  const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname)
  if(url.username||url.password||!(url.protocol==='https:'||local&&url.protocol==='http:'))
    throw Error('请使用 HTTPS 或本机 HTTP 地址，不要在地址中包含凭证')
  const base=url.href.replace(/\/+$/,'').replace(/\/(chat\/completions|models)$/,'')
  if(/\/(chat\/completions|models)$/.test(base))throw Error('请填写有效的模型服务地址')
  return base
}

export function providerKey(key){
  if(typeof key!=='string'||!/^([!-~]){1,2048}$/.test(key))throw Error('请填写有效的 API Key，无需 Bearer 前缀')
  return key
}

class ProviderError extends Error {
  constructor(message,status){super(message);this.status=status}
}

// Do not echo upstream error bodies. They may include request data or credentials.
function billingError(baseUrl){
  return new ProviderError(new URL(baseUrl).origin==='https://api.deepseek.com'
    ?'DeepSeek HTTP 402 · 该密钥所属 API 账户余额不足，请检查余额或更换密钥'
    :'模型服务 HTTP 402 · 请检查服务商账户余额、用量上限和模型订阅')
}
async function request(baseUrl,apiKey,path,signal,protocol,bearer){
  const headers={Accept:'application/json'}
  if(protocol==='anthropic'){
    headers['anthropic-version']='2023-06-01'
    if(apiKey)headers['x-api-key']=apiKey
    if(bearer&&apiKey)headers.Authorization='Bearer '+apiKey
  }else if(protocol==='gemini'){
    if(apiKey)headers['x-goog-api-key']=apiKey
  }else if(apiKey)headers.Authorization='Bearer '+apiKey
  const response=await fetch(endpoint(baseUrl)+path,{method:'GET',headers,signal,redirect:'error'})
  if(!response.ok){
    await response.body?.cancel()
    if(response.status===402)throw billingError(baseUrl)
    const hint=({401:'模型服务认证失败，请检查 API Key',403:'模型服务拒绝访问，请检查模型权限',
      404:'请检查服务地址、模型 ID 或接口支持情况',429:'模型服务限流或额度不足'})[response.status]
    throw new ProviderError(hint||'Model API HTTP '+response.status,response.status)
  }
  return response
}

async function* chunks(response,limit){
  let bytes=0
  const decoder=new TextDecoder()
  for await(const data of response.body){
    bytes+=data.length
    if(bytes>limit)throw new ProviderError('模型服务响应过大')
    yield decoder.decode(data,{stream:true})
  }
  yield decoder.decode()
}

async function json(response,limit){
  let data=''
  for await(const text of chunks(response,limit))data+=text
  return JSON.parse(data)
}

// Some Anthropic-compatible services, such as DeepSeek, publish the model list only at the API root.
async function anthropicModels(baseUrl,apiKey){
  try{return await request(baseUrl,apiKey,'/v1/models',AbortSignal.timeout(12000),'anthropic')}
  catch(e){
    const root=new URL(endpoint(baseUrl)).origin
    if(e.status!==404||root===endpoint(baseUrl))throw e
    try{return await request(root,apiKey,'/v1/models',AbortSignal.timeout(12000),'anthropic',true)}
    catch(err){
      if(err.status!==404)throw err
      return request(root,apiKey,'/models',AbortSignal.timeout(12000),'anthropic',true)
    }
  }
}

export async function listModels(baseUrl,apiKey,protocol){
  try{
    const path=protocol==='gemini'?'/v1beta/models':'/models'
    const response=protocol==='anthropic'?await anthropicModels(baseUrl,apiKey):await request(baseUrl,apiKey,path,AbortSignal.timeout(12000),protocol)
    const result=await json(response,4*1024*1024)
    const data=protocol==='gemini'?result.models.map(m=>({id:m.name.replace(/^models\//,'')})):result.data
    const models=[...new Set(data.map(m=>m?.id).filter(id=>typeof id==='string'&&id.trim()&&id.length<=512))]
    if(!models.length)throw Error()
    return {models}
  }catch(e){
    if(e instanceof ProviderError)throw e
    throw Error('无法获取模型列表，请检查地址或手动输入模型 ID')
  }
}
