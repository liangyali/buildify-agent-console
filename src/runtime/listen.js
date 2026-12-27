import {isIP} from 'node:net'
import {cliText as tr} from './messages.js'

const loopbackNames=new Set(['localhost','127.0.0.1','::1'])
const hostName=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i

export function normalizeListenHost(value){
 const host=String(value??'').trim()||'127.0.0.1'
 if(host==='localhost')return '127.0.0.1'
 if(host==='0.0.0.0'||host==='::'||isIP(host))return host
 throw Error(tr('监听地址无效，请使用 127.0.0.1、0.0.0.0 或本机 IP'))
}

export function isLoopbackListen(host){
 return host==='127.0.0.1'||host==='::1'||host==='localhost'
}

export function requestHostName(header){
 if(typeof header!=='string'||!header)return null
 if(header.startsWith('[')){
  const match=/^\[([0-9a-fA-F:.]+)\](?::\d{1,5})?$/.exec(header)
  return match?match[1].toLowerCase():null
 }
 const match=/^([^:[\]]+)(?::\d{1,5})?$/.exec(header)
 return match?match[1].toLowerCase():null
}

export function requestHostAllowed(header,listenHost='127.0.0.1'){
 const name=requestHostName(header)
 if(!name)return false
 if(loopbackNames.has(name))return true
 if(isLoopbackListen(listenHost))return false
 if(name===listenHost)return true
 return !!isIP(name)||hostName.test(name)
}

export function studioUrl(port,listenHost='127.0.0.1'){
 const host=isLoopbackListen(listenHost)||listenHost==='0.0.0.0'||listenHost==='::'?'127.0.0.1':listenHost
 return 'http://'+(host.includes(':')?'['+host+']':host)+':'+port+'/'
}
