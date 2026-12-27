import {inspectEngine} from './src/runtime/engines.js'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
const env = process.env
const cwd = resolve(env.AGENT_CWD || '.')
const local = resolve(import.meta.dirname,process.platform==='win32'?'node_modules/.bin/codebuddy.cmd':'node_modules/.bin/codebuddy')
const workbuddy = env.WORKBUDDY_BIN
const script = /\.[cm]?js$/i.test(workbuddy||'')

function withFallback(name,override,primary,alternate,args){
  return {
    custom:!!override,cwd,args,
    get command(){
      if(override)return override
      const found=command=>inspectEngine(name,{command,cwd}).state==='installed'
      return !found(primary)&&found(alternate)?alternate:primary
    }
  }
}

const piAdapter=['node_modules/pi-acp/dist/index.js','adapters/pi/node_modules/pi-acp/dist/index.js']
  .map(file=>resolve(import.meta.dirname,file)).find(existsSync)
export const agents = {
  piagent:{command:env.PI_ACP || (piAdapter?process.execPath:'pi-acp'),
    custom:!!env.PI_ACP,requiresPi:true,args:!env.PI_ACP&&piAdapter?[piAdapter]:[],cwd},
  claude:{command:env.CLAUDE_ACP||'claude-agent-acp',custom:!!env.CLAUDE_ACP,args:[],cwd},
  gemini:{command:env.GEMINI_BIN||'gemini',custom:!!env.GEMINI_BIN,args:['--acp'],cwd},
  copilot:{command:env.COPILOT_BIN||'copilot',custom:!!env.COPILOT_BIN,args:['--acp','--stdio'],cwd},
  opencode:{command:env.OPENCODE_BIN||'opencode',custom:!!env.OPENCODE_BIN,args:['acp'],cwd,localHttp:true},
  cursor:withFallback('cursor',env.CURSOR_BIN,'cursor-agent','agent',['--trust','acp']),
  grok:{command:env.GROK_BIN||'grok',custom:!!env.GROK_BIN,args:['agent','stdio'],cwd},
  qoder:withFallback('qoder',env.QODER_BIN,'qoder','qodercli',['--acp']),
  qwen:{command:env.QWEN_BIN||'qwen',custom:!!env.QWEN_BIN,args:['--acp'],cwd},
  kimi:{isKimi:true,command:env.KIMI_BIN||'kimi',custom:!!env.KIMI_BIN,args:['acp'],cwd},
  trae:{command:env.TRAE_BIN||'traecli',custom:!!env.TRAE_BIN,args:['acp','serve'],cwd},
  workbuddy: {
    custom:!!workbuddy,
    get command(){return script ? process.execPath : workbuddy || (existsSync(local) ? local : 'codebuddy')},
    args: script ? [workbuddy, '--acp'] : ['--acp'],
    cwd
  },
  codex:{custom:!!env.CODEX_ACP,command:env.CODEX_ACP || 'codex-acp', cwd},
  dsh:{custom:!!env.DSH_BIN,visionPatch:resolve(import.meta.dirname,'dsh-vision.patch.yml'),apiKey:env.DEEPSEEK_API_KEY,keyPatch:resolve(import.meta.dirname,'dsh-key.patch.yml'),
    command:env.DSH_BIN || 'dsh',args:['acp','--patch',resolve(import.meta.dirname,'dsh.patch.yml')],cwd}
}
