const {DatabaseSync}=require('node:sqlite')
const path=require('node:path'),fs=require('node:fs')
const {aggregate,tokens,counts:usageCounts}=require('./totals.js')
const {randomUUID,createHash}=require('node:crypto')
const pricing=require('./prices.js')
const {transcript,sessionFile}=require('./backup-chats.cjs')
const number=n=>Number.isFinite(n)&&n>=0?n:null
const prefs=v=>({
  windows:require('./context-window.js').clean(v?.windows),
  enabled:v?.enabled!==false,policy:['native','custom','ask'].includes(v?.policy)?v.policy:'native',
  threshold:Number.isInteger(v?.threshold)&&v.threshold>=10&&v.threshold<=99?v.threshold:80,
  currency:v?.currency==='CNY'?'CNY':'USD',rate:number(v?.rate)>0&&v.rate<=10000?v.rate:null,
  inrRate:number(v?.inrRate)>0&&v.inrRate<=10000?v.inrRate:null
})
function sanitize(text){
  return String(text??'')
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi,'[私钥已隐藏]')
    .replace(/\b(Bearer|Basic)\s+\S+|\b(?:sk-|gh[pousr]_|github_pat_|AKIA|AIza)[\w.-]+/gi,'[已隐藏]')
    .replace(/((?:[\w-]*(?:passw(?:or)?d|token|secret|api[_-]?key|authorization|cookie))["']?\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s,;&]+)/gi,'$1[已隐藏]')
    .replace(/(https?:\/\/)[^/\s@]+@/gi,'$1[已隐藏]@')
    .replace(/(https?:\/\/[^\s?]+)\?[^\s]+/gi,'$1?…')
    .replace(/^(.{6000})[\s\S]+$/s,'$1\n… 已截断')
}
function tool(e){
  const result=e.result??e.partialResult
  return {id:e.toolCallId,name:e.toolName,phase:e.type.split('_').at(-1),error:!!e.isError,
    path:sanitize(e.args?.path),command:sanitize(e.args?.command),
    output:sanitize(result?.content?.filter(p=>p.type==='text').map(p=>p.text).join('\n')),
    ms:number(e.durationMs)}
}
// Keep only Pi's explicit summary fields. Raw thinking blocks may contain private model state.
function publicSummary(p){
  if(p?.redacted)return ''
  if(p?.type==='thinking'&&p.thinkingSignature){
    try{
      const item=JSON.parse(p.thinkingSignature)
      if(item.type==='reasoning'&&Array.isArray(item.summary))
        return sanitize(item.summary.filter(x=>x.type==='summary_text').map(x=>x.text).join('\n'))
    }catch{}
  }
  if(p?.type==='reasoning_summary' || p?.type==='summary_text')return sanitize(p.text)
  if(p?.type==='thinking'&&typeof p.summary==='string')return sanitize(p.summary)
  return ''
}
function history(messages){
  return messages.map(m=>{
    if(m.role==='toolResult')return {role:m.role,tool:tool({toolCallId:m.toolCallId,toolName:m.toolName,result:m,isError:m.isError,type:'tool_execution_end',durationMs:m.durationMs})}
    if(m.role!=='assistant')return m
    if(!Array.isArray(m.content))return m
    const content=m.content.flatMap(p=>{
      if(p.type==='text')return [{type:'text',text:p.text}]
      if(p.type==='toolCall')return [{type:p.type,id:p.id,name:p.name,arguments:{path:sanitize(p.arguments?.path),command:sanitize(p.arguments?.command)}}]
      const text=publicSummary(p)
      return text?[{type:'summary_text',text}]:[]
    })
    return {...m,content}
  })
}
function entriesFor(data,c){
  const entries=transcript(data,c)
  const map=new Map(entries.filter(e=>e.id).map(e=>[e.id,e]))
  const branch=[]
  let e=entries.at(-1)
  while(e?.id&&map.delete(e.id)){
    if(e.type==='message'){
      const m={...e.message,entryId:e.id}
      const layout=require('./attachment-record.cjs').read(e,map.get(e.parentId))
      if(layout)m.attachmentLayout=layout
      branch.push(m)
    }
    if(e.type==='compaction')branch.push({role:'compaction',content:e.summary,timestamp:e.timestamp,tokensBefore:e.tokensBefore})
    e=map.get(e.parentId)
  }
  return branch.reverse()
}
function openUsage(data,library,root,providers,identity=folder=>folder){
  const db=new DatabaseSync(path.join(data,'usage.sqlite'))
  db.exec('PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS requests(key TEXT PRIMARY KEY,chat TEXT,stamp INTEGER,metrics TEXT); CREATE INDEX IF NOT EXISTS chat_time ON requests(chat,stamp); CREATE TABLE IF NOT EXISTS reset(at INTEGER)')
  // Bind live measurements and legacy rows to Pi's persistent entry IDs once available.
  db.exec('CREATE TABLE IF NOT EXISTS identities(event TEXT PRIMARY KEY,request TEXT UNIQUE); CREATE INDEX IF NOT EXISTS by_event_time ON requests(stamp)')
  const known=db.prepare('SELECT request FROM identities WHERE event=?')
  const bind=db.prepare('INSERT OR IGNORE INTO identities VALUES(?,?)')
  const pending=db.prepare('SELECT * FROM requests r WHERE stamp=? AND NOT EXISTS (SELECT 1 FROM identities WHERE request=r.key) ORDER BY rowid')
  const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
  const ephemeral=new WeakMap()
  function origin(c){
    const seen=new Set()
    while(c.parentChat&&!c.usageRoot&&!seen.has(c.id)){
      seen.add(c.id)
      c=library.chats.find(x=>x.id===c.parentChat)||{id:c.parentChat}
    }
    return c.usageRoot||c.id
  }
  const add=db.prepare('INSERT OR IGNORE INTO requests VALUES(?,?,?,?)')
  const cut=db.prepare('SELECT at FROM reset').get()?.at??0
  let since=cut
  const files=new Map()
  function record(c,m,timing={},kind='assistant',items){
    const t=number(m.timestamp)??Date.parse(m.timestamp)
    if(!Number.isFinite(t)||t<=since)return
    const counts=usageCounts(m)
    const provider=String(m.provider||'未知').slice(0,128),model=String(m.model||'未知').slice(0,256)
    const legacy=hash([kind,t,provider,model,m.responseId||m.toolCallId,counts,m.stopReason])
    const rootId=origin(c)
    const eventId=timing.eventId??m.entryId
    const event=eventId&&hash([rootId,kind,t,eventId])
    if(event&&known.get(event))return
    if(!ephemeral.has(m))ephemeral.set(m,randomUUID())
    const fingerprint=event||hash([rootId,legacy,timing.liveId??m.responseId??m.toolCallId??ephemeral.get(m)])
    if(event){
      const previous=pending.all(t).find(row=>{
        if(row.chat!==c.id&&row.chat!==rootId)return false
        return row.key===legacy||JSON.parse(row.metrics).legacy===legacy
      })
      if(previous){bind.run(event,previous.key);return}
    }
    const manual=(items??providers.list()).find(p=>'desktop-'+p.id===provider)?.models.find(p=>p.id===model)?.price
    const price=manual??pricing.automatic(model,counts,{tier:m.serviceTier,cacheTTL:m.cacheTTL,timestamp:t})
    const cost=price?pricing.estimate(counts,price):null
    const duration=number(m.durationMs)??number(timing.duration)
    const first=number(timing.first)??number(m.timeToFirstTokenMs)
    const metrics={legacy,liveId:timing.liveId,...counts,model,provider,first,duration,cost,currency:price?.currency||'USD',
      summaryMs:number(timing.summaryMs),speed:first!=null&&duration>first&&counts.output!=null?counts.output*1000/(duration-first):null,
      mode:c.mode??0,assistant:c.assistantId||'',kind,
      project:c.folder===root?'':createHash('sha256').update(identity(c.folder)).digest('hex'),
      outcome:m.stopReason==='aborted'?'中止':m.stopReason==='error'||m.errorMessage||m.isError?'失败':'成功'}
    add.run(fingerprint,c.id,t,JSON.stringify(metrics))
    if(event)bind.run(event,fingerprint)
    return metrics
  }
  function ingest(c,items){
    const file=sessionFile(data,c)
    if(!file)return
    const stat=fs.statSync(file),key=file+':'+stat.size+':'+stat.mtimeMs
    if(files.get(c.id)===key)return
    for(const e of transcript(data,c)){
      if(e.message?.role==='assistant'||e.message?.role==='toolResult'&&e.message.usage)
        record(c,e.message,{eventId:e.id},e.message.role,items)
      else if(e.usage)record(c,{...e,timestamp:Date.parse(e.timestamp)}, {eventId:e.id},e.type,items)
    }
    files.set(c.id,key)
  }
  function importHistory(){
    const items=providers.list()
    const chats=[...library.chats,...library.trash.flatMap(t=>t.chats||[])]
    // Original sessions take precedence over their forked copies.
    let skipped=0
    db.exec('BEGIN')
    try{
      for(const c of chats.reverse())try{ingest(c,items)}catch{skipped++}
      db.exec('COMMIT')
    }catch(e){db.exec('ROLLBACK');throw e}
    return skipped
  }
  const findLive=db.prepare('SELECT json_extract(metrics,\'$.liveId\') AS liveId FROM requests WHERE key=(SELECT request FROM identities WHERE event=?)')
  function attachLiveIds(c,messages){
    const rootId=origin(c)
    for(const m of messages)if(m.role==='assistant'&&m.entryId){
      const event=hash([rootId,m.role,number(m.timestamp)??Date.parse(m.timestamp),m.entryId])
      const id=findLive.get(event)?.liveId
      if(id)m.liveId=id
    }
  }
  function read(chat,messages=[]){
    const items=providers.list()
    const profiles=new Map(library.assistants?.map(a=>[a.id,a.name]))
    const projects=new Map()
    for(const [mode,g] of Object.entries(library.projectsByMode))for(const f of g.folders)
      projects.set(mode+createHash('sha256').update(identity(f)).digest('hex'),g.projectMeta[f]?.title||path.basename(f))
    const labels=new Map(library.chats.map((c,i)=>[c.id,c.title||'对话 '+(i+1)]))
    const settings=prefs(library.insights)
    // Include inherited replies only when their actual IDs occur on this branch.
    const entries=new Map()
    const session=chat&&library.chats.find(c=>c.id===chat)
    if(session){
      const rootId=origin(session)
      for(const m of messages)if(m.role==='assistant'&&m.entryId)
        entries.set(hash([rootId,m.role,number(m.timestamp)??Date.parse(m.timestamp),m.entryId]),m.entryId)
    }
    const select='SELECT r.*,i.event FROM requests r LEFT JOIN identities i ON i.request=r.key'
    const rows=chat?db.prepare(select+' WHERE r.chat=? OR i.event IN (SELECT value FROM json_each(?)) ORDER BY r.stamp,r.rowid').all(chat,JSON.stringify([...entries.keys()])):
      db.prepare(select+' ORDER BY r.stamp,r.rowid').all()
    return rows.map(row=>{
      const {legacy,...m}=JSON.parse(row.metrics)
      m.sourceCurrency=m.currency
      if(m.cost!=null&&m.cost!==0&&m.currency!==settings.currency){
        const perDollar={USD:1,CNY:settings.rate,INR:settings.inrRate}
        const from=perDollar[m.currency],to=perDollar[settings.currency]
        m.cost=from&&to?m.cost/from*to:null
      }
      return {...m,eventId:row.event||row.key,entryId:entries.get(row.event),currency:settings.currency,providerId:m.provider,modelId:encodeURIComponent(m.provider)+'/'+encodeURIComponent(m.model),
        assistantId:m.mode?'none':m.assistant||'default',projectId:m.project?m.mode+m.project:'default:'+m.mode,modeId:String(m.mode),stamp:row.stamp,chat:labels.get(row.chat)||'已移除的会话',chatId:row.chat,
        mode:['聊天','查阅','编程'][m.mode],assistant:m.mode?'无':profiles.get(m.assistant)||'默认助手',
        project:m.project?projects.get(m.mode+m.project)||'已移除项目':'默认工作区',
        provider:items.find(p=>'desktop-'+p.id===m.provider)?.name||m.provider}
    })
  }
  function clear(){
    const now=Date.now()
    db.exec('BEGIN; DELETE FROM identities; DELETE FROM requests; DELETE FROM reset; INSERT INTO reset VALUES('+now+'); COMMIT; PRAGMA wal_checkpoint(TRUNCATE)')
    since=now
  }
  return {read,record,attachLiveIds,importHistory,ingest,clear,close:()=>db.close()}
}
function csv(rows){
  const fields={stamp:'时间',provider:'提供商',model:'模型',mode:'模式',assistant:'助手',project:'项目',chatId:'会话 ID',kind:'类型',outcome:'状态',
    assistantId:'助手 ID',projectId:'项目 ID',providerId:'提供商 ID',modelId:'模型 ID',modeId:'模式 ID',
    input:'输入',output:'输出',cacheRead:'缓存读取',cacheWrite:'缓存写入',first:'首字 ms',duration:'耗时 ms',speed:'Token/s',cost:'预估费用',currency:'币种'}
  const quote=v=>'"'+String(v??'未知').replace(/^[\s]*[=+@-]/,"'$&").replaceAll('"','""')+'"'
  return '\ufeff'+[Object.values(fields),...rows.map(m=>Object.keys(fields).map(k=>k==='stamp'?new Date(m.stamp).toISOString():m[k]))].map(r=>r.map(quote).join(',')).join('\r\n')
}
module.exports={aggregate,tokens,prefs,sanitize,tool,publicSummary,history,openUsage,csv,entriesFor}

