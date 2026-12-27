const protocols = {
  "opencode": [
    "chat",
    "responses",
    "anthropic"
  ],
  "piagent": [
    "chat",
    "responses",
    "anthropic"
  ],
  "codex": [
    "responses",
    "chat"
  ],
  "claude": [
    "anthropic"
  ],
  "gemini": [
    "gemini"
  ],
  "qwen": [
    "chat"
  ],
  "copilot": [
    "chat",
    "anthropic"
  ],
  "kimi": [
    "chat",
    "anthropic",
    "responses"
  ],
  "dsh": [
    "deepseek",
    "chat",
    "responses",
    "anthropic"
  ],
  "qoder": [
    "chat",
    "responses",
    "anthropic"
  ],
  "workbuddy": [
    "chat",
    "responses"
  ],
  "grok": [
    "chat",
    "responses",
    "anthropic"
  ],
  "trae": [
    "chat",
    "responses",
    "anthropic"
  ],
  "cursor": []
}

{
const engines = Array.from(document.querySelectorAll('#grid h3'), heading => {
  const icon = heading.previousElementSibling.getAttribute('src').split('/')[1].split('.')[0]
  return [({pi:'piagent',deepseek:'dsh'})[icon] || icon,heading.textContent,icon]
})
const models = [
 ['responses','GPT-5','codex','Responses'],
 ['chat','DeepSeek V4 Pro','deepseek','Chat'],
 ['anthropic','Claude Sonnet','claude','Anthropic'],
 ['chat','Qwen Coder','qwen','Chat'],
 ['chat','Kimi K2','kimi','Chat'],
 ['anthropic','DeepSeek V4 Pro','deepseek','Anthropic'],
 ['deepseek','DeepSeek V4 Flash','deepseek','DeepSeek'],
 ['gemini','Gemini Pro','gemini','Gemini'],
 ['gemini','Gemini Flash','gemini','Gemini'],
 ['account',localize('账号内模型', "Account model"),'cursor',localize('CLI 登录', "CLI login")]
]
const tasks = [
 [localize('代码审查', "Code review"),localize('Skill · 审查清单', "Skill · Review checklist"),localize('检查本次提交可能影响的功能，列出需要补充的测试用例。', "Identify which features this commit affects and suggest tests.")],
 [localize('故障排查', "Debugging"),localize('MCP · 日志查询', "MCP · Log search"),localize('结合错误日志与源码定位失败原因，给出复现步骤。', "Compare logs with source code to find the cause and reproduce the bug.")],
 [localize('文档编写', "Documentation"),localize('Skill · 文档规范', "Skill · Writing guide"),localize('对照接口实现，补充参数说明和调用示例。', "Check the API implementation and add missing parameters and examples.")]
]
const presets = [['opencode',2,0],['codex',1,1],['piagent',0,2]]
const engine=$('#harness'), model=$('#model'), task=$('#task')
engines.forEach(([id,name])=>engine.add(new Option(name,id)))
tasks.forEach(([name],i)=>task.add(new Option(name,i)))
function filterModels(){
  const allowed=protocols[engine.value]
  const previous=model.value
  model.replaceChildren()
  models.forEach(([protocol,name],i)=>{
    if(allowed.length?allowed.includes(protocol):protocol==='account'){
      if(!Array.from(model.options).some(o=>o.text===name))model.add(new Option(name,i))
    }
  })
  if(Array.from(model.options).some(o=>o.value===previous))model.value=previous
}
function render(){
  const [id,name,icon]=engines[engine.selectedIndex]
  const [type,title,logo,protocol]=models[model.value]
  const [job,tools,goal]=tasks[task.value]
  const bridge=id==='codex'&&type==='chat'
  $('#engineIcon').src='assets/'+icon+'.svg'
  $('#modelIcon').src='assets/'+logo+'.svg'
  $('#protocol').textContent=bridge?localize('Chat · 本地桥接', "Chat · Local bridge"):protocol
  $('#tools').textContent=tools
  $('#role').textContent=job+localize('助手', " agent")
  $('#pair').textContent=name+' × '+title
  $('#goal').textContent=goal
  $('#runtime').innerHTML=name+localize('<span>本地引擎</span>', "<span>Local engine</span>")
  $('#transport').textContent=bridge?localize('本地桥接', "Local bridge"):protocol
  $('#inference').innerHTML=title+localize('<span>模型推理</span>', "<span>Model inference</span>")
  $('#note').textContent=''+(id==='cursor'?localize('Cursor 只能使用 CLI 账号中的模型。', "Cursor uses models from your CLI account. "):localize('模型示例按协议筛选。实际可用的模型和工具取决于服务商与引擎。', "Examples are filtered by protocol. Available models and tools depend on your provider and engine. "))+localize('示例中的 Skill 和 MCP 服务需另行配置。', "Configure the example skills and MCP servers separately.")
  document.querySelectorAll('.presets button').forEach((button,i)=>{
    const [e,m,t]=presets[i]
    button.setAttribute('aria-pressed',e===id&&m===+model.value&&t===+task.value)
  })
}
presets.forEach(([e,m,t],i)=>{
  const button=document.createElement('button')
  button.textContent=tasks[t][0]+localize('示例', "")
  button.onclick=()=>{engine.value=e;filterModels();model.value=m;task.value=t;render()}
  $('.presets').append(button)
  if(!i)button.click()
})
engine.onchange=()=>{filterModels();render()}
model.onchange=task.onchange=render
}
