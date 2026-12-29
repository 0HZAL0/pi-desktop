// Two real windows and separate bundled RPC sessions. No network outside the loopback fixture.
const {app,BrowserWindow}=require('electron')
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {setTimeout:delay}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('Requires isolated smoke mode')
const smoke=require('../desktop/smoke.cjs'),setup=smoke.setup
const count=Number(process.env.PI_PARALLEL_ROUNDS||24)
assert.ok(Number.isInteger(count)&&count>=8&&count<=200)
let tmp,held,serial=0
const work=[],summaries=[]
smoke.setup=async dir=>{
  assert.match(path.basename(dir),/^pi-test-/)
  tmp=dir
  await setup(dir)
  const file=path.join(dir,'models.json'),models=JSON.parse(fs.readFileSync(file))
  for(const m of models.providers.fixture.models)Object.assign(m,{contextWindow:65536,maxTokens:4096})
  fs.writeFileSync(file,JSON.stringify(models))
  fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify({retry:{enabled:false}}))
}
const tag=/CONCURRENT_([AB])_(\d+)/g
smoke.onRequest=(body,res)=>{
 const payload=JSON.stringify(body.messages)
 const labels=[...payload.matchAll(tag)]
 const summary=payload.includes('<conversation>')&&!body.tools?.length
 const last=labels.at(-1)
 const id=++serial
 const row={id,tag:last?.[0],mix:new Set(labels.map(x=>x[1])).size>1}
 if(summary)summaries.push(row)
 else work.push(row)
 const reply=()=>{
   res.writeHead(200,{'Content-Type':'text/event-stream'})
   const send=(delta,finish_reason)=>res.write('data: '+JSON.stringify({id:'trace'+id,object:'chat.completion.chunk',model:body.model,
    choices:[{index:0,delta,finish_reason}],...(finish_reason?{usage:{prompt_tokens:190,completion_tokens:1100,total_tokens:1290}}:{})})+'\n\n')
   send({role:'assistant',content:summary?'checkpoint '+id:'result '+id+' '+'abcdefghijk '.repeat(510)},null)
   send({},'stop')
   res.end('data: [DONE]\n\n')
 }
 if(!summary&&row.tag==='CONCURRENT_A_1'&&!held)held=reply
 else setTimeout(reply,summary?150:70)
 return true
}
smoke.check=async win=>{
 const js=w=>s=>w.webContents.executeJavaScript(s)
 const a=js(win)
 async function wait(test,why){
  for(let i=0;i<800;i++){
   if(await test())return
   await delay(50)
  }
  throw Error('timeout '+why)
 }
 const ready=f=>wait(()=>f('typeof ready!=="undefined"&&ready&&!busy&&!submitting&&!opening&&!insights.working&&model?.provider==="fixture"'),'ready')
 const start=(f,s)=>f('input.value='+JSON.stringify(s)+';void submit()')
 const records=id=>{
  const folder=path.join(tmp,'sessions',id)
  const files=fs.readdirSync(folder).filter(n=>n.endsWith('.jsonl'))
  assert.equal(files.length,1)
  return fs.readFileSync(path.join(folder,files[0]),'utf8').trim().split('\n').map(s=>JSON.parse(s))
 }
 try{
  await ready(a)
  await a("call('setWindow',{scope:'global',value:{kind:'tokens',value:32768}})")
  await a("call('setInsights',{...info.insights,enabled:true,continuity:true,policy:'custom',threshold:38})")
  await start(a,'CONCURRENT_A_0')
  await ready(a)
  const first=await a('chat.id')
  await a("call('newWindow',chat.id)")
  const peer=BrowserWindow.getAllWindows().find(w=>w!==win)
  const b=js(peer)
  await ready(b)
  assert.equal(await b('chat.id'),first)
  await start(a,'CONCURRENT_A_1')
  await wait(()=>held,'lock')
  await assert.rejects(b("call('prompt',{owner:chat.id,message:'MUST_NOT_LEAK'})"),/会话已有任务|此会话正在生成/)
  held()
  await ready(a)
  console.log('PASS contested session rejects second writer')
  // Window B reloads the shared history independently after A finishes.
  await ready(b)
  await b('openChat()')
  await ready(b)
  assert.notEqual(await b('chat.id'),first,'窗口 B 尚未切换到新会话')
  await start(b,'CONCURRENT_B_0')
  await ready(b)
  const second=await b('chat.id')
  assert.notEqual(second,first)
  await start(b,'CONCURRENT_B_1')
  await ready(b)
  for(let i=2;i<=count;i++){
    await Promise.all([start(a,'CONCURRENT_A_'+i),start(b,'CONCURRENT_B_'+i)])
    await Promise.all([ready(a),ready(b)])
    if(i%20===0)console.log('PROGRESS',i,'per window',work.length,'turns',summaries.length,'summaries')
  }
  for(const [id,k] of [[first,'A'],[second,'B']]){
   const entries=records(id),checkpoints=entries.filter(e=>e.type==='compaction')
   const messages=entries.filter(e=>e.message?.role==='user')
   assert.equal(messages.length,count+1)
   assert.deepEqual(messages.map(e=>JSON.stringify(e).match(tag)?.[0]),Array.from({length:count+1},(_,i)=>'CONCURRENT_'+k+'_'+i))
   assert.ok(checkpoints.length>=2)
   assert.equal(new Set(checkpoints.map(e=>e.details?.desktop?.operationId)).size,checkpoints.length)
   assert.ok(checkpoints.every(e=>e.details.desktop.after<e.details.desktop.before))
   assert.doesNotMatch(JSON.stringify(entries),/MUST_NOT_LEAK/)
   console.log('PASS session',k,'user turns',messages.length,'checkpoints',checkpoints.length)
  }
  assert.ok(![...work,...summaries].some(row=>row.mix))
  assert.equal(work.filter(x=>x.tag).length,2*(count+1))
  assert.equal(summaries.length,[...records(first),...records(second)].filter(e=>e.type==='compaction').length)
  console.log('PASS no duplicate turns or cross-window leakage',work.length,summaries.length)
  app.exit(0)
 }catch(e){console.error(e.stack,work.slice(-3),summaries.slice(-3));app.exit(1)}
}
require('../desktop/main.cjs')
