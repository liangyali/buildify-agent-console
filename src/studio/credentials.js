import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {dirname,join} from 'node:path'

export function credentialStore(file){
 const keyFile=join(dirname(file),'credentials.key')
 function key(create=false){
  try{return readFileSync(keyFile)}catch(e){
   if(!create||e.code!=='ENOENT')throw e
   mkdirSync(dirname(file),{recursive:true,mode:0o700})
   const bytes=randomBytes(32)
   writeFileSync(keyFile,bytes,{flag:'wx',mode:0o600})
   return bytes
  }
 }
 function open(sealed,context){
  try{
   const data=Buffer.from(sealed,'base64')
   const dec=createDecipheriv('aes-256-gcm',key(),data.subarray(0,12))
   dec.setAAD(context)
   dec.setAuthTag(data.subarray(12,28))
   return Buffer.concat([dec.update(data.subarray(28)),dec.final()]).toString()
  }catch{throw Error('无法读取凭证，请重新填写并保存')}
 }
 function seal(value,context){
   try{
    const iv=randomBytes(12)
    const enc=createCipheriv('aes-256-gcm',key(true),iv)
    enc.setAAD(context)
    const data=Buffer.concat([enc.update(value),enc.final()])
    return Buffer.concat([iv,enc.getAuthTag(),data]).toString('base64')
   }catch{throw Error('无法保存凭证，请检查本地密钥文件权限')}
 }
 return {open,seal}
}
