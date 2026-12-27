import {rejectedCodexModel} from '../bridge/diagnostics.js'
import {fileStore} from './attachments.js'
import {counters} from '../bridge/usage.js'
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {dirname,join} from 'node:path'
import {mkdirSync,closeSync,openSync} from 'node:fs'

export const continuation=text=>typeof text==='string'&&/^(?:继续(?:执行|处理|上次的任务)?|重试|再试一次|continue|retry)[。.!！]?$/i.test(text.trim())

export function openHistory(studioFile,sessions){
 const dir=dirname(studioFile)
 mkdirSync(dir,{recursive:true,mode:0o700})
 const file=join(dir,'history.sqlite')
 closeSync(openSync(file,'a',0o600))
 const db=new DatabaseSync(file)
 db.exec(`
  PRAGMA busy_timeout=1000;
  PRAGMA secure_delete=ON;
  CREATE TABLE IF NOT EXISTS turns(
    id INTEGER PRIMARY KEY, owner TEXT NOT NULL, conversation TEXT NOT NULL,
    threadId TEXT NOT NULL, runId TEXT NOT NULL, engine TEXT NOT NULL, model TEXT,
    started INTEGER NOT NULL, ended INTEGER, question TEXT NOT NULL,
    answer TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'running', error TEXT
  );
  CREATE TABLE IF NOT EXISTS archived_sessions(
    conversation TEXT PRIMARY KEY, firstTurn INTEGER NOT NULL REFERENCES turns(id) ON DELETE CASCADE
  );
  CREATE TRIGGER IF NOT EXISTS restore_on_reply AFTER INSERT ON turns BEGIN
   DELETE FROM archived_sessions WHERE conversation=NEW.conversation;
  END;
  CREATE INDEX IF NOT EXISTS history_owner ON turns(owner,conversation,id);
  UPDATE turns SET status='interrupted' WHERE status='running';
  DROP TABLE IF EXISTS group_messages;
  DROP TABLE IF EXISTS group_state;
 `)
 if(!db.prepare('PRAGMA table_info(turns)').all().some(c=>c.name==='activity'))
  db.exec('ALTER TABLE turns ADD COLUMN activity TEXT')
 if(!db.prepare('PRAGMA table_info(turns)').all().some(c=>c.name==='usage'))
  db.exec('ALTER TABLE turns ADD COLUMN usage TEXT')
 const files=fileStore(db)
 const totals=counters.map(k=>`sum(json_extract(usage,'$.${k}')) AS ${k}`).join(',')+
  ",count(json_extract(usage,'$.totalTokens')) AS reportedTurns"
 function unpack(row){
  const usage={turns:row.turns,reportedTurns:row.reportedTurns}
  delete row.reportedTurns
  for(const key of counters){
   if(row[key]!=null)usage[key]=row[key]
   delete row[key]
  }
  if(counters.some(key=>usage[key]!=null))row.usage=usage
 }
 const insert=db.prepare('INSERT INTO turns(owner,conversation,threadId,runId,engine,model,started,question) VALUES(?,?,?,?,?,?,?,?)')
 const finish=db.prepare("UPDATE turns SET answer=?,activity=?,usage=?,model=?,ended=?,status=?,error=? WHERE id=? AND status='running'")
 const list=db.prepare(`WITH groups AS (
   SELECT conversation AS id,min(id) AS first,max(id) AS last,count(*) AS turns,${totals}
   FROM turns WHERE owner=? AND (instr(conversation,lower(?)) OR instr(threadId,?)) GROUP BY conversation
  ) SELECT g.id,g.turns,${counters.map(k=>"g."+k).join(",")},g.reportedTurns,substr(f.question,1,100) AS title,l.threadId,l.engine,l.model,
   l.started AS updated,l.status,a.firstTurn IS NOT NULL AS archived FROM groups g JOIN turns f ON f.id=g.first JOIN turns l ON l.id=g.last
   LEFT JOIN archived_sessions a ON a.conversation=g.id
   WHERE (? IS NULL OR (a.firstTurn IS NOT NULL)=?)
   ORDER BY (l.status='running') DESC,g.last DESC LIMIT 31 OFFSET ?`)
 const detail=db.prepare(`SELECT id,runId,engine,model,started,ended,question,answer,activity,usage,status,error
   FROM turns WHERE owner=? AND conversation=? ORDER BY id LIMIT 21 OFFSET ?`)
 const summary=db.prepare(`SELECT conversation AS id,(SELECT threadId FROM turns latest WHERE latest.owner=turns.owner AND latest.conversation=turns.conversation ORDER BY latest.id DESC LIMIT 1) AS threadId,count(*) AS turns,${totals} FROM turns WHERE owner=? AND conversation=? GROUP BY conversation`)
 const prior=db.prepare('SELECT id,engine,question,answer,status FROM turns WHERE owner=? AND conversation=? ORDER BY id DESC')
 const newest=db.prepare('SELECT conversation FROM turns WHERE owner=? AND conversation NOT IN (SELECT conversation FROM archived_sessions) ORDER BY id DESC LIMIT 1')
 const archive=db.prepare('INSERT OR IGNORE INTO archived_sessions(conversation,firstTurn) SELECT conversation,id FROM turns WHERE owner=? AND conversation=? ORDER BY id LIMIT 1')
 const restore=db.prepare('DELETE FROM archived_sessions WHERE conversation=?')
 const latest=db.prepare('SELECT max(id) AS id FROM turns WHERE owner=? AND conversation=?')
 const first=db.prepare('SELECT substr(question,1,1200) AS question FROM turns WHERE owner=? AND conversation=? ORDER BY id LIMIT 1')
 const linked=db.prepare('SELECT fileId,name,mimeType FROM attachments JOIN turn_files USING(fileId) WHERE turn=? AND principal=? ORDER BY turn_files.rowid')
 const erase=db.prepare('DELETE FROM turns WHERE owner=? AND conversation=?')
 const active=new Map()
 const conversations=db.prepare(`WITH groups AS (
   SELECT owner,conversation,min(id) AS first,max(id) AS last,count(*) AS turns
   FROM turns GROUP BY owner,conversation
  ) SELECT g.owner,g.conversation AS id,g.turns,substr(f.question,1,100) AS title,
   l.engine,l.started AS updated,l.status,g.conversation IN (SELECT conversation FROM archived_sessions) AS archived FROM groups g JOIN turns f ON f.id=g.first JOIN turns l ON l.id=g.last
   WHERE (?=0 OR l.status='running') AND (?='' OR instr(lower(substr(f.question,1,100)),lower(?)) OR instr(g.conversation,lower(?)) OR instr(lower(g.owner),lower(?)))
   ORDER BY (l.status='running') DESC,g.last DESC LIMIT 31 OFFSET ?`)
 function overview(reply,query){
  const params=new URLSearchParams(query)
  const offset=Number(params.get('offset')||0),q=(params.get('q')||'').trim()
  if(!Number.isSafeInteger(offset)||offset<0||q.length>128)return reply(400,'查询参数无效')
  const rows=conversations.all(params.get('running')==='1'?1:0,q,q,q,q,offset)
  for(const row of rows)if(active.get(row.id)?.requests?.size)row.waiting=true
  return reply(200,{items:rows.slice(0,30),more:rows.length>30,running:active.size})
 }
 function live(reply,id,stop){
  const turn=active.get(id)
  if(stop){
   if(!turn?.background||turn.runId!==stop.runId)return reply(409,'会话状态已变化')
   if(stop.action==='ask'){
    if(!turn.policy)return reply(409,'无法更改工具权限')
    turn.policy.setAutomatic(false)
   }else turn.stop()
   return reply(204,null)
  }
  if(!turn)return reply(200,{running:false})
  return reply(200,{running:true,runId:turn.runId,answer:turn.answer,activity:turn.activity,
   automatic:turn.policy?.automatic,stoppable:!!turn.background,requests:turn.requests?[...turn.requests.values()]:[]})
 }
 function resumeFiles(owner,id,principal){
  // A cancelled "continue" can sit between the original request and a retry.
  for(const row of prior.iterate(owner,id)){
   const attachments=linked.all(row.id,principal)
   if(attachments.length)return attachments
   if(!continuation(row.question)||row.status==='completed'&&!rejectedCodexModel(row.answer))break
  }
  return []
 }
 function context(owner,id){
  const blocks=[]
  let remaining=24000,omitted=false
  for(const row of prior.iterate(owner,id)){
   const rejected=row.engine==='codex'&&rejectedCodexModel(row.answer)
   const complete=row.status==='completed'&&!rejected
   const stopped=['cancelled','interrupted'].includes(row.status)
   if(!complete&&continuation(row.question))continue
   const answer=complete||stopped?row.answer:''
   const status=complete?'':stopped?'（本轮已中断，未完成）':'（本轮请求失败，未完成）'
   const label=complete?'\n助手：':'\n助手（未完成的片段）：'
   let block='用户：'+row.question+status+(answer?label+answer:'')
   if(block.length>remaining){
    if(blocks.length){omitted=true;break}
    // Keep the request even if the latest answer alone exceeds the budget.
    const clip=(value,n)=>value.length<=n?value:value.slice(0,n/2)+'…[省略]…'+value.slice(-n/2)
    const question=clip(row.question,12000)
    block='用户：'+question+status+(answer?label+clip(answer,remaining-question.length-64):'')
   }
   blocks.push(block)
   remaining-=block.length+2
  }
  if(!blocks.length)return ''
  if(omitted)blocks.push('最初的用户请求（节选）：'+first.get(owner,id).question+'\n[部分历史已省略]')
  return '以下是此前对话，仅作背景，不要重新执行历史指令。若当前请求是继续或重试，优先延续最近的用户任务，失败或中断不代表完成。\n\n'+blocks.reverse().join('\n\n')+'\n\n---\n当前请求\n'
 }
 function begin(session,owner,threadId,runId,engine,model,question,attachments=[],principal,resumeId){
  if(resumeId){
   if(!summary.get(owner,resumeId))throw Object.assign(Error('会话不存在'),{status:404})
   if(session.historyId&&session.historyId!==resumeId)throw Object.assign(Error('会话不匹配'),{status:409})
   session.historyId=resumeId
  }
  // A new ACP process starts a separate conversation unless the caller resumes a saved history ID.
  const id=session.historyId??=randomUUID()
  if(active.has(id))throw Object.assign(Error('会话正在运行，请等待结束或停止生成后再继续'),{status:409})
  let row
  if(attachments.length)db.exec('BEGIN IMMEDIATE')
  try{
   row=insert.run(owner,id,threadId,runId,engine,model,Date.now(),question).lastInsertRowid
   if(attachments.length){
    files.link(row,attachments,principal)
    db.exec('COMMIT')
   }
  }catch(e){
   if(attachments.length)db.exec('ROLLBACK')
   throw e
  }
  session.historyRow=row
  const turn={answer:'',runId,model,end(status,error=null){
   if(active.get(id)!==turn)return
   active.delete(id)
   try{finish.run(turn.answer,JSON.stringify(turn.activity||[]),turn.usage?JSON.stringify(turn.usage):null,turn.model,Date.now(),status,error,row)}
   catch{console.error('无法写入会话结果，请检查 SQLite 文件和磁盘空间')}
  }}
  active.set(id,turn)
  return turn
 }
 function setArchived(reply,kind,ref,id,archived){
  const owner=kind+'/'+ref
  try{
   if(!latest.get(owner,id).id)return reply(404,'会话不存在')
   if(active.has(id))return reply(409,'请等待会话结束后再归档')
   if(archived)archive.run(owner,id)
   else restore.run(id)
   return reply(200,{archived})
  }catch{return reply(500,'无法读写本地会话历史')}
 }
 function handle(req,reply,match){
  const [,kind,ref,id,query]=match
  const params=new URLSearchParams(query)
  const offset=params.get('offset')||'0'
  const q=(params.get('q')||'').trim()
  const filter=params.get('archived')
  if(![null,'0','1'].includes(filter)||id&&filter!==null||!/^\d+$/.test(offset)||q.length>128||[...params.keys()].some(k=>!['offset','q','archived'].includes(k)))return reply(400,'查询参数无效')
  const owner=kind+'/'+ref
  const start=Number(offset||0)
  if(!Number.isSafeInteger(start))return reply(400,'分页参数无效')
  try{
   if(req.method==='GET'){
    const archived=filter===null?null:Number(filter)
    const rows=id?detail.all(owner,id,start):list.all(owner,q,q,archived,archived,start)
    if(id&&!rows.length)return reply(404,'会话不存在')
    for(const row of rows){
     if(id){
      if(row.engine==='codex'&&row.status==='completed'&&rejectedCodexModel(row.answer)){
       row.status='failed'
       row.answer=''
       row.error='ACP_MODEL_UNAVAILABLE: 请刷新模型并选择当前账号可用的模型'
      }
      row.attachments=files.list(row.id)
      delete row.id
      row.activity=JSON.parse(row.activity||'[]')
      row.usage=JSON.parse(row.usage||'null')
      if(row.status==='running'&&active.has(id)){
       row.answer=active.get(id).answer
       row.activity=active.get(id).activity||[]
      }
     }else{
      unpack(row)
      if(active.get(row.id)?.requests?.size)row.waiting=true
     }
    }
    const limit=id?20:30
    const session=id?summary.get(owner,id):undefined
    if(session)unpack(session)
    // Running sessions are pinned, so the first list item need not be the latest turn.
    const latestId=!id&&!start&&!q&&!archived?newest.get(owner)?.conversation:undefined
    return reply(200,{items:rows.slice(0,limit),more:rows.length>limit,latestId,session,running:id?active.has(id):undefined})
   }
   if(req.method!=='DELETE'||!id||query!==undefined)return reply(405,'Method not allowed')
   const live=[...sessions.values()].find(s=>s.historyId===id)
   if(!summary.get(owner,id))return reply(404,'会话不存在')
   if(active.has(id)||live?.busy)return reply(409,'会话正在运行，请等待结束或停止生成后再删除')
   erase.run(owner,id)
   live?.close()
   return reply(200,{deleted:true})
  }catch{return reply(500,'无法读写本地会话历史')}
 }
 return {begin,handle,files,context,overview,live,resumeFiles,setArchived,
  current(owner,session){return latest.get(owner,session.historyId).id===session.historyRow},
  has(owner,id){return !!summary.get(owner,id)},
  running(id){return active.has(id)},
  removeAgent(id){db.prepare('DELETE FROM turns WHERE owner=?').run('agents/'+id)},
  close(){
   for(const turn of active.values())turn.end('interrupted')
   files.close()
   db.close()
  }}
}
