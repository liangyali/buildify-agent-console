const english = document.documentElement.lang === 'en'
const localize = (zh, en) => english ? en : zh
const languageLink = document.querySelector('#language')
function keepSection() { languageLink.hash = location.hash }
keepSection()
window.addEventListener('hashchange', keepSection)
const $=s=>document.querySelector(s)
const all='Chat · Responses · Anthropic'
;[['codex','Codex','codex-acp',localize('Responses · Chat（本地桥接）', "Responses, Chat via local bridge")],['claude','Claude Code','claude-agent-acp','Anthropic'],['gemini','Gemini CLI','gemini --acp','Gemini'],['cursor','Cursor','cursor-agent --trust acp',localize('仅 CLI 账号模型', "CLI account models only")],['qwen','Qwen Code','qwen --acp','Chat'],['copilot','GitHub Copilot','copilot --acp --stdio','Chat · Anthropic'],['opencode','OpenCode','opencode acp'],['pi','Pi Agent','pi-acp'],['deepseek','DSH','dsh acp --patch …','DeepSeek · '+all],['kimi','Kimi Code','kimi acp'],['qoder','Qoder','qoder --acp'],['workbuddy','WorkBuddy','codebuddy --acp','Chat · Responses'],['grok','Grok Build','grok agent stdio'],['trae','TRAE CLI','traecli acp serve']].forEach(([id,name,cmd,protocol=all],i)=>{
const icon='<img src="assets/'+id+'.svg" alt="">'
$('#grid').innerHTML+='<div>'+icon+'<h3>'+name+'</h3><code>'+cmd+'</code><span>'+protocol+'</span></div>'
})
function select(el){for(let b of el.parentNode.children)b.setAttribute('aria-pressed',b===el)}
;[['home',localize('Agent 管理', "Agents"),localize('查看各个 Agent 的配置，点击「调试」即可开始对话。', "Review each agent’s settings and select Test chat to start a conversation.")],['engines',localize('引擎检测', "Engines"),localize('检查引擎是否可用，查看它支持的协议和正在使用它的 Agent。', "Check availability, supported protocols and which agents use each engine.")],['create',localize('创建 Agent', "New agent"),localize('选择引擎、模型和工作目录，再为 Agent 设置提示词和工具。', "Choose an engine, model and working directory, then add instructions and tools.")],['api',localize('API 接入', "API"),localize('按「接口文档」中的示例获取 Agent ID，发送第一条 API 请求。', "Follow the API reference to find your agent ID and send your first request.")]].forEach(([id,title,info],i)=>{
let b=document.createElement('button')
$('#tabs').append(b)
b.textContent=title
b.onclick=()=>{select(b);$('#screen').src='assets/'+id+localize('.png', '-en.png');$('#screen').alt=title;$('#caption').textContent=info}
if(!i)b.click()
})
$('#preview').onclick=()=>{$('dialog img').src=$('#screen').src;$('dialog').showModal()}
$('dialog').onclick=()=>$('dialog').close()
const command = $('#start pre')
const quickStart = command.textContent
let globalInstall = false
$('#switchMode').onclick = () => {
  globalInstall = !globalInstall
  command.textContent = globalInstall ? 'npm install -g buildify-agent-console\nbuildify-agent-console start' : quickStart
  $('#switchMode').textContent = globalInstall ? localize('用 npx 直接启动', "Run with npx") : localize('用 npm 全局安装', "Install globally with npm")
  $('#copy').textContent = localize('复制命令', "Copy")
}
$('#guideToggle').onclick = () => {
  const panel = $('#firstRun')
  panel.hidden = !panel.hidden
  $('#guideToggle').setAttribute('aria-expanded', String(!panel.hidden))
}
$('#copy').onclick=async()=>{try{await navigator.clipboard.writeText($('pre').textContent);$('#copy').textContent=localize('已复制', "Copied")}catch{getSelection().selectAllChildren($('pre'));$('#copy').textContent=localize('请手动复制', "Copy manually")}}