const aliases={
 json:'json',jsonc:'json',json5:'json',
 py:'python',python:'python',python3:'python',py3:'python',
 js:'javascript',jsx:'javascript',mjs:'javascript',cjs:'javascript',javascript:'javascript',
 ts:'typescript',tsx:'typescript',typescript:'typescript',
 sh:'bash',zsh:'bash',shell:'bash',bash:'bash',
 yml:'yaml',yaml:'yaml',
 html:'xml',htm:'xml',xml:'xml',
 md:'markdown',markdown:'markdown',
 'c++':'cpp',cpp:'cpp',cs:'csharp',csharp:'csharp',
 text:'plaintext',txt:'plaintext',plain:'plaintext',plaintext:'plaintext'
}

export function normalizeLanguage(language){
 const key=String(language||'').trim().toLowerCase()
 if(!key)return ''
 return aliases[key]||key
}

function firstLine(text){
 return (String(text||'').split('\n').find(line=>line.trim())||'').trim()
}

function looksLikeMarkdown(text){
 return /(^|\n)#{1,6}\s|(^|\n)(?:[-*+] |\d+\. )|\[[^\]]+\]\([^)]+\)|```/.test(text)
}

function looksLikeJson(text,{complete=false}={}){
 const raw=String(text||'').trim()
 if(!raw.startsWith('{')&&!raw.startsWith('['))return false
 try{
  const value=JSON.parse(raw)
  return value!==null&&typeof value==='object'
 }catch{
  if(complete)return false
  return /"[^"\\]+"\s*:/.test(raw)||/^\[[\s\S]*[,\]0-9tfn"{\[]/.test(raw)
 }
}

function looksLikePython(text){
 const raw=String(text||'').trim()
 if(!raw||raw.includes('```'))return false
 const first=firstLine(raw)
 if(!/^(?:#|@|from\s+\S+\s+import\s+|import\s+\S+|async\s+def\s+\w+\s*\(|def\s+\w+\s*\(|class\s+\w+|if\s+__name__\s*==|print\s*\()/.test(first)
  &&!/^[A-Za-z_]\w*\s*=/.test(first))return false
 if(/^(?:import|export)\s.+\sfrom\s+['"]/.test(first))return false
 let score=0
 if(/^(?:from\s+\S+\s+import\s+|import\s+\S+)/m.test(raw))score+=2
 if(/^(?:async\s+)?def\s+\w+\s*\(/m.test(raw))score+=2
 if(/^class\s+\w+/m.test(raw))score+=2
 if(/^if\s+__name__\s*==\s*['"]__main__['"]\s*:/m.test(raw))score+=3
 if(/:\s*\n[ \t]+\S/.test(raw))score+=1
 if(/\b(?:True|False|None)\b/.test(raw))score+=1
 if(/^\s*#/m.test(raw)&&score)score+=1
 return score>=2
}

function looksLikeJavaScript(text,{typescript=false}={}){
 const raw=String(text||'').trim()
 if(!raw||raw.includes('```'))return false
 const first=firstLine(raw)
 if(!/^(?:import\s|export\s|const\s|let\s|var\s|function\s|async\s+function\s|class\s|interface\s|type\s+\w+\s*=|console\.|\/\/|\/\*)/.test(first)
  &&!/^[A-Za-z_$][\w$]*\s*=/.test(first))return false
 let score=0
 if(/\b(?:const|let|var|function|class|import|export|async|await)\b/.test(raw))score+=2
 if(/=>/.test(raw))score+=1
 if(/\bconsole\.(?:log|error|warn|info)\s*\(/.test(raw))score+=2
 if(/^(?:import|export)\s.+\sfrom\s+['"]/m.test(raw))score+=2
 if(/[{};]/.test(raw)&&/\breturn\b/.test(raw))score+=1
 if(typescript&&(/\b(?:interface|type)\s+\w+/.test(raw)||/:\s*(?:string|number|boolean|unknown|any|void)\b/.test(raw)))score+=2
 return score>=3
}

function looksLikeBash(text){
 const raw=String(text||'').trim()
 if(!raw||raw.includes('```'))return false
 if(/^#!\/(?:usr\/bin\/env )?(?:ba)?sh\b/.test(raw))return true
 const first=firstLine(raw)
 if(!/^(?:#!|echo\s|export\s|cd\s|ls\b|mkdir\s|rm\s|cp\s|mv\s|curl\s|npm\s|pnpm\s|yarn\s|git\s|python3?\s|node\s|chmod\s|source\s|\.\/)/.test(first))return false
 return /(?:&&|\|\||\|)|(?:^|\n)\s*(?:echo|export|cd|npm|git|curl)\s/m.test(raw)||raw.split('\n').length>1
}

function looksLikeSql(text){
 return /^(?:select|insert|update|delete|create|alter|drop|with)\b/i.test(String(text||'').trim())
}

function looksLikeXml(text){
 const raw=String(text||'').trim()
 return /^<\/?[A-Za-z][\w:-]*\b[^>]*>/.test(raw)&&/<\/[A-Za-z][\w:-]*>$/.test(raw)
}

function looksLikeYaml(text){
 const raw=String(text||'').trim()
 if(!raw||raw.startsWith('{')||raw.startsWith('['))return false
 const lines=raw.split('\n').filter(line=>line.trim()&&!line.trim().startsWith('#'))
 return lines.length>=2&&lines.every(line=>/^\s*[\w.-]+\s*:/.test(line)||/^\s*-\s+\S/.test(line))
}

function looksLikeCss(text){
 const raw=String(text||'').trim()
 return /[.#]?[A-Za-z_-][\w-]*\s*\{[\s\S]*:[^;]+;/.test(raw)
}

export function detectCodeLanguage(text,{complete=false,fence=false}={}){
 const raw=String(text||'')
 if(!raw.trim())return ''
 if(!fence&&(raw.includes('```')||looksLikeMarkdown(raw)))return ''
 if(looksLikeJson(raw,{complete:fence?true:complete}))return 'json'
 if(looksLikePython(raw))return 'python'
 if(looksLikeJavaScript(raw,{typescript:true})&&(/\b(?:interface|type)\s+\w+/.test(raw)||/:\s*(?:string|number|boolean|unknown|any|void)\b/.test(raw)))return 'typescript'
 if(looksLikeJavaScript(raw))return 'javascript'
 if(looksLikeBash(raw))return 'bash'
 if(looksLikeSql(raw))return 'sql'
 if(looksLikeXml(raw))return 'xml'
 if(looksLikeYaml(raw))return 'yaml'
 if(looksLikeCss(raw))return 'css'
 if(fence&&looksLikeJson(raw,{complete:false}))return 'json'
 return ''
}

export function detectOutputLanguage(text,options){
 return detectCodeLanguage(text,options)
}

export function resolveCodeLanguage(language,code){
 const hinted=normalizeLanguage(language)
 if(hinted&&hinted!=='plaintext')return hinted
 if(hinted==='plaintext')return 'plaintext'
 return detectCodeLanguage(code,{complete:true,fence:true})||'plaintext'
}

function fence(language,code){
 const body=String(code||'').replace(/\n$/,'')
 const ticks='`'.repeat(Math.max(3,(body.match(/`+/g)||[]).reduce((n,run)=>Math.max(n,run.length),0)+1))
 return ticks+language+'\n'+body+'\n'+ticks
}

export function prepareReply(text,{complete=false}={}){
 const language=detectCodeLanguage(text,{complete})
 return language?fence(language,text):text
}
