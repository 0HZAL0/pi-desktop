const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {openUsage,csv,prefs,history,tool,publicSummary}=require('./usage.cjs')
const {estimate,automatic,clean}=require('./prices.js')
test('工具图片仅展示已完成的内嵌位图，实时和历史一致，文字复制不含图片数据',()=>{
  const content=[{type:'text',text:'Read image file [image/png]'},
    {type:'image',mimeType:'image/png',data:'YWJj',extra:'private'},
    {type:'image',mimeType:'image/webp',data:'ZGVm'},
    {type:'image',mimeType:'image/svg+xml',data:'YWJj'},
    {type:'image',mimeType:'image/jpeg',data:'https://example.org/image.jpg'},
    {type:'image',mimeType:'image/png'}]
  const result={role:'toolResult',toolName:'read',toolCallId:'pic',content}
  const live=tool({type:'tool_execution_end',toolName:'read',toolCallId:'pic',result})
  assert.deepEqual(live.images,['data:image/png;base64,YWJj','data:image/webp;base64,ZGVm',null,null,null])
  assert.equal(live.output,content[0].text)
  assert.deepEqual(history([result])[0].tool,live)
  assert.equal(tool({type:'tool_execution_update',partialResult:result}).images,undefined)
  assert.equal(tool({type:'tool_execution_end',result:{content:[content[0]]}}).images,undefined)
  assert.equal(content[1].extra,'private')
})
test('实时调用与历史详情使用同一份脱敏参数，保留读取范围、嵌套编辑和搜索条件',()=>{
  const args={path:'notes.txt',offset:2,limit:1,pattern:'TODO',edits:[{oldText:'abc',newText:'def'}],
    token:{nested:'private-value'},argument:'{"apiKey":"sensitive-value"}',command:'curl https://example.org/?key=bad-key'}
  const live=tool({type:'tool_execution_start',args})
  const [m]=history([{role:'assistant',content:[{type:'toolCall',arguments:args}]}])
  const saved=m.content[0].arguments
  assert.equal(saved.params,live.params)
  assert.equal(saved.target,'TODO')
  assert.doesNotMatch(JSON.stringify([saved,live]),/private-value|sensitive-value|bad-key/)
  const parsed=JSON.parse(saved.params)
  assert.deepEqual(parsed.edits,args.edits)
  assert.equal(parsed.offset,2)
  assert.equal(parsed.limit,1)
  assert.equal(args.token.nested,'private-value')
  const long=tool({type:'tool_execution_start',args:{content:'a'.repeat(12000)}})
  assert.match(long.params,/已截断$/)
  assert.ok(long.params.length<6050)
})
test('模型请求含标题、旁问、计划、审查和未提交摘要，排除工具计量',()=>{
  const {modelRequests}=require('./totals.js')
  const rows=['assistant','btw','plan','review','title','compaction','branch_summary','toolResult'].map((kind,i)=>
    ({kind,outcome:['成功','失败','中止','成功','成功','未提交','成功','成功'][i]}))
  assert.deepEqual(modelRequests(rows),rows.slice(0,-1))
  assert.equal(modelRequests(rows).filter(r=>r.outcome==='未提交').length,1)
})
test('usage: only explicitly marked public summaries, masked and bounded tool output',()=>{
  assert.equal(publicSummary({type:'thinking',thinking:'hidden'}),'')
  assert.equal(publicSummary({type:'thinking',thinkingSignature:'{"type":"reasoning","summary":[{"type":"summary_text","text":"OK"}]}'}),'OK')
  const event={type:'tool_execution_end',toolCallId:'t1',args:{command:'export API_KEY=secret'},result:{content:[{type:'text',text:'Bearer raw-token\n'+'a'.repeat(8000)}]}}
  const item=tool(event)
  assert.equal(item.id,'t1')
  assert.doesNotMatch(JSON.stringify(item),/raw-token|secret/)
  assert.ok(item.output.length<6050)
  const safe=history([{role:'assistant',content:[{type:'thinking',thinking:'private'},{type:'text',text:'hello'}]}])
  assert.doesNotMatch(JSON.stringify(safe),/private/)
})
test('usage: price matching, empty pricing, invalid and unknown counters',()=>{
  assert.equal(automatic('x-gpt-5.4'),null)
  assert.equal(estimate({input:1000000,cacheRead:0,cacheWrite:0,output:0},automatic('gpt-5.4')),2.5)
  assert.equal(estimate({input:1},automatic('gpt-5.4')),null)
  assert.throws(()=>clean({input:-1}))
  assert.equal(prefs({threshold:101,policy:'fake'}).threshold,80)
  assert.equal(prefs().policy,'native')
})
test('Flash prices distinguish cached input, peak boundaries, weekends and holidays',()=>{
  const id='deepseek-ai/DeepSeek-V4.1-Flash'
  const fee=(model,time)=>estimate({input:1000000,output:1000000,cacheRead:1000000,cacheWrite:0},
    automatic(model,{}, {timestamp:Date.parse(time)}))
  assert.equal(fee('glm-5.3-flash','2026-12-21T09:00:00Z'),0.68)
  for(const [time,peak] of [['00:59:59',false],['01:00:00',true],['03:59:59',true],['04:00:00',false],
      ['06:00:00',true],['09:59:59',true],['10:00:00',false]]){
    assert.equal(fee(id,'2026-12-21T'+time+'Z'),peak?1.506:0.753)
  }
  for(const date of ['2026-12-20','2026-10-01','2027-02-10','2027-09-15']){
    assert.equal(fee(id.toLowerCase(),date+'T02:00:00Z'),0.753)
  }
  assert.equal(automatic('proxy/'+id),null)
  assert.deepEqual(automatic('glm-5.3-flashx').base,[0.37,1.25,0.075,null])
  assert.equal(automatic('glm-5.3-flashx-test'),null)
  assert.equal(estimate({input:1,output:1,cacheRead:0,cacheWrite:1},automatic(id)),null)
})
test('DeepSeek 日期版使用同系列峰谷价格，精确规则优先，拒绝非法日期和未知系列',()=>{
  const prices=require('./prices.js'),items=require('./official-prices.json').items
  const off={timestamp:Date.parse('2026-12-21T04:00Z')},peak={timestamp:Date.parse('2026-12-21T01:00Z')}
  for(const id of ['deepseek-v4.1-flash','deepseek-v4.1-flash-1017','DeepSeek-V4.1-Flash-1214',
    'deepseek-ai/DeepSeek-V4.1-Flash-1214','deepseek-v4.1-flash-0229','deepseek-flash-0101','deepseek-v4-flash-1231']){
    assert.deepEqual(automatic(id,{},off).base,[.15,.60,.003,null])
    assert.deepEqual(automatic(id,{},peak).peak,[.30,1.20,.006,null])
    assert.equal(automatic(id,{},peak).input,.30)
  }
  assert.equal(automatic('deepseek-v4-pro-0813',{},peak).input,1.32)
  for(const suffix of ['','101','0000','1301','1131','0230','20261214','1214-extra','1214-1215'])
    assert.equal(automatic('deepseek-v4.1-flash-'+suffix),null)
  for(const id of ['deepseek-v4.2-flash-1214','proxy/deepseek-v4.1-flash-1214','deepseek-v4.1-pro-1214','gpt-5.4-1214'])
    assert.equal(automatic(id),null)
  const version='deepseek-v4.1-flash-1214'
  try{
    prices.set({...items,[version]:{base:[2,3,4,null]}})
    assert.equal(automatic(version,{},off).input,2)
  }finally{prices.set(items)}
})
test('旧版 DeepSeek 缺价记录按原时间估算，不改写原始数据或覆盖手动价、未知档位和已知金额',t=>{
  const {DatabaseSync}=require('node:sqlite'),{meterNote}=require('./totals.js')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-dated-price-'))
  const library={chats:[],trash:[],projectsByMode:{},insights:{currency:'USD'}}
  const model='deepseek-v4.1-flash-1214',item={id:model}
  const db=openUsage(dir,library,dir,{list:()=>[{id:'qa',models:[item]}]})
  const raw=new DatabaseSync(path.join(dir,'usage.sqlite'))
  t.after(()=>{raw.close();db.close();fs.rmSync(dir,{recursive:true,force:true})})
  const usage={input:1000,output:100,cacheRead:300,cacheWrite:0}
  const seed=(n,hour,extra={})=>raw.prepare('INSERT INTO requests VALUES (?,?,?,?)').run('legacy'+n,'qa',
    Date.parse('2026-12-21T'+hour+':00Z'),JSON.stringify({provider:'desktop-qa',kind:'assistant',model,
      ...usage,currency:'USD',cost:null,...extra}))
  seed(1,'01');seed(2,'04',{kind:'compaction'});seed(3,'05',{cost:.25});seed(4,'06',{cost:0})
  assert.deepEqual(db.read().map(r=>r.cost),[.0004218,.0002109,.25,0])
  assert.equal(meterNote(db.read()),'')
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM requests WHERE json_extract(metrics,'$.cost') IS NULL").get().n,2)
  library.insights={currency:'CNY',rate:7}
  assert.equal(db.read()[0].cost,.0004218*7)
  library.insights={currency:'USD'}
  const add=extra=>db.record({id:'qa',folder:dir},{provider:'desktop-qa',model,usage,timestamp:Date.parse('2026-12-21T07:00Z'),...extra})
  add({serviceTier:'fast'})
  item.price={currency:'USD',input:1,output:3,cacheRead:.1}
  add({})
  item.price={currency:'USD',input:1}
  add({})
  delete item.price
  seed(5,'08',{cacheWrite:2});seed(6,'09',{input:null})
  assert.deepEqual(db.read().map(r=>r.cost),[.0004218,.0002109,.25,0,null,.00133,null,null,null])
  add({model:'unknown-id'})
  const unknown=db.read().find(r=>r.model==='unknown-id')
  assert.equal(meterNote([unknown]),'当前模型未配置价格')
  assert.equal(meterNote([unknown,db.read()[0]]),'1 条记录的费用未知')
})
test('Flash ledger uses the original message time, persists cost and honors manual prices',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-price-test-'))
  const library={chats:[],trash:[],projectsByMode:{}}
  const model='deepseek-ai/DeepSeek-V4.1-Flash',item={id:model}
  const open=()=>openUsage(dir,library,dir,{list:()=>[{id:'qa',models:[item]}]})
  let db=open()
  t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true})})
  const add=(time)=>db.record({id:'qa',folder:dir},{timestamp:Date.parse('2026-12-21T'+time+'Z'),
    model,provider:'desktop-qa',usage:{input:1000,output:100,cacheRead:300,cacheWrite:0}})
  add('01:10:00')
  add('04:10:00')
  item.price={input:1,output:3,cacheRead:0.1,currency:'USD'}
  add('06:10:00')
  db.close();db=open()
  assert.deepEqual(db.read().map(r=>r.cost),[0.0004218,0.0002109,0.00133])
})
test('usage: database contains no bodies, deduplicates forks, persists clear watermark and supports exchange rates',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-usage-'))
  const library={chats:[],trash:[],projectsByMode:{},insights:{}}
  const open=()=>openUsage(dir,library,dir,{list:()=>[]})
  let db=open()
  t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true})})
  const msg={timestamp:Date.now()-50000,content:'TOP_SECRET_BODY',provider:'openai',model:'gpt-5.4',usage:{input:100,output:100,cacheRead:0,cacheWrite:0}}
  const chat={id:'a',folder:dir}
  db.record(chat,msg,{first:100,duration:1100})
  db.record({...chat,id:'fork',parentChat:chat.id},msg)
  db.record(chat,{...msg,timestamp:msg.timestamp+1,usage:undefined,stopReason:'error'})
  assert.equal(db.read().length,2)
  assert.equal(db.read()[0].speed,100)
  assert.equal(db.read()[1].cost,null)
  assert.equal(db.read()[1].input,null)
  assert.doesNotMatch(csv(db.read()),/TOP_SECRET_BODY/)
  assert.match(csv([{...db.read()[0],provider:'=cmd'}]),/"'=cmd"/)
  library.insights={currency:'CNY'}
  assert.equal(db.read()[0].cost,null)
  library.insights.rate=7
  assert.equal(db.read()[0].cost,0.00175*7)
  db.clear();db.close();db=open()
  db.record(chat,msg)
  assert.equal(db.read().length,0)
  db.record(chat,{...msg,timestamp:Date.now()+1})
  assert.equal(db.read().length,1)
})

test('缓存命中率按输入 Token 加权，包含写入，排除输出和缺项请求',()=>{
  const {cacheHitRate}=require('./totals.js')
  const hit={input:0,cacheRead:90,cacheWrite:0,output:1200}
  const miss={input:6,cacheRead:0,cacheWrite:4,output:null}
  assert.deepEqual(cacheHitRate([hit,miss]),{percent:90,partial:false})
  assert.deepEqual(cacheHitRate([hit]),{percent:100,partial:false})
  assert.deepEqual(cacheHitRate([miss]),{percent:0,partial:false})
  assert.deepEqual(cacheHitRate([{...hit,cacheRead:0}]),{percent:null,partial:false})
  assert.deepEqual(cacheHitRate([]),{percent:null,partial:false})
  assert.deepEqual(cacheHitRate([{input:10}]),{percent:null,partial:true})
  assert.deepEqual(cacheHitRate([hit,miss,{...hit,cacheWrite:null}]),{percent:90,partial:true})
})
test('上下文气泡按记录合并缺失说明，保留已知下限和其他页面的完整格式',()=>{
  const {counts,format,lowerBound,meterNote,tokens}=require('./totals.js')
  const complete={input:93024,output:27931,cacheRead:1618560,cacheWrite:0,cost:.0764759}
  const aborted={kind:'assistant',outcome:'中止',cost:null,...counts({stopReason:'aborted',
    usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0}})}
  const rows=[complete,aborted]
  assert.equal(lowerBound(tokens(rows)),'≥ 1739515')
  assert.equal(format(tokens(rows)),'≥ 1739515（缺 1 条）')
  assert.equal(lowerBound(tokens([aborted])),'未知')
  assert.equal(meterNote(rows),'1 次请求已中止，部分用量未知')
  assert.equal(meterNote([complete,{...complete,cost:0,outcome:'中止'}]),'')
  assert.equal(meterNote([{...complete,cost:null}]),'1 条记录的费用未知')
  assert.equal(meterNote([{...complete,cacheRead:null}]),'1 条记录的用量不完整')
  assert.equal(meterNote([...rows,{...complete,cost:null}]),'2 条记录的用量或费用不完整')
  assert.equal(meterNote([{...aborted,outcome:'失败'}]),'1 条记录的用量或费用不完整')
  assert.equal(meterNote(rows,false),'1 条记录的费用未知')
  assert.equal(meterNote([]),'')
})
test('metering distinguishes a reported zero, missing fields and Pi initial zero counters',()=>{
  const {counts,format,tokens}=require('./totals.js')
  const zero={input:0,output:0,cacheRead:0,cacheWrite:0}
  const render=(usage,stopReason='stop')=>format(tokens([counts({usage,stopReason})]))
  assert.equal(render(zero),'0')
  assert.equal(render({...zero,totalTokens:0}),'未知')
  assert.equal(render(zero,'error'),'未知')
  assert.equal(render(null),'未知')
  assert.equal(render({input:30,output:12}),'≥ 42（缺 1 条）')
  assert.equal(render({input:0,output:null}),'≥ 0（缺 1 条）')
  assert.equal(render({input:30,output:12,cacheRead:0,cacheWrite:0}),'42')
})

test('六种提供商计费及模型覆盖保留历史，包月与仅用量不记为零',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-billing-'))
  const model={id:'deepseek-ai/DeepSeek-V4.1-Flash'},service={id:'test',models:[model]}
  const db=openUsage(dir,{chats:[],trash:[],projectsByMode:{}},dir,{list:()=>[service]})
  t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true})})
  let timestamp=Date.parse('2026-12-21T01:10:00Z')
  function record(billing){
    service.billing=billing
    db.record({id:'qa',folder:dir,mode:1},{timestamp:timestamp++,model:model.id,provider:'desktop-test',
      usage:{input:1000,output:100,cacheRead:300,cacheWrite:0}})
  }
  record()
  record({mode:'multiply',multiplier:2})
  record({mode:'custom',price:{currency:'USD',input:1,output:3,cacheRead:0.1}})
  record({mode:'monthly',amount:90,currency:'CNY'})
  record({mode:'usage'})
  record({mode:'free'})
  model.price={input:2,output:4,cacheRead:0}
  record({mode:'free'})
  delete model.price
  model.id='unknown-model-qa'
  record({mode:'multiply',multiplier:5})
  service.ratesFrom=timestamp+10000
  record({mode:'free'})
  const rows=db.read()
  assert.equal(rows.at(-1).costReason,'historical')
  assert.equal(rows.at(-1).cost,null)
  const totals=require('./totals.js')
  assert.deepEqual(totals.aggregate(rows.slice(2,5),'cost'),{value:0.00133,missing:0})
  assert.equal(totals.format(totals.aggregate([rows[3]],'cost')),'包月订阅')
  assert.match(csv(rows),/90 CNY/)
  assert.match(csv(rows),/仅统计用量/)
  assert.deepEqual(rows.slice(0,-1).map(r=>r.cost),[0.0004218,0.0008436,0.00133,null,null,0,0.0024,null])
  assert.equal(rows[3].subscription.amount,90)
  assert.deepEqual([rows[3].costReason,rows[4].costReason,rows[7].costReason],['monthly','usage','unpriced'])
})
