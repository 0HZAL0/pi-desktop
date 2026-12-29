// Run with node scripts/test-context-rpc.cjs. Default transport is loopback only.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const http=require('node:http'),{randomUUID}=require('node:crypto')
const {spawn}=require('node:child_process'),{once}=require('node:events')
const readline=require('node:readline'),assert=require('node:assert/strict')
const {setTimeout:sleep}=require('node:timers/promises')
const limits=require('../desktop/context-budget.cjs')
const root=path.resolve(__dirname,'..')
const node=path.join(root,'node_modules','node-win-'+process.arch,'bin','node.exe')
const cli=path.join(root,'node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js')
const ext=path.join(root,'desktop/provider-extension.mjs')
const seed='PROBE_SEED. Remember the project code MAPLE-962. Reply only OK.'
const question='PROBE_TASK. Call desktop_resource exactly once with operation "list" and argument "". Then output only the earlier project code and the resource code. No other tools.'
const finish='MAPLE-962 CITRUS-745'
const has=(o,s)=>JSON.stringify(o).includes(s)
async function until(test,label,ms=15000){
  const end=Date.now()+ms
  while(!test()){
    if(Date.now()>end)throw Error('Timeout: '+label)
    await sleep(25)
  }
}
function answer(res,body,count,summary){
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  const chunk=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({
    id:'probe-'+randomUUID(),model:body.model,object:'chat.completion.chunk',
    choices:[{index:0,delta,finish_reason}],...(finish_reason?{usage:{prompt_tokens:200,completion_tokens:20,total_tokens:220}}:{})
  })+'\n\n')
  if(count)chunk({role:'assistant',tool_calls:Array.from({length:count},(_,i)=>({
    index:i,id:'probe_call_'+i,type:'function',function:{name:'desktop_resource',
      arguments:JSON.stringify({operation:i?'error':'list',argument:''})}}))})
  else chunk({role:'assistant',content:summary?'Project code MAPLE-962':has(body,'PROBE_TASK')?finish:'OK'})
  chunk({},count?'tool_calls':'stop')
  res.end('data: [DONE]\n\n')
}
const liveModels=['gemini-4-helium','deepseek-v4.1-flash-1214']
async function scenario(name,run,{size=18000,parallel=false,delay=0,forward,modelId,fail=false}={}){
  if(forward&&!liveModels.includes(modelId))throw Error('Unsupported live probe model')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-context-check-'))
  const sessions=path.join(dir,'sessions')
  fs.mkdirSync(sessions)
  const key=randomUUID(),requests=[],errors=[]
  let child
  const server=http.createServer(async(req,res)=>{
    try{
      assert.equal(req.url,'/v1/chat/completions')
      assert.equal(req.headers.authorization,'Bearer '+key)
      let raw=''
      for await(const part of req)raw+=part
      const body=JSON.parse(raw)
      const summary=!body.tools?.length
      const kind=summary?'summary':body.messages.at(-1).role==='tool'?'resume':
        has(body.messages.at(-1),'PROBE_TASK')?'tool':'plain'
      requests.push({kind,body})
      if(forward){
        assert.ok(requests.length<=4&&raw.length<20000&&body.model===modelId,'Live probe size or step limit')
        const text=body.messages.map(m=>typeof m.content==='string'?m.content:m.content?.map(c=>c.text).join('')).join('\n')
        assert.ok(/PROBE_SEED|PROBE_TASK/.test(text)&&!/[A-Za-z]:[\\/]|file:\/\/|\.codex|Bearer |sk-[A-Za-z0-9]{15}/i.test(text),'Unexpected local context')
        assert.ok((body.tools||[]).every(t=>t.function.name==='desktop_resource'))
        assert.ok((body.max_completion_tokens??body.max_tokens)<=768)
        const result=await forward(body,kind)
        res.writeHead(result.status,{'Content-Type':result.headers.get('content-type')||'text/event-stream'})
        for await(const data of result.body)res.write(data)
        res.end()
        return
      }
      if(summary&&delay)await sleep(delay)
      if(summary&&fail)return res.writeHead(400,{'Content-Type':'application/json'}).end('{"error":{"message":"synthetic failure"}}')
      if(!res.destroyed)answer(res,body,kind==='tool'?(parallel?2:1):0,summary)
    }catch(e){
      errors.push(e.message)
      if(!res.headersSent)res.writeHead(400)
      res.end()
    }
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const model={id:forward?modelId:'fixture',name:'Probe',contextWindow:131072,maxTokens:8192,input:['text'],reasoning:false}
  const config={baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',api:'openai-completions',apiKey:key,models:[model]}
  fs.writeFileSync(path.join(dir,'models.json'),JSON.stringify({providers:{fixture:config}}))
  const rows=()=>fs.readdirSync(sessions).filter(f=>f.endsWith('.jsonl')).flatMap(f=>
    fs.readFileSync(path.join(sessions,f),'utf8').trim().split('\n').map(s=>JSON.parse(s)))
  async function close(kill=false){
    if(!child||child.exitCode!==null||child.signalCode)return
    const exit=once(child,'exit')
    if(kill)child.kill()
    else child.stdin.end()
    const timer=setTimeout(()=>child.kill(),3000)
    try{await exit}finally{clearTimeout(timer)}
  }
  async function start(mode,limit=8192,keepRecentTokens){
    await close()
    const settings={retry:{enabled:false},compaction:{keepRecentTokens}}
    fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify(settings))
    const args=[cli,'--mode','rpc','--session-dir',sessions,'--no-extensions','--no-mcp','--no-approve','--no-skills',
      '--no-prompt-templates','--no-context-files','--system-prompt','','--append-system-prompt','',
      '--tools','desktop_resource','--provider','fixture','--model',model.id,'-e',ext]
    if(rows().length)args.push('--continue')
    if(mode!=='baseline')args.splice(args.indexOf('-e'),0,'-e',path.join(__dirname,'context-probe-extension.mjs'))
    const env={...process.env,PI_CODING_AGENT_DIR:dir,PI_CONTEXT_PROBE:mode,PI_SKIP_VERSION_CHECK:'1'}
    delete env.PI_PROBE_API_KEY
    const p=child=spawn(node,args,{cwd:dir,env,stdio:['pipe','pipe','pipe','ipc'],windowsHide:true})
    const events=[],ipc=[],pending=new Map()
    let stderr='',serial=0
    p.stderr.on('data',s=>{stderr=(stderr+s).slice(-600)})
    p.stdin.on('error',()=>{})
    const respond=(id,value,err)=>{
      const item=pending.get(id)
      if(!item)return
      pending.delete(id)
      clearTimeout(item.timer)
      if(err)item.reject(Error(err))
      else item.resolve(value)
    }
    p.on('exit',()=>{for(const id of pending.keys())respond(id,null,'CLI exited')})
    p.on('message',m=>{
      if(m==='providers')return p.send([])
      if(m.type==='prompt-response')return respond(m.id,m.value)
      if(m.type==='resource')return p.send({type:'resource-result',id:m.id,error:'PROBE_ERROR'})
      if(m.type==='authorize')return p.send({type:'authorization',id:m.id,prompt:false})
      ipc.push(m)
    })
    readline.createInterface({input:p.stdout}).on('line',line=>{
      let e
      try{e=JSON.parse(line)}catch{return}
      if(e.type==='response')respond(e.id,e.data,e.success?null:e.error)
      else if(e.type==='extension_ui_request')p.stdin.write(JSON.stringify({type:'extension_ui_response',id:e.id,cancelled:true})+'\n')
      else events.push(e)
    })
    const call=(type,payload={},control=false)=>new Promise((resolve,reject)=>{
      const id='p'+(++serial),msg={id,type,...payload}
      const timer=setTimeout(()=>respond(id,null,'No reply to '+type),15000)
      pending.set(id,{resolve,reject,timer})
      if(control)p.send(msg)
      else p.stdin.write(JSON.stringify(msg)+'\n')
    })
    const ctl=(type,prompt)=>call(type,{prompt},true)
    try{
      const state=await call('get_state')
      assert.equal(state.model.id,model.id)
      await ctl('compaction-policy',false)
      const budget=limits.budget({windows:{global:{kind:'tokens',value:limit}}},0,model,forward?{output:768}:{})
      // Mirror the desktop host. Generation snapshots the enabled resource tools.
      const services=['RAW_SAMPLE code=CITRUS-745 '+'z'.repeat(size)]
      if(parallel)services.push('error')
      await ctl('resources',services)
      await ctl('generation',{budget,...(forward?{output:768}:{})})
      await ctl('set','You are a synthetic context test. Obey the user exactly.')
    }catch(e){if(!forward)console.error(stderr);throw e}
    const prompt=async message=>{
      const offset=events.length
      await call('prompt',{message})
      await until(()=>events.slice(offset).some(e=>e.type==='agent_settled'),'agent_settled',forward?160000:20000)
      return events.slice(offset)
    }
    return {events,ipc,call,prompt,messages:async()=>(await call('get_messages')).messages}
  }
  try{
    const result=await run({start,close,requests,rows})
    assert.deepEqual(errors,[])
    console.log('PASS',name,requests.map(r=>r.kind).join(' > '),JSON.stringify(result))
    return result
  }catch(e){
    console.error('FAIL',name,requests.map(r=>r.kind),errors)
    throw e
  }finally{
    await close()
    server.closeAllConnections()
    server.close()
    if(path.dirname(dir)===os.tmpdir()&&path.basename(dir).startsWith('pi-context-check-'))fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})
  }
}
function paired(body,count){
  const calls=body.messages.flatMap(m=>m.tool_calls||[]),results=body.messages.filter(m=>m.role==='tool')
  assert.equal(calls.length,count)
  assert.deepEqual(results.map(m=>m.tool_call_id).sort(),calls.map(c=>c.id).sort())
  assert.equal(JSON.stringify(body).split('PROBE_TASK').length,2)
  assert.ok(has(results,'REF_SAMPLE')&&!has(results,'RAW_SAMPLE'))
}
async function checkpoint(forward,modelId=liveModels[0]){
  return scenario(forward?'gateway':'checkpoint',async({start,requests,rows})=>{
    const p=await start('both')
    await p.prompt(seed)
    const events=await p.prompt(question)
    const report={steps:requests.map(r=>r.kind),ops:p.ipc.map(m=>m.step||m.type),
      tools:events.filter(e=>e.type==='tool_execution_start').length,
      checkpoints:rows().filter(e=>e.type==='compaction').length}
    console.log('TRACE',JSON.stringify(report))
    assert.deepEqual(report.steps,['plain','tool','summary','resume'])
    assert.equal(report.tools,1)
    assert.equal(report.checkpoints,1)
    const saved=rows().find(e=>e.type==='compaction')
    assert.ok(has(saved.summary,'MAPLE-962'))
    assert.ok(has(rows(),'RAW_SAMPLE'))
    const final=requests.at(-1).body
    paired(final,1)
    assert.ok(has(final,'MAPLE-962'))
    const answer=events.filter(e=>e.type==='message_end'&&e.message.role==='assistant').at(-1).message
    const visible=answer.content.filter(part=>part.type==='text').map(part=>part.text).join('')
    assert.ok(visible.includes('MAPLE-962')&&visible.includes('CITRUS-745'))
    const restart=await start('baseline')
    const m=await restart.messages()
    assert.ok(has(m,'REF_SAMPLE')&&!has(m,'RAW_SAMPLE')&&has(m,'MAPLE-962'))
    return {restart:true,summaryUsage:saved.usage?.totalTokens,answerCodes:true,
      toolBytes:Buffer.byteLength(JSON.stringify(final.messages.filter(m=>m.role==='tool')))}
  },{size:forward?500:18000,forward,modelId})
}
async function cold(){
  await scenario('cold-start',async({start,requests,rows})=>{
    const first=await start('baseline',131072)
    await first.prompt(seed)
    await first.prompt(question)
    assert.ok(has(requests.at(-1),'RAW_SAMPLE'))
    const normal=await start('observe')
    const run=async p=>{
      try{await p.call('compact');return 'ok'}catch(e){
        if(/Nothing to compact/i.test(e.message))return 'no-cut'
        if(/cancel/i.test(e.message))return 'cancelled'
        throw e
      }
    }
    const defaultCut=await run(normal)
    const firstHook=normal.ipc.some(m=>m.step==='manual-hook')
    assert.equal(defaultCut,'no-cut')
    assert.equal(firstHook,false)
    const temp=await start('cold')
    await temp.prompt('PROBE_COLD. Reply OK.')
    assert.ok(has(requests.at(-1),'REF_SAMPLE')&&!has(requests.at(-1),'RAW_SAMPLE'))
    assert.ok(!rows().some(e=>e.type==='context_edit'))
    const small=await start('observe',8192,32)
    const smallCut=await run(small)
    const reason=await small.call('summary-error',{},true)
    assert.ok(small.ipc.some(m=>m.step==='manual-hook'))
    assert.equal(smallCut,'ok')
    assert.equal(requests.filter(r=>r.kind==='summary').length,2)
    return {defaultCut,firstHook,temporary:true,smallCut,smallReason:reason}
  })
}
async function failure(action){
  await scenario(action,async({start,requests,rows,close})=>{
    const p=await start('both')
    await p.prompt(seed)
    const base=p.events.length
    await p.call('prompt',{message:question})
    await until(()=>requests.some(r=>r.kind==='summary'),'summary start')
    if(action!=='failure')await sleep(5200)
    if(action==='abort')await p.call('abort')
    if(action==='kill')await close(true)
    if(action==='queue')await p.call('follow_up',{message:'PROBE_QUEUE. Reply only OK.'})
    if(action!=='kill')await until(()=>p.events.slice(base).some(e=>e.type==='agent_settled'),'settle')
    const next=await start('baseline')
    const messages=await next.messages()
    assert.ok(has(rows(),'RAW_SAMPLE'))
    assert.equal(rows().filter(e=>e.message?.role==='toolResult').length,1)
    assert.equal(rows().filter(e=>e.type==='compaction').length,action==='queue'?1:0)
    if(action==='queue'){
      assert.equal(messages.filter(m=>m.role==='user'&&has(m,'PROBE_QUEUE')).length,1)
      assert.equal(requests.filter(r=>has(r.body,'PROBE_QUEUE')).length,1)
    }
    if(action==='abort'||action==='kill')assert.equal(requests.length,3)
    if(action==='abort')assert.ok(p.events.slice(base).some(e=>e.type==='agent_settled'&&e.aborted))
    if(action==='failure')assert.ok(p.ipc.some(e=>e.step==='summary-failure'))
    return {ops:p.ipc.map(m=>m.step||m.type),settled:p.events.slice(base).filter(e=>e.type==='agent_settled').map(e=>e.aborted),restart:true}
  },{size:500,delay:action==='failure'?0:6300,fail:action==='failure'})
}
async function local(){
  for(const mode of ['baseline','edit'])await scenario('32K-'+mode,async({start,requests,rows})=>{
    const p=await start(mode,32768)
    const events=await p.prompt(question)
    assert.equal(requests.length,mode==='baseline'?1:2)
    assert.equal(p.ipc.some(m=>m.type==='budget-error'),mode==='baseline')
    assert.equal(events.filter(e=>e.type==='tool_execution_start').length,1)
    if(mode==='edit')paired(requests[1].body,1)
    const original=rows().find(e=>e.message?.role==='toolResult')
    assert.ok(original.message.content[0].text.length>=64000)
    return {rawChars:original.message.content[0].text.length}
  },{size:64000})
  await scenario('baseline',async({start,requests,rows})=>{
    const p=await start('baseline')
    await p.prompt(question)
    assert.ok(p.ipc.some(m=>m.type==='budget-error'))
    assert.equal(requests.length,1)
    assert.ok(has(rows(),'RAW_SAMPLE'))
    return {budgetBlocked:true}
  })
  for(const parallel of [false,true])await scenario(parallel?'parallel':'edit',async({start,requests,rows})=>{
    const p=await start('edit')
    const events=await p.prompt(question)
    assert.equal(requests.length,2)
    paired(requests[1].body,parallel?2:1)
    assert.equal(events.filter(e=>e.type==='tool_execution_start').length,parallel?2:1)
    assert.equal(events.filter(e=>e.type==='agent_settled').length,1)
    if(parallel)assert.ok(has(requests[1],'PROBE_ERROR')&&p.ipc.some(m=>m.errors===1))
    const original=rows().find(e=>e.message?.role==='toolResult'&&has(e,'RAW_SAMPLE'))
    assert.ok(original&&rows().some(e=>e.type==='context_edit'&&e.targetId===original.id))
    const reopened=await start('baseline')
    const messages=await reopened.messages()
    assert.ok(has(messages,'REF_SAMPLE')&&!has(messages,'RAW_SAMPLE'))
    return {restart:true,events:events.map(e=>e.type).filter(t=>['turn_end','tool_execution_end','agent_settled','agent_end'].includes(t))}
  },{parallel})
  await checkpoint()
  await cold()
  for(const action of ['failure','abort','kill','queue'])await failure(action)
}
async function live(){
  const key=process.env.PI_PROBE_API_KEY
  if(!key)throw Error('Missing PI_PROBE_API_KEY')
  const modelId=process.env.PI_PROBE_MODEL??liveModels[0]
  return checkpoint(async(body,kind)=>{
    const result=await fetch('https://api.91vip.cloud/v1/chat/completions',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(50000),
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)})
    console.log('HTTP',modelId,kind,result.status)
    if(!result.ok)throw Error('Gateway HTTP '+result.status)
    return result
  },modelId)
}
module.exports={checkpoint,local}
if(require.main===module)(process.argv.includes('--live')?live():local()).catch(e=>{
  console.error(e.message)
  process.exitCode=1
})
