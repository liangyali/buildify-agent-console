// Never put raw URL text, wildcard entries or a path into NO_PROXY.
export function proxyEndpoint(address,engine){
 const url=new URL(address)
 if(!['http:','https:'].includes(url.protocol)||!/^([a-z0-9][a-z0-9.-]*|\[[0-9a-f:]+\])$/i.test(url.hostname))
  throw Error('绕过代理需要有效的主机名或 IP 地址')
 // Codex and OpenCode ignore host:port entries in NO_PROXY. The editor discloses host-wide scope.
 if(engine==='codex'||engine==='opencode')return url.hostname.replace(/^\[|\]$/g,'')
 return url.hostname+':'+(url.port||(url.protocol==='https:'?'443':'80'))
}

// Mutate only the environment copy for this ACP process. Never remove HTTP(S)_PROXY.
export function addProxyExceptions(env,endpoints){
 if(!endpoints.length)return
 const inherited=[]
 for(const key of Object.keys(env)){
  if(key.toLowerCase()!=='no_proxy')continue
  inherited.push(...(env[key]||'').split(/[\s,]+/).filter(Boolean))
  delete env[key]
 }
 const entries=new Set([...inherited,...endpoints])
 env.NO_PROXY=env.no_proxy=entries.has('*')?'*':[...entries].join(',')
}
