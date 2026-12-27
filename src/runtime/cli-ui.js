function colorEnabled(stream){
 if(process.env.NO_COLOR)return false
 if(process.env.FORCE_COLOR==='0')return false
 if(process.env.FORCE_COLOR)return true
 return !!stream?.isTTY
}
const paint=(stream,code,text)=>colorEnabled(stream)?'\u001b['+code+'m'+text+'\u001b[0m':String(text)
const bold=(stream,text)=>paint(stream,'1',text)
const dim=(stream,text)=>paint(stream,'2',text)
const green=(stream,text)=>paint(stream,'32',text)
const yellow=(stream,text)=>paint(stream,'33',text)
const cyan=(stream,text)=>paint(stream,'36',text)
const red=(stream,text)=>paint(stream,'31',text)
const magenta=(stream,text)=>paint(stream,'35',text)
function colorDepth(stream){
 if(!colorEnabled(stream))return 0
 if(/truecolor|24bit/i.test(process.env.COLORTERM||''))return 3
 if(/(?:256|direct)/.test(process.env.TERM||'')||process.env.FORCE_COLOR)return 2
 return 1
}
const tones={
 border:{1:'2',2:'2',3:'2'},
 title:{1:'1;36',2:'1;38;5;75',3:'1;38;2;56;139;253'},
 header:{1:'1',2:'1',3:'1'},
 label:{1:'2',2:'2',3:'2'},
 name:{1:'1',2:'1',3:'1'},
 text:{1:'',2:'',3:''},
 ok:{1:'32',2:'38;5;71',3:'38;2;46;160;67'},
 warn:{1:'33',2:'38;5;172',3:'38;2;191;135;0'},
 idle:{1:'2',2:'2',3:'2'},
 link:{1:'36',2:'38;5;75',3:'38;2;56;139;253'},
 mute:{1:'2',2:'2',3:'2'}
}
function tone(stream,name,text){
 const depth=colorDepth(stream)
 const code=depth?tones[name][depth]:''
 if(!code)return String(text)
 return paint(stream,code,text)
}

function visible(text){
 return String(text).replace(/\u001b\[[0-9;]*m/g,'')
}
function charWidth(ch){
 const cp=ch.codePointAt(0)
 if(cp===0||cp<32||(cp>=0x7f&&cp<0xa0))return 0
 if(cp>=0x1100&&(
  cp<=0x115f||
  cp===0x2329||cp===0x232a||
  (cp>=0x2e80&&cp<=0xa4cf&&cp!==0x303f)||
  (cp>=0xac00&&cp<=0xd7a3)||
  (cp>=0xf900&&cp<=0xfaff)||
  (cp>=0xfe10&&cp<=0xfe19)||
  (cp>=0xfe30&&cp<=0xfe6f)||
  (cp>=0xff00&&cp<=0xff60)||
  (cp>=0xffe0&&cp<=0xffe6)||
  (cp>=0x1f300&&cp<=0x1f64f)||
  (cp>=0x1f900&&cp<=0x1f9ff)||
  (cp>=0x20000&&cp<=0x3fffd)
 ))return 2
 return 1
}
function width(text){
 let n=0
 for(const ch of visible(text))n+=charWidth(ch)
 return n
}
function pad(text,size){
 return String(text)+' '.repeat(Math.max(0,size-width(text)))
}
function frame(stream,text){
 return tone(stream,'border',text)
}
function table(headers,rows,stream=process.stdout,{title='',footer=''}={}){
 const cols=(headers??rows[0]??[]).length
 const measured=[...(headers?[headers]:[]),...rows]
 const widths=Array.from({length:cols},(_,i)=>Math.max(1,...measured.map(row=>width(row[i]??''))))
 let total=widths.reduce((sum,size)=>sum+size+3,1)
 const grow=need=>{
  if(total>=need)return
  widths[widths.length-1]+=need-total
  total=need
 }
 if(footer)grow(width(footer)+4)
 const rule=(left,mid,right)=>'  '+frame(stream,left+widths.map(size=>'─'.repeat(size+2)).join(mid)+right)
 const line=cells=>'  '+frame(stream,'│')+' '+cells.map((cell,i)=>pad(cell,widths[i])).join(' '+frame(stream,'│')+' ')+' '+frame(stream,'│')
 const lines=[]
 if(title)lines.push('  '+tone(stream,'title',title))
 lines.push(rule('╭','┬','╮'))
 if(headers){
  lines.push(line(headers.map(header=>tone(stream,'header',header))))
  lines.push(rule('├','┼','┤'))
 }
 lines.push(...rows.map(line))
 if(footer){
  lines.push(rule('├','┴','┤'))
  lines.push('  '+frame(stream,'│')+' '+pad(tone(stream,'mute',footer),total-4)+' '+frame(stream,'│'))
  lines.push('  '+frame(stream,'╰'+'─'.repeat(total-2)+'╯'))
 }else lines.push(rule('╰','┴','╯'))
 return lines.join('\n')
}
function mark(stream,kind,text){
 const dot=kind==='idle'||kind==='warn'?'○':'●'
 if(kind==='ok')return tone(stream,'ok',dot)+' '+tone(stream,'name',text)
 if(kind==='warn')return tone(stream,'warn',dot+' '+text)
 return tone(stream,'idle',dot+' '+text)
}
function row(label,value,stream=process.stdout){
 return '  '+dim(stream,pad(label,12))+value
}
function heading(stream,text){
 return bold(stream,cyan(stream,text))
}
function command(stream,name,size=12){
 return cyan(stream,pad(name,size))
}
function flag(stream,name,size=28){
 return yellow(stream,pad(name,size))
}

export function formatHelp({chinese=false,version=''}={}){
 const stream=process.stdout
 const title=bold(stream,cyan(stream,'Agent Console'))+(version?'  '+dim(stream,version):'')
 if(chinese)return [
  title,
  dim(stream,'本地 AG-UI / ACP 服务'),
  '',
  heading(stream,'用法'),
  '  '+cyan(stream,'buildify-agent-console')+' <命令> [选项]',
  '',
  heading(stream,'快速开始'),
  '  '+cyan(stream,'buildify-agent-console start'),
  '  打开 '+cyan(stream,'http://127.0.0.1:8787/'),
  '',
  heading(stream,'命令'),
  '  '+command(stream,'start')+'后台启动',
  '  '+command(stream,'run')+'前台运行，Ctrl+C 停止',
  '  '+command(stream,'status')+'显示运行状态和访问地址',
  '  '+command(stream,'restart')+'重新启动后台服务',
  '  '+command(stream,'stop')+'停止当前数据目录的服务',
  '  '+command(stream,'logs')+'查看最近 80 行后台日志',
  '  '+command(stream,'engines')+'检查本地引擎命令',
  '',
  heading(stream,'选项'),
  '  '+flag(stream,'-p, --port <端口>')+'默认 8787，重启沿用上次端口',
  '  '+flag(stream,'--host <地址>')+'默认 127.0.0.1；0.0.0.0 可局域网或外网访问',
  '  '+flag(stream,'--data-dir <目录>')+'默认 ~/.agent-studio 或 AGENT_STUDIO_HOME',
  '  '+flag(stream,'--cwd <目录>')+'默认工作目录',
  '  '+flag(stream,'--json')+'start / restart / status / stop 输出 JSON',
  '  '+flag(stream,'--lang <zh-CN|en>')+'帮助语言，默认英文',
  '  '+flag(stream,'-h, --help')+'查看帮助',
  '  '+flag(stream,'-v, --version')+'查看版本',
  '',
  heading(stream,'示例'),
  '  '+cyan(stream,'buildify-agent-console start --port 8899'),
  '  '+cyan(stream,'buildify-agent-console start --host 0.0.0.0'),
  '  '+cyan(stream,'buildify-agent-console engines')
 ].join('\n')
 return [
  title,
  dim(stream,'Local AG-UI to ACP bridge and dashboard'),
  '',
  heading(stream,'Usage'),
  '  '+cyan(stream,'buildify-agent-console')+' <command> [options]',
  '',
  heading(stream,'Quick start'),
  '  '+cyan(stream,'buildify-agent-console start'),
  '  Open '+cyan(stream,'http://127.0.0.1:8787/'),
  '',
  heading(stream,'Commands'),
  '  '+command(stream,'start')+'Start in the background',
  '  '+command(stream,'run')+'Run in the foreground until Ctrl+C',
  '  '+command(stream,'status')+'Show service status and URL',
  '  '+command(stream,'restart')+'Restart the background service',
  '  '+command(stream,'stop')+'Stop the service for this data directory',
  '  '+command(stream,'logs')+'Show the last 80 background log lines',
  '  '+command(stream,'engines')+'Check local engine commands',
  '',
  heading(stream,'Options'),
  '  '+flag(stream,'-p, --port <port>')+'Default 8787, reused on restart',
  '  '+flag(stream,'--host <address>')+'Default 127.0.0.1; use 0.0.0.0 for LAN or WAN',
  '  '+flag(stream,'--data-dir <path>')+'Default ~/.agent-studio or AGENT_STUDIO_HOME',
  '  '+flag(stream,'--cwd <path>')+'Default workspace, initially the current directory',
  '  '+flag(stream,'--json')+'JSON output for start, restart, status and stop',
  '  '+flag(stream,'--lang <zh-CN|en>')+'Help language, defaults to English',
  '  '+flag(stream,'-h, --help')+'Show help',
  '  '+flag(stream,'-v, --version')+'Show version',
  '',
  heading(stream,'Examples'),
  '  '+cyan(stream,'buildify-agent-console start --port 8899'),
  '  '+cyan(stream,'buildify-agent-console start --host 0.0.0.0'),
  '  '+cyan(stream,'buildify-agent-console engines')
 ].join('\n')
}

export function formatStatus(info,dir,{url}={}){
 const stream=process.stdout
 const rows=[]
 if(info.running){
  rows.push([tone(stream,'label','State'),mark(stream,'ok','Running')])
  rows.push([tone(stream,'label','URL'),tone(stream,'link',url)])
  rows.push([tone(stream,'label','PID'),tone(stream,'text',String(info.pid))])
  rows.push([tone(stream,'label','Listen'),tone(stream,'text',(info.host||'127.0.0.1')+':'+info.port)])
 }else if(info.starting){
  rows.push([tone(stream,'label','State'),mark(stream,'warn','Starting or stopping')])
 }else{
  rows.push([tone(stream,'label','State'),mark(stream,'idle','Stopped')])
 }
 rows.push([tone(stream,'label','Data dir'),tone(stream,'text',dir)])
 if(info.cwd)rows.push([tone(stream,'label','Workspace'),tone(stream,'text',info.cwd)])
 return [bold(stream,cyan(stream,'Agent Console')),'',table(null,rows,stream,{title:'Service'})].join('\n')
}

export function formatStartHint({chinese=false,flags='',setup=false}={}){
 const stream=process.stdout
 const lines=['',heading(stream,chinese?'下一步':'Next')]
 lines.push('  '+cyan(stream,'buildify-agent-console status'+flags))
 lines.push('  '+cyan(stream,'buildify-agent-console stop'+flags))
 if(setup)lines.push('',dim(stream,chinese?'首次使用请打开上方地址，创建管理员账号。':'Open the URL above to create the administrator account.'))
 return lines.join('\n')
}

export function formatEngines(entries){
 const stream=process.stdout
 const items=Object.entries(entries)
 const installed=items.filter(([,info])=>info.state==='installed').length
 const rows=items.map(([name,info])=>{
  const ready=info.state==='installed'
  return [
   tone(stream,'name',name),
   ready?mark(stream,'ok','installed'):mark(stream,'warn','missing'),
   ready?tone(stream,'name',info.binary):tone(stream,'mute',info.install)
  ]
 })
 return [
  bold(stream,cyan(stream,'Agent Console')),
  '',
  table(['Engine','State','Command'],rows,stream,{
   title:'Local engines',
   footer:installed+' installed  ·  '+(items.length-installed)+' missing'
  })
 ].join('\n')
}

export function formatNotice(text,{chinese=false,tone='info'}={}){
 const stream=tone==='error'?process.stderr:process.stdout
 const label=tone==='error'?(chinese?'错误':'Error'):(chinese?'状态':'Status')
 const value=tone==='error'?red(stream,text):text
 return bold(stream,cyan(stream,'Agent Console'))+'\n\n'+row(label,value,stream)
}
