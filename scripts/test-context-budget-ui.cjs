// Isolated Electron, bundled RPC and loopback model. No external credentials.
const {app}=require('electron')
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {setTimeout:delay}=require('node:timers/promises')
const smoke=require('../desktop/smoke.cjs'),setup=smoke.setup
if(!process.argv.includes('--smoke'))throw Error('Requires isolated smoke mode')
let dir,oversizedResponse=false
const wire=[],observed=[]
require('node:diagnostics_channel').subscribe('pi.context.budget',data=>observed.push(data))
smoke.setup=async folder=>{
  assert.match(path.basename(folder),/^pi-test-/)
  dir=folder
  await setup(dir)
  const file=path.join(dir,'models.json'),config=JSON.parse(fs.readFileSync(file))
  for(const m of config.providers.fixture.models)Object.assign(m,{contextWindow:65536,maxTokens:16384})
  fs.writeFileSync(file,JSON.stringify(config))
  fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify({retry:{enabled:false},compaction:{keepRecentTokens:32}}))
}
smoke.onRequest=(body,res)=>{
  wire.push(body)
  const msg=JSON.stringify(body.messages.at(-1))
  if((body.model==='fixture'&&(msg.includes('FAIL_PRIMARY')||body.messages.at(-1).tool_call_id==='list_once'||JSON.stringify(body.messages).includes('FAIL_RESUME')))||msg.includes('FAIL_BOTH'))
    return res.writeHead(400,{'Content-Type':'application/json'}).end(JSON.stringify({error:{message:'fixture failure'}}))
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  const chunk=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({
    id:'sample',object:'chat.completion.chunk',model:body.model,choices:[{index:0,delta,finish_reason}],
    ...(finish_reason?{usage:{prompt_tokens:4000,completion_tokens:20,total_tokens:4020}}:{})
  })+'\n\n')
  if(msg.includes('LIST_ONCE')||msg.includes('FILE_TASK')&&!msg.includes('FOCUS_TEST')){
    const large=msg.includes('FILE_TASK')
    chunk({role:'assistant',tool_calls:[{index:0,id:large?'large_list':'list_once',type:'function',function:{name:'desktop_resource',
      arguments:JSON.stringify({operation:'list',...(large?{argument:'z'.repeat(8500)}:{})})}}]})
    chunk({},'tool_calls')
    res.end('data: [DONE]\n\n')
    return true
  }
  chunk({role:'assistant',content:oversizedResponse?'x'.repeat(25000):msg.includes('FOCUS_TEST')?'BUDGET_SUMMARY':'BUDGET_REPLY'})
  if(msg.includes('PARTIAL_ABORT'))return setTimeout(()=>res.destroy(),150)
  chunk({},'stop')
  res.end('data: [DONE]\n\n')
  return true
}
smoke.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  const ready=async()=>{
    for(let i=0;i<300;i++){
      if(await js('typeof ready!=="undefined"&&ready&&!busy&&!opening&&!submitting'))return
      await delay(60)
    }
    throw Error('未完成本轮')
  }
  const open=async()=>{
    await js('openChat(null,0,info.root)')
    await ready()
    await js("chooseModel(models.find(m=>m.id==='fixture'))")
    await ready()
  }
  const send=async text=>{
    await js('input.value='+JSON.stringify(text)+';void submit()')
    await ready()
  }
  const save=value=>js("call('setWindow',{scope:'model',model,value:{kind:'tokens',value:"+value+"}})")
  const entries=async()=>{
    const root=path.join(dir,'sessions',await js('chat.id'))
    const file=fs.readdirSync(root).find(n=>n.endsWith('.jsonl'))
    return fs.readFileSync(path.join(root,file),'utf8').trim().split('\n').map(line=>JSON.parse(line))
  }
  try{
    await ready()
    await js("call('setInsights',{...info.insights,policy:'custom',enabled:false})")
    await js("preferencesUI.save(chat.mode,{fallback:true,fallbacks:[models.find(m=>m.id==='coding')]})")
    await js("call('setWindow',{scope:'model',model:models.find(m=>m.id==='coding'),value:{kind:'tokens',value:8192}})")
    await send('SEED')
    // With the current desktop tool schemas this fits once in 8K, but not twice.
    await send('FAIL_PRIMARY'+'x'.repeat(3200))
    assert.deepEqual(wire.map(w=>w.model),['fixture','fixture','coding'])
    const last=wire.at(-1),text=JSON.stringify(last.messages)
    assert.equal(text.match(/FAIL_PRIMARY/g)?.length,1)
    assert.ok(text.includes('SEED')&&!text.includes('备用重试'))
    assert.ok((last.max_tokens??last.max_completion_tokens)<8192)
    console.log('PASS T07 nonzero usage, target 8K, single copy and no retry marker')
    await open()
    await send('FAIL_BOTH')
    assert.deepEqual(wire.slice(3).map(w=>w.model),['fixture','coding'])
    await open()
    await send('PARTIAL_ABORT')
    assert.deepEqual(wire.slice(5).map(w=>w.model),['fixture'])
    console.log('PASS T07 both failed once, no retry after partial output')
    for(const enabled of [false,true]){
      process.env.PI_CONTEXT_OBSERVE=enabled?'1':'0'
      await open()
      const offset=wire.length
      await js("call('resources',{id:chat.id,op:'read',value:true})")
      await js("call('resources',{id:chat.id,op:'auto',value:true})")
      await send('LIST_ONCE')
      assert.deepEqual(wire.slice(offset).map(w=>w.model),['fixture','fixture'])
      assert.equal(wire.at(-1).messages.at(-1).tool_call_id,'list_once')
      const records=await entries()
      assert.equal(records.filter(e=>e.message?.role==='toolResult').length,1)
      assert.ok(!records.some(e=>e.type==='context_edit'||e.type==='compaction'))
      assert.equal(observed.filter(o=>o.phase==='tools').length,Number(enabled))
    }
    console.log('PASS T07 observation off/on, tool executed once, no fallback after tool')
    await js("call('resources',{id:chat.id,op:'auto',value:false})")
    await open()
    await js("call('setWindow',{scope:'model',model:models.find(m=>m.id==='coding'),value:{kind:'tokens',value:4096}})")
    const rejected=wire.length
    await send('FAIL_PRIMARY'+'x'.repeat(8500))
    assert.deepEqual(wire.slice(rejected).map(w=>w.model),['fixture'])
    assert.equal(await js('model.id'),'fixture')
    assert.ok(!(await entries()).some(e=>JSON.stringify(e).includes('备用重试')))
    assert.ok(observed.some(o=>o.phase==='fallback'&&o.status==='fixed'))
    console.log('PASS T07 target too small, selection and history unchanged by retry')
    await open()
    const resumeStart=wire.length
    await send('FAIL_RESUME'+'x'.repeat(9000))
    const beforeResume=observed.length
    await js("document.querySelector('.continue-task').click()")
    await ready()
    assert.deepEqual(wire.slice(resumeStart).map(w=>w.model),['fixture','fixture'])
    assert.equal(await js('model.id'),'fixture')
    assert.ok(!(await entries()).some(e=>JSON.stringify(e).includes('备用重试')))
    assert.ok(!observed.slice(beforeResume).some(o=>o.phase==='fallback'))
    assert.ok(JSON.stringify(wire.at(-1).messages).includes('FAIL_RESUME'))
    console.log('PASS T07 resume keeps original user input without re-running ordinary fallback')
    await js("call('setInsights',{...info.insights,policy:'custom',threshold:90,enabled:true})")
    const replay=async enabled=>{
      process.env.PI_CONTEXT_OBSERVE=enabled?'1':'0'
      await open()
      const start=wire.length
      await save(8192)
      await send('SEED_REPLAY')
      await save(4096)
      const before=await entries()
      for(const size of [80,8500]){
        await js("attachmentUI.add([new File(['x'.repeat("+size+")],'sample.txt')]).then(()=>null)")
        assert.ok(await js("attachmentUI.estimate('QUESTION').attachments<128"))
        await send('QUESTION')
        assert.deepEqual(await js('[input.value,files.length]'),['QUESTION',1])
        assert.deepEqual(await entries(),before)
        const replay=await js("({...uxRules.compose('EDIT',files),images:[],attachmentBytes:attachmentSize(files)})")
        await js('submit('+JSON.stringify(replay)+')')
        await ready()
        assert.deepEqual(await entries(),before)
        await js("files=[];attachments();note()")
      }
      // The file body no longer counts toward fixed input. Exercise that
      // refusal separately with actual prompt text beyond the 4K window.
      await send('QUESTION'+'x'.repeat(8500))
      assert.equal(await js('input.value.length'),8508)
      assert.deepEqual(await entries(),before)
      assert.equal(wire.length,start+1)
      await save(8192)
      await send('NEXT_REPLAY')
      const records=await entries()
      assert.ok(!records.some(e=>['context_edit','compaction'].includes(e.type)))
      return {wire:wire.slice(start).map(w=>[w.model,w.messages,w.max_tokens??w.max_completion_tokens]),
        history:records.filter(e=>e.message).map(e=>[e.message.role,e.message.content])}
    }
    observed.length=0
    const off=await replay(false)
    assert.equal(observed.length,0)
    const on=await replay(true)
    assert.deepEqual(on,off)
    assert.equal(on.wire.length,2)
    assert.deepEqual(on.history.map(([role])=>role).filter(role=>role!=='system'),['user','assistant','user','assistant'])
    for(const status of ['fixed','history','send'])assert.ok(observed.some(o=>o.status===status),status)
    assert.ok(observed.some(o=>o.phase==='provider'&&o.action==='inspect'))
    assert.ok(observed.some(o=>o.status==='history'&&o.action==='summarize'))
    assert.doesNotMatch(JSON.stringify(observed),/REPLAY|QUESTION|sample.txt|fixture|BUDGET_REPLY/)
    console.log('PASS T04 identical replay, drafts retained, no edits',observed.map(o=>[o.phase,o.status,o.input]))
    const compress=()=>js("call('compress',{id:chat.id,focus:'FOCUS_TEST'}).then(()=>null)")
    const noCut=wire.length
    await assert.rejects(compress(),/安全的压缩切点/)
    assert.equal(wire.length,noCut)
    console.log('PASS T03 no safe cut, no summary request')
    await send('KEEP'.repeat(75))
    await js("call('generation',{...model,values:{output:64,stop:'STOP_WORK'}})")
    oversizedResponse=true
    await assert.rejects(compress(),/窗口/)
    oversizedResponse=false
    assert.ok(!(await entries()).some(e=>e.type==='compaction'))
    console.log('PASS T13 oversized response rejected without checkpoint')
    const start=wire.length
    await compress()
    assert.ok(wire.length>start)
    for(const body of wire.slice(start)){
      const limit=body.max_completion_tokens??body.max_tokens
      assert.ok(limit>64&&limit<=2048)
      assert.equal(body.stop,undefined)
      assert.ok(JSON.stringify(body).includes('FOCUS_TEST'))
    }
    const branch=await entries()
    const kept=branch.findLast(e=>e.type==='compaction')
    const projected=require('../node_modules/@earendil-works/pi-coding-agent/dist/core/session-manager.js').buildSessionProjection(branch.slice(1))
    const recent=projected.messages.find(m=>m.role==='user'||m.role==='assistant')
    const retainedText=typeof recent.content==='string'?recent.content:recent.content.find(p=>p.type==='text').text
    for(const kind of ['btw','plan','review']){
      await js("call('sideRequest',{id:chat.id,kind:'"+kind+"',message:'SNAPSHOT',images:[]})")
      const content=wire.at(-1).messages.at(-1).content
      const prompt=typeof content==='string'?content:content.map(p=>p.text).join('\n')
      assert.ok(prompt.includes(kept.summary),kind+' missing summary: '+prompt.slice(0,150))
      assert.ok(prompt.includes(retainedText),kind+' missing retained text: '+prompt.slice(-150))
    }
    assert.deepEqual(await entries(),branch)
    const countBefore=await js("call('statistics').then(x=>x.rows.filter(r=>r.kind!=='toolResult').length)")
    await js('insights.dashboard()')
    assert.equal(await js("document.querySelector('.usage-grid .meter-line:last-child strong').textContent"),String(countBefore))
    await js("document.querySelector('.usage-dialog').close()")
    console.log('PASS independent requests retain post-compaction tail and summary without history writes')
    await send('AFTER_COMPACT')
    assert.ok(JSON.stringify(wire.at(-1).messages).includes('AFTER_COMPACT'))
    assert.equal(wire.at(-1).max_completion_tokens??wire.at(-1).max_tokens,64)
    console.log('PASS independent summary and work output, post-compact projection')
    await open()
    await save(16384)
    await send('x'.repeat(11000))
    await send('KEEP'.repeat(75))
    await save(4096)
    const count=wire.length
    await assert.rejects(compress(),/窗口/)
    assert.equal(wire.length,count)
    assert.ok(!(await entries()).some(e=>e.type==='compaction'))
    console.log('PASS T13 rejected oversized summary before HTTP, no checkpoint')
    await open()
    await save(32768)
    await js("call('generation',{...model,values:{}})")
    await js("call('setInsights',{...info.insights,enabled:false})")
    const img={type:'image',mimeType:'image/png',data:await js("document.createElement('canvas').toDataURL().split(',')[1]")}
    await js("void submit({message:'FAIL_PRIMARY picture',images:["+JSON.stringify(img)+"]})")
    await ready()
    const original=await entries(),anchor=original.findLast(e=>e.message?.role==='assistant')
    assert.equal(anchor.message.stopReason,'error')
    // Isolate image capability from the 4K capacity rejection exercised above.
    await js("call('setWindow',{scope:'model',model:models.find(m=>m.id==='coding'),value:{kind:'tokens',value:32768}})")
    const pending=wire.length
    await js("chooseModel(models.find(m=>m.id==='coding'))")
    await ready()
    assert.equal(await js("model.id"),'fixture')
    assert.match(await js("by('notice').textContent"),/支持图片/)
    assert.equal(wire.length,pending)
    // Simulate a stored text-only choice separately to exercise the host resume guard.
    await js("call('model',models.find(m=>m.id==='coding')).then(m=>{model=m})")
    assert.equal(await js("model.input.includes('image')"),false)
    const picture=original.find(e=>e.message?.role==='user').message.content.find(p=>p.type==='image')
    assert.ok(picture,'Pi must persist the image before the interruption')
    await assert.rejects(js("call('prompt',{owner:chat.id,resumeId:"+JSON.stringify(anchor.id)+"})"),/支持图片/)
    assert.equal(wire.length,pending)
    assert.ok(!(await entries()).some(e=>e.customType==='pi-desktop.continue'))
    await js("chooseModel(models.find(m=>m.id==='fixture'))")
    await ready()
    await js("document.querySelector('.continue-task').click()")
    await ready()
    assert.equal(wire.length,pending+1)
    assert.equal(JSON.stringify(wire.at(-1).messages).split(picture.data).length,2)
    console.log('PASS resume rejects text-only model before dispatch and preserves image on compatible retry')
    await open()
    await save(32768)
    await send(Array.from({length:300},(_,i)=>JSON.stringify({n:i,s:'"\\\n'})).join('\n')+'\nRECENT_JSON')
    await save(4096)
    const beforeSide=wire.length
    for(const kind of ['btw','plan','review']){
      await js("call('sideRequest',{id:chat.id,kind:'"+kind+"',message:'SIDE_LIMIT',images:[]})")
      const payload=wire.at(-1)
      assert.ok(require('../desktop/context-budget.cjs').estimatePayload(payload)<=3072)
      assert.match(JSON.stringify(payload.messages),/RECENT_JSON.*SIDE_LIMIT/)
    }
    await assert.rejects(js("call('sideRequest',{id:chat.id,kind:'btw',message:'x'.repeat(10000),images:[]})"),/窗口/)
    assert.equal(wire.length,beforeSide+3)
    console.log('PASS three independent requests fit serialized 4K budget, oversized fixed content sends nothing')
    process.env.PI_CONTEXT_CONTINUE='1'
    await open()
    await save(32768)
    await js("call('resources',{id:chat.id,op:'read',value:true})")
    await js("call('resources',{id:chat.id,op:'auto',value:true})")
    await js("attachmentUI.add([new File(['ARCHIVED_FILE'+'x'.repeat(12000)],'previous.txt')]).then(()=>null)")
    await send('FILE_TASK')
    assert.equal((await entries()).findLast(e=>e.message?.role==='assistant').message.stopReason,'stop')
    await compress()
    assert.ok((await entries()).some(e=>e.type==='compaction'&&e.details?.desktop?.version===1))
    await save(8192)
    const beforeDraft=wire.length
    await js("attachmentUI.add([new File(['NEW_FILE'],'new.txt')]).then(()=>null)")
    await send('NEW_TASK')
    assert.equal(wire.length,beforeDraft+1)
    assert.match(JSON.stringify(wire.at(-1).messages),/new\.txt/)
    assert.match(JSON.stringify(wire.at(-1).messages),/NEW_TASK/)
    assert.doesNotMatch(JSON.stringify(wire.at(-1).messages),/ARCHIVED_FILE|NEW_FILE/)
    console.log('PASS completed task drops archived attachment for 8K draft, no extra summary')
    app.exit(0)
  }catch(e){
    console.error(e.stack,wire.map(w=>w.model),await js("[by('notice').textContent,ready,busy,model?.id]"))
    app.exit(1)
  }
}
require('../desktop/main.cjs')
