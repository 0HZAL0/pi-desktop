const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {openUsage,csv,prefs,history,tool,publicSummary}=require('./usage.cjs')
const {estimate,automatic,clean}=require('./prices.js')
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
