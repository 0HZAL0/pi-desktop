const {DatabaseSync}=require('node:sqlite')
const path=require('node:path'),fs=require('node:fs')
const {aggregate,tokens,counts:usageCounts}=require('./totals.js')
const {randomUUID,createHash}=require('node:crypto')
const pricing=require('./prices.js')
const continuation=require('./continuation.cjs')
const {transcript,sessionFile}=require('./backup-chats.cjs')
const number=n=>Number.isFinite(n)&&n>=0?n:null
const manualPrice=(items,provider,model)=>items.find(p=>'desktop-'+p.id===provider)?.models.find(p=>p.id===model)?.price
const prefs=v=>({
  windows:require('./context-window.js').clean(v?.windows),
  ...(typeof v?.continuity==='boolean'?{continuity:v.continuity}:{}),
  enabled:v?.enabled!==false,policy:['native','custom','ask'].includes(v?.policy)?v.policy:'native',
  threshold:Number.isInteger(v?.threshold)&&v.threshold>=10&&v.threshold<=99?v.threshold:80,
  currency:v?.currency==='CNY'?'CNY':'USD',rate:number(v?.rate)>0&&v.rate<=10000?v.rate:null,
  inrRate:number(v?.inrRate)>0&&v.inrRate<=10000?v.inrRate:null
})
function sanitize(text,full=false){
  const clean=String(text??'')
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi,'[私钥已隐藏]')
    .replace(/\b(Bearer|Basic)\s+\S+|\b(?:sk-|gh[pousr]_|github_pat_|AKIA|AIza)[\w.-]+/gi,'[已隐藏]')
    .replace(/((?:[\w-]*(?:passw(?:or)?d|token|secret|api[_-]?key|authorization|cookie))["']?\s*[=:]\s*)(?:"[^"]*"|'[^']*'|[^\s,;&]+)/gi,'$1[已隐藏]')
    .replace(/(https?:\/\/)[^/\s@]+@/gi,'$1[已隐藏]@')
    .replace(/(https?:\/\/[^\s?]+)\?[^\s]+/gi,'$1?…')
  return full===true?clean:clean.replace(/^(.{6000})[\s\S]+$/s,'$1\n… 已截断')
}
// Never use the edited provider view as the transcript. Match each persisted
// tool occurrence, retaining any live, not-yet-flushed messages from the RPC.
function restoreToolOutput(raw,messages){
  const key=m=>JSON.stringify([m.toolCallId,m.toolName,m.timestamp])
  const originals=new Map()
  for(const m of raw)if(m.role==='toolResult'){
    const id=key(m)
    originals.set(id,originals.has(id)?null:m)
  }
  if(!originals.size)return messages
  return messages.map(m=>m.role==='toolResult'?originals.get(key(m))??m:m)
}
// Resource arguments may contain serialized JSON, edit arrays can be nested.
// Only send a bounded, redacted presentation to the renderer.
const {redact,sensitive}=require('./chat-errors.js')
function toolArgs(args){
  const safe=value=>sanitize(redact(String(value??'')))
  let params=''
  if(args&&typeof args==='object'){
    try{
      params=JSON.stringify(args,(key,value)=>sensitive.test(key)?'[已隐藏]':
        typeof value==='string'?safe(value):value,2)
      if(params.length>6000)params=params.slice(0,6000)+'\n… 已截断'
    }catch{params='参数不可用'}
  }
  return {command:safe(args?.command),path:safe(args?.path),params,
    target:safe(args?.pattern||args?.operation||args?.ref)}
}
function tool(e){
  const result=e.result??e.partialResult
  // Preview the returned snapshot only. Never resolve a tool argument as a file or URL.
  const images=[]
  let remaining=16*1024*1024
  if(e.type==='tool_execution_end')for(const p of result?.content??[]){
    if(p.type!=='image')continue
    if(!/^image\/(png|jpeg|webp|gif)$/.test(p.mimeType)||typeof p.data!=='string'||
      p.data.length>remaining||!/^[A-Za-z0-9+/]+={0,2}$/.test(p.data)){
      images.push(null)
      continue
    }
    remaining-=p.data.length
    images.push('data:'+p.mimeType+';base64,'+p.data)
  }
  return {id:e.toolCallId,name:e.toolName,phase:e.type.split('_').at(-1),error:!!e.isError,
    ...toolArgs(e.args),
    ...(images.length?{images}:{}),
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
      if(p.type==='toolCall')return [{type:p.type,id:p.id,name:p.name,arguments:toolArgs(p.arguments)}]
      const text=publicSummary(p)
      return text?[{type:'summary_text',text}]:[]
    })
    return {...m,content}
  })
}
function entriesFor(data,c,entries=transcript(data,c)){
  const versions=require('./message-versions.cjs'),edits=new Map()
  const map=new Map(entries.filter(e=>e.id).map(e=>[e.id,e]))
  const branch=[]
  let e=entries.at(-1)
  while(e?.id&&map.delete(e.id)){
    if(versions.edited(e)&&!edits.has(e.targetId))edits.set(e.targetId,e.replacement?.content)
    if(e.type==='message'){
      const m={...e.message,entryId:e.id}
      if(m.role==='assistant'&&edits.has(e.id))m.content=edits.get(e.id)
      delete m.attachmentLayout // Only the verified local parent entry may supply the layout.
      const layout=require('./attachment-record.cjs').read(e,map.get(e.parentId))
      if(layout)m.attachmentLayout=layout
      branch.push(m)
    }
    if(e.type==='custom_message'&&e.customType===continuation.type)
      branch.push({role:'custom',customType:e.customType,details:e.details,entryId:e.id,timestamp:Date.parse(e.timestamp)})
    if(e.type==='compaction'){
      const meta=e.details?.desktop||e.details?.summaryRoute
      branch.push({role:'compaction',content:e.summary,timestamp:e.timestamp,tokensBefore:e.tokensBefore,
      ...(meta?{summaryModel:meta.model,after:meta.after,trigger:meta.trigger,...(meta.routeReason?{routeReason:meta.routeReason}:{})}:{}),
      entryId:e.id,...(e.details?.desktop?.version===1?{restorable:true}:{})})
    }
    e=map.get(e.parentId)
  }
  branch.reverse()
  versions.decorate(entries,branch,c.fallbacks)
  return branch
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
  const byKey=db.prepare('SELECT metrics FROM requests WHERE key=?')
  const reconcile=db.prepare('UPDATE requests SET metrics=? WHERE key=?')
  function summary(c,{operationId,provider,model,usage,timestamp=Date.now()}){
    record(c,{provider,model,usage,timestamp},{operationId,provisional:true},'compaction')
  }
  function record(c,m,timing={},kind='assistant',items){
    if(m.desktopSideCopy===true&&m.usage?.totalTokens===0)return // Billed on the original side request.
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
    const operation=kind==='compaction'&&typeof timing.operationId==='string'&&/^[a-f0-9-]{36}$/.test(timing.operationId)
      ?hash(['summary',timing.operationId,provider,model,1]):null
    const fingerprint=operation||event||hash([rootId,legacy,timing.liveId??m.responseId??m.toolCallId??ephemeral.get(m)])
    if(event&&!operation){
      const previous=pending.all(t).find(row=>{
        if(row.chat!==c.id&&row.chat!==rootId)return false
        return row.key===legacy||JSON.parse(row.metrics).legacy===legacy
      })
      if(previous){bind.run(event,previous.key);return}
    }
    const service=(items??providers.list()).find(p=>'desktop-'+p.id===provider)
    const manual=service?.models.find(p=>p.id===model)?.price
    const {price,mode:billingMode,subscription}=service?.ratesFrom>t?{mode:'historical'}:pricing.quote(model,counts,{tier:m.serviceTier,cacheTTL:m.cacheTTL,timestamp:t},service?.billing,manual)
    const cost=billingMode==='free'?0:pricing.estimate(counts,price)
    const duration=number(m.durationMs)??number(timing.duration)
    const first=number(timing.first)??number(m.timeToFirstTokenMs)
    const metrics={legacy,liveId:timing.liveId,...counts,model,provider,first,duration,cost,currency:price?.currency||'USD',
      summaryMs:number(timing.summaryMs),speed:first!=null&&duration>first&&counts.output!=null?counts.output*1000/(duration-first):null,
      mode:c.mode??0,assistant:c.assistantHistory?.find(a=>t<=a.until)?.id||c.assistantId||'',kind,
      project:c.folder===root?'':createHash('sha256').update(identity(c.folder)).digest('hex'),
      outcome:m.stopReason==='aborted'?'中止':m.stopReason==='error'||m.errorMessage||m.isError?'失败':'成功'}
    if(typeof timing.effort==='string')metrics.effort=timing.effort
    if(Number.isSafeInteger(timing.retries))metrics.retries=timing.retries
    metrics.billingMode=billingMode
    if(subscription)metrics.subscription=subscription
    if(cost==null)metrics.costReason=billingMode==='historical'?'historical':['monthly','usage'].includes(billingMode)?billingMode:
      !price&&!pricing.lookup(model)?'unpriced':'incomplete'
    if(operation){
      metrics.operationId=timing.operationId
      metrics.attempt=1
      if(timing.provisional)metrics.outcome='未提交'
      const existing=byKey.get(operation)
      if(existing){
        const old=JSON.parse(existing.metrics)
        if(old.outcome!=='未提交'||timing.provisional&&old.input!=null)return
        if(metrics.input==null&&old.input!=null)Object.assign(metrics,old,{outcome:'成功'})
        reconcile.run(JSON.stringify(metrics),operation)
      }
    }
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
      else if(e.usage||e.type==='compaction'&&e.details?.desktop?.operationId){
        const info=e.type==='compaction'&&(e.details?.desktop||e.details?.summaryRoute)
        const source=(info?.version===1||!!e.details?.summaryRoute)&&typeof info?.model==='string'&&typeof info.provider==='string'
          ?{model:info.model,provider:info.provider}:{}
        record(c,{...e,...source,timestamp:Date.parse(e.timestamp)}, {eventId:e.id,operationId:info?.version===1?info.operationId:undefined},e.type,items)
      }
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
  const findLive=db.prepare('SELECT json_extract(metrics,\'$.liveId\') AS liveId, json_extract(metrics,\'$.duration\') AS duration FROM requests WHERE key=(SELECT request FROM identities WHERE event=?)')
  function attachLiveIds(c,messages){
    const rootId=origin(c)
    for(const m of messages)if(m.role==='assistant'&&m.entryId){
      const event=hash([rootId,m.role,number(m.timestamp)??Date.parse(m.timestamp),m.entryId])
      const row=findLive.get(event)
      if(row?.liveId){
        m.liveId=row.liveId
        // Some providers omit SDK timing. Only use a measured, event-bound duration.
        if(m.durationMs==null&&number(row.duration)!=null)m.durationMs=row.duration
      }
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
      // Old rows did not record why the cost was unknown. Only recover the
      // newly supported DeepSeek aliases, without rewriting the original bill.
      if(m.cost==null&&!m.costReason){
        const manual=manualPrice(items,m.provider,m.model)
        if(pricing.deepSeekBase(m.model)){
          const price=manual??pricing.automatic(m.model,m,{timestamp:row.stamp})
          m.cost=pricing.estimate(m,price)
          if(m.cost!=null)m.currency=price.currency||'USD'
        }
        if(!manual&&!pricing.lookup(m.model))m.costReason='unpriced'
      }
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
  return {read,record,summary,attachLiveIds,importHistory,ingest,clear,close:()=>db.close()}
}
function csv(rows){
  const fields={stamp:'时间',provider:'提供商',model:'模型',mode:'模式',assistant:'助手',project:'项目',chatId:'会话 ID',kind:'类型',outcome:'状态',
    assistantId:'助手 ID',projectId:'项目 ID',providerId:'提供商 ID',modelId:'模型 ID',modeId:'模式 ID',
    input:'输入',output:'输出',cacheRead:'缓存读取',cacheWrite:'缓存写入',first:'首字 ms',duration:'耗时 ms',speed:'Token/s',cost:'预估费用',currency:'币种',billingMode:'计费方式',costReason:'费用说明',subscription:'月费（不按请求分摊）'}
  const quote=v=>'"'+String(v??'未知').replace(/^[\s]*[=+@-]/,"'$&").replaceAll('"','""')+'"'
  const names={monthly:'包月订阅',usage:'仅统计用量',free:'免费或本地',reference:'官方参考价格',multiply:'倍率',custom:'自定义',override:'模型覆盖',historical:'历史规则未知',unpriced:'无参考价',incomplete:'用量或单价不完整'}
  const data=rows.map(m=>({...m,stamp:new Date(m.stamp).toISOString(),billingMode:names[m.billingMode]||'',
    costReason:names[m.costReason]||'',subscription:m.subscription?m.subscription.amount+' '+m.subscription.currency:'',
    ...(['usage','monthly'].includes(m.costReason)?{cost:'',currency:''}:{})}))
  return '\ufeff'+[Object.values(fields),...data.map(m=>Object.keys(fields).map(k=>m[k]))].map(r=>r.map(quote).join(',')).join('\r\n')
}
module.exports={aggregate,tokens,prefs,sanitize,tool,toolArgs,publicSummary,history,restoreToolOutput,openUsage,csv,entriesFor}

