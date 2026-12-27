export function validateKey(key){
 if(typeof key!=='string'||!/^[\x21-\x2b\x2d-\x7e]{1,512}$/.test(key.trim()))throw Error('请填写有效的 DeepSeek API Key，无需 Bearer 前缀')
 return key.trim()
}

export async function checkDeepSeek(key){
 let response
 try{
  response=await fetch('https://api.deepseek.com/models',{
   headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(12000)
  })
 }catch{throw Error('无法连接 DeepSeek，请检查网络或代理')}
 if(!response.ok){
  await response.body?.cancel().catch(()=>{})
  const reason={401:'API Key 无效',402:'账户余额不足',403:'访问被拒绝',429:'请求受限，请稍后重试'}
  throw Error('DeepSeek HTTP '+response.status+' · '+(reason[response.status]||'模型查询失败'))
 }
 const result=await response.json().catch(()=>null)
 if(!Array.isArray(result?.data))throw Error('DeepSeek 未返回有效的模型列表')
 return {ok:true,count:result.data.length}
}
