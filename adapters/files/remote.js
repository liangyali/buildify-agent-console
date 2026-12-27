import {get} from 'node:https'
import {lookup} from 'node:dns'
import {isIP} from 'node:net'
import ipaddr from 'ipaddr.js'

export function imageUrl(value,limit){
 const url=new URL(value)
 if(url.protocol!=='https:'||url.port||url.username||url.password||isIP(url.hostname)||url.hostname.startsWith('[')||url.hostname.length>253)
  throw Error('需要公网 HTTPS 图片地址')
 return new Promise((resolve,reject)=>{
  const request=get(url,{agent:false,family:4,signal:AbortSignal.timeout(10000),headers:{Accept:'image/png,image/jpeg,image/webp,image/gif'},
   lookup(host,opts,done){
    lookup(host,{family:4},(err,address)=>{
     if(err||ipaddr.parse(address).range()!=='unicast')return done(Error('图片地址不可用'))
     done(null,address,4)
    })
   }
  },async res=>{
   const mimeType=res.headers['content-type']?.split(';')[0].trim().toLowerCase()
   if(res.statusCode!==200||!['image/png','image/jpeg','image/webp','image/gif'].includes(mimeType)){
    res.destroy()
    return reject(Error('图片响应无效'))
   }
   try{
    let size=0
    const chunks=[]
    for await(const chunk of res){
     size+=chunk.length
     if(size>limit)throw Error('图片过大')
     chunks.push(chunk)
    }
    resolve({mimeType,bytes:Buffer.concat(chunks)})
   }catch(e){reject(e)}
  })
  request.on('error',reject)
 })
}
