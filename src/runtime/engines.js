import {accessSync,constants,statSync} from 'node:fs'
import {homedir} from 'node:os'
import {dirname,delimiter,resolve,win32} from 'node:path'

// GUI launches often inherit a smaller PATH than interactive shells.
export function cliPath(){
 const home=homedir()
 const system=process.platform==='win32'?
  [resolve(process.env.APPDATA||resolve(home,'AppData/Roaming'),'npm'),resolve(home,'scoop/shims')]:
  ['/opt/homebrew/bin','/usr/local/bin','/usr/bin','/bin']
 const inherited=(process.env.PATH||'').split(delimiter).filter(Boolean)
 return [...new Set([...inherited,dirname(process.execPath),resolve(home,'.local/bin'),
  resolve(home,'.npm-global/bin'),resolve(home,'.opencode/bin'),resolve(home,'.bun/bin'),...system])].join(delimiter)
}

export function windowsCandidates(entry,cwd,path,extensions=process.env.PATHEXT){
 const suffixes=(extensions||'.COM;.EXE;.BAT;.CMD').toLowerCase().split(';').filter(s=>/^\.(exe|com|bat|cmd)$/.test(s))
 const names=/\.(exe|com|bat|cmd)$/i.test(entry)?[entry]:suffixes.map(s=>entry+s)
 const dirs=/[\\/]/.test(entry)?[cwd]:path.split(';').filter(Boolean)
 return dirs.flatMap(dir=>names.map(name=>win32.resolve(cwd,dir.replace(/^"|"$/g,''),name)))
}

export function windowsCommand(command,cwd,path){
 return windowsCandidates(command,cwd,path).find(file=>inspect(file,constants.X_OK)==='installed')||command
}

export function canonicalEngine(name){
 if(name==='grok-build'||name==='grokbuild')return 'grok'
 return name==='pi'?'piagent':name==='qcoder'?'qoder':name
}

const guides={
 piagent:{binary:'pi-acp',setting:'PI_ACP',install:'npm install -g pi-acp@0.0.36 @earendil-works/pi-coding-agent',login:'pi'},
 claude:{binary:'claude-agent-acp',setting:'CLAUDE_ACP',install:'npm install -g @agentclientprotocol/claude-agent-acp',login:'claude auth login'},
 gemini:{binary:'gemini',setting:'GEMINI_BIN',install:'npm install -g @google/gemini-cli',login:'gemini'},
 copilot:{binary:'copilot',setting:'COPILOT_BIN',install:'npm install -g @github/copilot',login:'copilot'},
 opencode:{binary:'opencode',setting:'OPENCODE_BIN',install:'npm install -g @opencode/cli',login:'opencode auth login'},
 cursor:{binary:'cursor-agent',setting:'CURSOR_BIN',login:'cursor-agent login',install:process.platform==='win32'
  ?"irm 'https://cursor.com/install?win32=true' | iex"
  :'curl -fsSL https://cursor.com/install | bash'},
 grok:{binary:'grok',setting:'GROK_BIN',login:'grok login',install:process.platform==='win32'
  ?'irm https://x.ai/cli/unified/install.ps1 | iex'
  :'curl -fsSL https://x.ai/cli/unified/install.sh | bash'},
 qoder:{binary:'qoder',setting:'QODER_BIN',install:'npm install -g @qoder-ai/qodercli',login:'qoder login'},
 qwen:{binary:'qwen',setting:'QWEN_BIN',install:'npm install -g @qwen-code/qwen-code',login:'qwen'},
 kimi:{binary:'kimi',setting:'KIMI_BIN',install:'npm install -g @moonshot-ai/kimi-code',login:'kimi login'},
 trae:{binary:'traecli',setting:'TRAE_BIN',install:'sh -c "$(curl -fsSL https://trae.cn/trae-cli/install.sh)"',login:'traecli'},
 codex:{binary:'codex-acp',setting:'CODEX_ACP',install:'npm install -g @agentclientprotocol/codex-acp',login:'codex login'},
 dsh:{binary:'dsh',setting:'DSH_BIN',install:'npm install -g @deepseek-ai/dsh',login:'dsh web'},
 workbuddy:{binary:'codebuddy',setting:'WORKBUDDY_BIN',install:'npm install -g @tencent-ai/codebuddy-code',login:'codebuddy'}
}

function inspect(file,mode){
 try{
  if(!statSync(file).isFile())return 'invalid'
  accessSync(file,mode)
  return 'installed'
 }catch(e){return ['ENOENT','ENOTDIR'].includes(e.code)?'missing':'invalid'}
}

export function inspectEngine(name,config,path=cliPath()){
 const guide=guides[name]
 if(!guide)return
 const {command,args=[],cwd}=config
 const script=command===process.execPath && /\.[cm]?js$/i.test(args[0]||'')
 const entry=script?args[0]:command
 const files=!script&&process.platform==='win32'?windowsCandidates(entry,cwd||process.cwd(),path):
  script||entry.includes('/')?[resolve(cwd||'.',entry)]:
  path.split(delimiter).map(dir=>resolve(cwd||'.',dir,entry))
 // Windows adds PATHEXT suffixes. Still report an explicit directory as invalid.
 let state=process.platform==='win32'&&!script&&/[\\/]/.test(entry)&&inspect(resolve(cwd||'.',entry),constants.X_OK)==='invalid'?'invalid':'missing'
 for(const file of files){
  const check=inspect(file,script?constants.R_OK:constants.X_OK)
  if(check==='installed'){state=check;break}
  if(check==='invalid')state=check
 }
 if(name==='piagent' && config.requiresPi && state==='installed'){
  const pi=inspectEngine(name,{command:'pi',cwd},path)
  if(pi.state!=='installed')return {...pi,binary:'pi',setting:'PATH',install:'npm install -g @earendil-works/pi-coding-agent'}
 }
 const local=name==='workbuddy' && entry===resolve(import.meta.dirname,'../..',process.platform==='win32'?'node_modules/.bin/codebuddy.cmd':'node_modules/.bin/codebuddy')
 if(name==='cursor'&&/(?:^|[\\/])agent(?:\.exe|\.cmd|\.bat)?$/i.test(entry))return {...guide,binary:'agent',login:'agent login',state,custom:!!config.custom}
 if(name==='qoder'&&entry==='qodercli')return {...guide,binary:entry,login:'qodercli login',state,custom:!!config.custom}
 return {...guide,state,custom:!!config.custom,login:local?entry:guide.login}
}

export function inspectEngines(agents){
 return Object.fromEntries(Object.entries(agents).map(([name,config])=>[name,inspectEngine(name,config)]).filter(([,info])=>info))
}
