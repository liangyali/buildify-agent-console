import {randomUUID} from 'node:crypto'
import {endpoint,providerKey,listModels} from '../bridge/model-catalog.js'
import {supports,protocols} from '../runtime/providers.js'

const context=p=>Buffer.from(JSON.stringify(['provider',p.id,p.protocol,p.baseUrl]))
const visible=({sealedKey,...p})=>({...p,hasApiKey:!!sealedKey})
export function providerStore(store,read,save,invalidate){
  const find=id=>read().providers.find(p=>p.id===id)
  function key(p){return p.sealedKey?store.open(p.sealedKey,context(p)):undefined}
  function settings(body,previous){
    const baseUrl=endpoint(body.baseUrl)
    const protocol=body.protocol
    if(!Object.values(protocols).some(list=>list.includes(protocol)))throw Error('不兼容的模型协议')
    const reuse=previous?.sealedKey&&!body.clearApiKey&&!body.apiKey
    if(reuse&&(previous.baseUrl!==baseUrl||previous.protocol!==protocol))throw Error('服务地址已变更，请重新输入密钥或移除已存密钥')
    return {baseUrl,protocol,apiKey:body.apiKey?providerKey(body.apiKey):reuse?key(previous):undefined}
  }
  function bind(row,id){
    const p=find(id)
    if(!p||!supports(row.engine,p.protocol))throw Error('不兼容的模型协议')
    if(!row.model||row.model.startsWith('-')||/[\x00-\x1f{}]/.test(row.model))throw Error('请输入模型 ID')
    if(!p.sealedKey)throw Error('本地引擎需要服务商密钥')
    row.providerId=id
    row.reasoning_effort=row.collaboration_mode=''
    return p.baseUrl
  }
  function runtime(a){
    const p=find(a.providerId)
    if(!p||!supports(a.engine,p.protocol)||!p.sealedKey)throw Error('不兼容的模型协议')
    return {baseUrl:p.baseUrl,protocol:p.protocol,model:a.model,engine:a.engine,modelDirect:a.modelDirect===true,key:key(p)}
  }
  async function handle(req,body,reply){
    const match=/^\/api\/studio\/providers(?:\/(models|prv_[a-f0-9-]+))?$/.exec(req.url)
    if(!match)return reply(404,'Unknown endpoint')
    const id=match[1]
    if(id==='models'&&req.method==='POST'){
      let data
      try{data=settings(body,find(body.id))}
      catch(e){return reply(422,e.message)}
      try{return reply(200,await listModels(data.baseUrl,data.apiKey,data.protocol))}
      catch(e){return reply(502,e.message)}
    }
    const {providers,agents}=read()
    if(!id&&req.method==='GET')return reply(200,{providers:providers.map(visible)})
    const previous=find(id)
    if(id&&!previous)return reply(404,'记录不存在')
    const linked=id?agents.filter(a=>a.providerId===id):[]
    let row
    if(req.method==='DELETE'&&previous){
      if(linked.length)return reply(409,'请先从关联的 Agent 中移除此资源')
    }else if(req.method==='POST'){
      try{
        const name=typeof body.name==='string'?body.name.trim():''
        if(!name||name.length>64)throw Error('请检查必填项和内容长度')
        if(providers.some(p=>p.id!==id&&p.name===name))throw Error('名称已存在')
        const {protocol,baseUrl,apiKey}=settings(body,previous)
        if(linked.length&&(protocol!==previous.protocol||baseUrl!==previous.baseUrl))throw Error('请先从关联的 Agent 中移除此资源')
        if(!apiKey&&linked.length)throw Error('本地引擎需要服务商密钥')
        row={id:id||'prv_'+randomUUID(),name,protocol,baseUrl}
        if(apiKey)row.sealedKey=store.seal(apiKey,context(row))
      }catch(e){return reply(422,e.message)}
    }else return reply(405,'Method not allowed')
    try{save({...read(),providers:[...(row?[row]:[]),...providers.filter(p=>p.id!==id)]})}
    catch{return reply(500,'本地配置保存失败，请检查文件名或目录权限')}
    for(const a of linked)invalidate(a.agentId)
    return reply(200,row?visible(row):{deleted:true})
  }
  return {handle,runtime,bind,visible:()=>read().providers.map(visible)}
}
