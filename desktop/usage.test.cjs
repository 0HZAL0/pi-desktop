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
