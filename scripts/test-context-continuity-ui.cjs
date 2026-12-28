// Real bundled CLI, isolated project, deterministic loopback responses.
const {app}=require('electron'),fs=require('node:fs'),path=require('node:path')
const assert=require('node:assert/strict'),{setTimeout:delay}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('Requires isolated smoke mode')
const smoke=require('../desktop/smoke.cjs'),setup=smoke.setup
const usage=require('../desktop/usage.cjs'),openUsage=usage.openUsage
let fault,library,dir,project,step=0,scenario='long',summaries=0,serial=0
const wire=[],observations=[]
const patches=require('./context-coding/replay.cjs')
let stage=0,patchesLeft=[]
process.env.PI_CONTEXT_CONTINUE='1'
process.env.PI_CONTEXT_OBSERVE='1'
require('node:diagnostics_channel').subscribe('pi.context.budget',o=>observations.push(o))
usage.openUsage=(folder,state,...rest)=>{library=state;return openUsage(folder,state,...rest)}
smoke.setup=async root=>{
  dir=root
  assert.match(path.basename(root),/^pi-test-/)
  await setup(root)
  project=path.join(root,'fixture-project')
  fs.mkdirSync(project)
  library.projectsByMode[2].folders.push(project)
  library.projectsByMode[2].projectMeta[project]={title:'续接测试'}
  const file=path.join(dir,'models.json'),config=JSON.parse(fs.readFileSync(file))
  for(const m of config.providers.fixture.models)Object.assign(m,{contextWindow:process.env.PI_TRIAL_FAULT==='1'?32768:131072,maxTokens:16384})
  fs.writeFileSync(file,JSON.stringify(config))
  fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify({retry:{enabled:false},compaction:{keepRecentTokens:32}}))
}
const seed='ONLY_ONCE_934'
const part=i=>'part-'+i+'.txt'
const content=i=>String(i).repeat(10300)+'\n'
const request=seed+' · 依次写入九个分片，按顺序合并为 result.txt，命令只执行一次。'
smoke.onRequest=(body,res)=>{
  const summary=!body.tools?.length&&JSON.stringify(body.messages).includes('<conversation>')
  const id=++serial
  const item={body,kind:summary?'summary':'work',step}
  wire.push(item)
  let call,text='FINISHED'
  if(summary){
    summaries++
    if(fault==='hang')return true
    if(fault==='server')return res.writeHead(400,{'Content-Type':'application/json'}).end(JSON.stringify({error:{message:'context length exceeded'}}))
    text=fault==='empty'?' ':fault==='oversize'?'X'.repeat(30000):'Earlier work checkpoint '+summaries+'. Use recorded progress and continue.'
    if(fault==='tool')call=['bash',{command:'echo unexpected'}]
  }else if(scenario==='replay'){
    const visible=JSON.stringify(body.messages)
    if(!visible.includes('坏行')||!visible.includes('23')||!visible.includes(stage>=4?'refund-final.tsv':'refund-audit.tsv')||
      !visible.includes(stage>=4?'320':'480'))text='CONSTRAINT_MISSING'
    else if(patchesLeft.length){
      const [file,content]=patchesLeft.shift()
      call=['write',{path:file,content}]
    }else text='STAGE_'+stage+' '+('m'.repeat(8500))
  }else if(scenario==='history'||scenario==='native'){
    text='OUTPUT_'+id+' '+String(id%10).repeat(7800)
  }else if(scenario==='long'||scenario==='failure'){
    const visible=JSON.stringify(body.messages)
    const files=Array.from({length:9},(_,i)=>part(i+1))
    const next=files.findIndex(file=>!visible.includes(file))
    if(scenario==='long'&&(!visible.includes(seed)||step<9&&step!==next)){
      text='Missing progress'
    }else if(step<9){
      step++
      call=['write',{path:scenario==='long'?part(step):'failure-'+step+'.txt',content:content(step)}]
    }else if(step===9){
      step++
      call=['bash',{command:'cat part-?.txt > result.txt && echo done >> count.txt'}]
    }
  }
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  const tokens=scenario==='native'&&!summary?120000:256
  const chunk=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({
    id:'fixture-'+id,object:'chat.completion.chunk',model:body.model,choices:[{index:0,delta,finish_reason}],
    ...(finish_reason?{usage:{prompt_tokens:tokens,completion_tokens:20,total_tokens:tokens+20}}:{})
  })+'\n\n')
  if(call)chunk({role:'assistant',tool_calls:[{index:0,id:'op_'+id,type:'function',
    function:{name:call[0],arguments:JSON.stringify(call[1])}}]})
  else chunk({role:'assistant',content:text})
  if(!summary||fault!=='missing')chunk({},call?'tool_calls':summary&&fault==='length'?'length':'stop')
  res.end('data: [DONE]\n\n')
  return true
}
smoke.check=async win=>{
  const decisions=()=>observations.filter(o=>o.phase==='context-decision')
  const js=s=>win.webContents.executeJavaScript(s)
  async function wait(check,label){
    for(let i=0;i<600;i++){if(await check())return;await delay(50)}
    throw Error('timeout '+label)
  }
  const ready=()=>wait(()=>js('typeof ready!=="undefined"&&ready&&!opening&&!submitting&&!busy&&!insights.working'),'ready')
  async function open(id=null){
    await js('openChat('+JSON.stringify(id)+',2,'+JSON.stringify(project)+',false,true,{navigate:true})')
    await ready()
    assert.equal(await js('chat.folder'),project)
  }
  const send=async text=>{await js('input.value='+JSON.stringify(text)+';void submit()');await ready()}
  const policy=(value,threshold=60,enabled=true)=>js("call('setInsights',{...info.insights,policy:"+JSON.stringify(value)+",threshold:"+threshold+",enabled:"+enabled+"})")
  const windowSize=value=>js("call('setWindow',{scope:'global',value:{kind:'tokens',value:"+value+"}})")
  const rows=async()=>{
    const root=path.join(dir,'sessions',await js('chat.id'))
    const file=fs.readdirSync(root).find(f=>f.endsWith('.jsonl'))
    return fs.readFileSync(path.join(root,file),'utf8').trim().split('\n').map(s=>JSON.parse(s))
  }
  try{
    await ready()
    await open()
    await windowSize(32768)
    if(process.env.PI_TRIAL_FAULT==='1'){
      const health=()=>js("call('contextHealth')")
      assert.ok((await health()).enabled)
      await policy('custom',60,false)
      scenario='history'
      for(let n=0;n<3;n++)await send('PREPARE_'+n)
      await policy('custom',30)
      scenario='plain'
      for(const [i,type] of ['empty','server'].entries()){
        fault=type
        const before=wire.length
        await send('CHECK_'+i)
        await wait(async()=> (await health()).attempts===i+1,'attempt counter')
        assert.deepEqual(wire.slice(before).map(w=>w.kind),['work','summary'])
        const result=await health()
        assert.equal(result.failed,i+1,JSON.stringify(result))
        assert.equal(result.paused,i===1)
      }
      const before=wire.length
      fault=null
      await send('SUSPENDED')
      assert.deepEqual(wire.slice(before).map(w=>w.kind),['work'])
      assert.ok(!(await rows()).some(e=>e.type==='compaction'))
      const reset=await js("call('contextHealth',true)")
      assert.ok(reset.enabled&&!reset.paused)
      await send('RESTART')
      assert.equal((await health()).commits,1)
      console.log('PASS automatic suspension after empty and HTTP failures, no repeat, manual reset restores successful checkpoint')
      await open()
      await policy('native')
      scenario='history'
      const base=summaries
      for(let n=0;n<10&&summaries===base;n++)await send('SOURCE_NATIVE_'+n)
      assert.equal(summaries,base+1)
      assert.equal((await health()).commits,2)
      assert.equal((await rows()).filter(e=>e.type==='compaction').length,1)
      await js("call('setSourceTrial',false)")
      assert.equal((await health()).enabled,false)
      assert.notEqual(library.insights.continuity,true)
      console.log('PASS source native full window uses one managed checkpoint and opt-out leaves profile untouched')
      return app.exit(0)
    }
    if(process.env.PI_REPLAY_PHASES==='1'){
      if(app.isPackaged){
        assert.equal(await js('!!info.continuity||!!info.insights.continuity'),false)
        await js("settings();manageFeatures();by('options-compact').previousElementSibling.querySelector('button').click()")
        const option="by('options-compact').querySelector('input[type=checkbox]')"
        await wait(()=>js('!!'+option+'?.offsetWidth'),'continuity option')
        assert.equal(await js(option+'.checked'),false)
        await js(option+'.click()')
        await wait(()=>js('!!info.insights.continuity&&!('+option+').disabled'),'local opt-in')
        await js("by('close').click()")
        assert.equal(wire.length,0)
        console.log('PASS packaged app ignores environment override, local checkbox starts disabled and sends no request')
      }
      const out=path.resolve(process.env.PI_REPLAY_OUTPUT||'dist/context-replay')
      fs.mkdirSync(out,{recursive:true})
      const {tasks}=await import('./context-coding/suite.mjs')
      await js("call('permissions','full')")
      await policy('custom',34)
      scenario='replay'
      for(const [i,task] of tasks.entries()){
        stage=i+1
        patchesLeft=Object.entries(patches[i])
        await send(task)
        assert.equal(patchesLeft.length,0)
        const rowsNow=await rows()
        assert.ok(JSON.stringify(rowsNow.findLast(e=>e.message?.role==='assistant').message.content).includes('STAGE_'+stage))
        const src={}
        for(const file of Object.keys(Object.assign({},...patches.slice(0,stage))))
          src[file]=fs.readFileSync(path.join(project,file),'utf8')
        fs.writeFileSync(path.join(out,'stage-'+stage+'.json'),JSON.stringify(src,null,2))
        console.log('PASS desktop stage',stage,'natural checkpoints',summaries)
      }
      const entries=await rows()
      assert.equal(entries.filter(e=>e.message?.role==='toolResult').length,7)
      assert.equal(entries.filter(e=>e.message?.role==='user').length,6)
      assert.ok(summaries>=2)
      assert.equal(entries.filter(e=>e.type==='compaction').length,summaries)
      return app.exit(0)
    }
    await policy('custom')
    await js("call('permissions','full')")
    assert.equal(wire.length,0)
    await js("window.testDone=[];window.pi.listen(e=>{if(e.type==='done')testDone.push(e)});void 0")
    await js("attachmentUI.add([new File(['ONGOING_FILE_27'],'spec.txt')]).then(()=>null)")
    await js("input.value="+JSON.stringify(request)+";void submit(null,[{name:'会话目标.md',body:'ONGOING_GOAL_27'},{name:'技能 · test.md',body:'ONGOING_SKILL_27'}].map(f=>({...f,payload:'\\n\\n附件 '+f.name+'\\n'+f.body,size:60})))")
    await ready()
    assert.equal(await js('testDone.length'),1)
    assert.ok(await js('!testDone[0].failed&&!testDone[0].aborted&&testDone[0].skipThreshold'))
    const entries=await rows(),points=entries.filter(e=>e.type==='compaction')
    assert.ok(points.length>=2,'expected two automatic summaries, got '+points.length)
    assert.equal(points.length,summaries)
    assert.equal(entries.filter(e=>e.customType==='pi-desktop.context-state.v1').length,summaries)
    assert.equal(entries.filter(e=>e.message?.role==='user').length,1)
    assert.equal(entries.filter(e=>e.message?.role==='toolResult').length,10)
    assert.equal(wire.filter(w=>w.kind==='work').length,11)
    assert.ok(points.every(e=>e.details.desktop.before>e.details.desktop.after&&e.details.desktop.model==='fixture'&&e.usage))
    assert.equal(new Set(points.map(p=>p.details.desktop.operationId)).size,points.length)
    assert.equal(wire.filter(w=>w.kind==='summary'&&JSON.stringify(w.body.messages).includes('<previous-summary>')).length,points.length-1)
    for(const {body,kind} of wire)if(kind==='work'){
      const s=JSON.stringify(body.messages)
      assert.equal(s.split(seed).length,2)
      for(const token of ['spec.txt','ONGOING_GOAL_27','ONGOING_SKILL_27'])assert.equal(s.split(token).length,2,token)
      assert.doesNotMatch(s,/ONGOING_FILE_27/)
      const calls=body.messages.flatMap(m=>m.tool_calls||[]).map(c=>c.id)
      const results=body.messages.filter(m=>m.role==='tool').map(m=>m.tool_call_id)
      assert.deepEqual(calls,results)
    }
    assert.ok(wire.filter(w=>w.kind==='summary').every(w=>!JSON.stringify(w.body.messages).includes('ONGOING_')))
    assert.equal(fs.readFileSync(path.join(project,'result.txt'),'utf8'),Array.from({length:9},(_,i)=>content(i+1)).join(''))
    assert.equal(fs.readFileSync(path.join(project,'count.txt'),'utf8').trim(),'done')
    console.log('PASS T16 single input, writes=9 commands=1',points.map(p=>[p.details.desktop.before,p.details.desktop.after]))
    const owner=await js('chat.id')
    if(process.env.PI_RESTORE_TEST==='1'){
      const health=await js("call('contextHealth')")
      assert.equal(health.commits,points.length,JSON.stringify(health))
      assert.equal(health.attempts,points.length)
      assert.equal(health.failed+health.uncertain,0)
      const original=JSON.stringify(entries),sent=wire.length
      await open()
      await open(owner)
      const restoreButton="[...document.querySelectorAll('.context-restore')].find(b=>b.textContent.includes('从压缩前恢复到新分支'))"
      await wait(()=>js('!!'+restoreButton),'restore control')
      await js(restoreButton+'.click()')
      await wait(()=>js('chat.id!=='+JSON.stringify(owner)+'&&ready&&!opening'),'restored chat')
      const restored=await rows()
      assert.ok(restored.every(r=>!['compaction','context_edit'].includes(r.type)))
      assert.deepEqual(restored.filter(r=>r.type==='message'),entries.slice(0,entries.indexOf(points[0])).filter(r=>r.type==='message'))
      await open(owner)
      assert.equal(JSON.stringify(await rows()),original)
      assert.equal(wire.length,sent)
      console.log('PASS checkpoint restore without inference or file replay, original intact, health checked')
      return app.exit(0)
    }
    process.env.PI_CONTEXT_CONTINUE='0'
    scenario='plain'
    await open()
    await open(owner)
    await send('CONTINUE_AFTER_RESTART')
    assert.ok(JSON.stringify(wire.filter(w=>w.kind==='work').at(-1).body.messages).includes(seed))
    process.env.PI_CONTEXT_CONTINUE='1'
    console.log('PASS T12 restart with flag off restores original instruction')
    const stats=await js("call('statistics')")
    assert.equal(stats.rows.filter(r=>r.kind==='compaction'&&r.providerId==='fixture'&&r.model==='fixture').length,points.length)
    async function history(n){
      await open()
      await windowSize(32768)
      await policy('custom',60,false)
      scenario='history'
      const before=wire.length
      for(let i=0;i<n;i++)await send(['output=old.tsv batch=480 exit=23\n决策[store] 本地存放，因为要离线\n待办[old] 核对','更正 output=new.tsv batch=320\n撤销[old] 暂不核对'][i]??'继续 '+i)
      assert.deepEqual(wire.slice(before).map(w=>w.kind),Array(n).fill('work'))
      scenario='plain'
    }
    async function ask(message,accept){
      await js('input.value='+JSON.stringify(message)+';void submit()')
      const d='document.querySelector("dialog.context-confirm[open]")'
      await wait(()=>js('!!'+d+'||!busy'),'confirmation')
      assert.ok(await js('!!'+d),'missing confirmation')
      assert.match(await js(d+'.textContent'),/预计释放约 \d+ Token.*一次摘要请求/)
      const n=decisions().length
      await js(d+(accept?'.querySelector(".primary").click()':'.close()'))
      await wait(()=>decisions().length>n,'decision')
      assert.equal(decisions().at(-1).accepted,accept)
      await ready()
      assert.equal(await js('!!'+d),false)
    }
    await history(3)
    const start=wire.length
    await policy('ask',30)
    assert.equal(wire.length,start)
    await ask('ASK_REFUSE',false)
    assert.deepEqual(wire.slice(start).map(w=>w.kind),['work'])
    await ask('ASK_ACCEPT',true)
    assert.deepEqual(wire.slice(start).map(w=>w.kind),['work','work','summary'])
    const saved=await rows()
    assert.equal(saved.filter(r=>r.type==='compaction').length,1)
    console.log('PASS T05 auto off, settings, refusal, acceptance, no duplicate at settlement')
    await policy('native')
    await js("chooseModel(models.find(m=>m.id==='coding'))")
    await ready()
    await windowSize(16384)
    await send('AFTER_SWITCH')
    const work=wire.filter(w=>w.kind==='work').at(-1).body
    assert.equal(work.model,'coding')
    for(const field of ['exit=23','new.tsv','batch=320','AFTER_SWITCH'])assert.ok(JSON.stringify(work.messages).includes(field),field)
    assert.match(JSON.stringify(work.messages),/因为要离线/)
    assert.match(JSON.stringify(work.messages),/撤销/)
    assert.ok(saved.find(e=>e.customType==='pi-desktop.context-state.v1').data.notes.some(n=>n.key==='store'))
    console.log('PASS T12 switch to smaller window, partial correction and unchanged exit code')
    await history(4)
    await windowSize(16384)
    await policy('ask',90)
    const before=wire.length
    await ask('PREFLIGHT_NO',false)
    assert.equal(wire.length,before)
    assert.equal(await js('input.value'),'PREFLIGHT_NO')
    await ask('PREFLIGHT_YES',true)
    assert.deepEqual(wire.slice(before).map(w=>w.kind),['summary','work'])
    assert.ok(!JSON.stringify(wire[before].body).includes('PREFLIGHT_YES'))
    assert.equal((await rows()).filter(e=>e.message?.role==='user').length,5)
    console.log('PASS T05 preflight refusal retains draft, acceptance recovers before dispatch')
    await history(3)
    const compress=()=>js("call('compress',{id:chat.id,focus:'FOCUS_ONLY'}).then(()=>null)")
    for(fault of ['empty','oversize','length','missing','tool','server']){
      const start=wire.length
      await assert.rejects(compress(),/摘要/)
      assert.deepEqual(wire.slice(start).map(w=>w.kind),['summary'])
      assert.ok(!(await rows()).some(e=>e.type==='compaction'||e.customType==='pi-desktop.context-state.v1'))
    }
    fault=null
    await compress()
    assert.ok(JSON.stringify(wire.at(-1).body).includes('FOCUS_ONLY'))
    assert.equal((await rows()).filter(e=>e.customType==='pi-desktop.context-state.v1').length,1)
    const billing=await js("call('statistics').then(x=>x.rows.filter(r=>r.chatId===chat.id&&r.kind==='compaction'))")
    assert.equal(billing.length,7)
    assert.equal(billing.filter(r=>r.outcome==='未提交').length,6)
    assert.equal(billing.filter(r=>r.outcome==='成功').length,1)
    await js('insights.dashboard()')
    const results=await js("document.querySelector('.usage-cards .meter-line:nth-child(2) strong').textContent")
    assert.equal(Number(results.split('/').at(-1)),6)
    await js("document.querySelector('.usage-dialog').close()")
    console.log('PASS usage dashboard shows all six uncommitted summaries')
    console.log('PASS T05 T08 manual focus, empty/oversized/truncated/missing finish/tool/server rejection, single request')
    await history(3)
    await policy('custom',30)
    fault='hang'
    const stopped=wire.length
    await js("input.value='STOP_NOW';void submit()")
    await wait(()=>wire.length===stopped+2,'pending summary')
    await js("call('abort')")
    await ready()
    assert.deepEqual(wire.slice(stopped).map(w=>w.kind),['work','summary'])
    assert.ok(!(await rows()).some(e=>e.type==='compaction'))
    fault=null
    console.log('PASS T08 stop during summary, no checkpoint or replay')
    await history(3)
    await policy('native')
    await windowSize(131072)
    const full=wire.length
    scenario='native'
    await send('NATIVE_FULL')
    assert.deepEqual(wire.slice(full).map(w=>w.kind),['work','summary'])
    const native=await rows()
    assert.equal(native.filter(e=>e.customType==='pi-desktop.context-state.v1').length,1)
    console.log('PASS T05 full window native trigger, no extra desktop request')
    // Keep the pending input below the reduced window's trigger. With the
    // current tool definitions a sixth reply already triggers preflight.
    await history(5)
    await policy('native')
    scenario='history'
    const reduced=wire.length
    await send('NATIVE_REDUCED')
    assert.deepEqual(wire.slice(reduced).map(w=>w.kind),['work','summary'])
    console.log('PASS T05 reduced window native policy')
    await open()
    await policy('custom',60)
    await js("call('permissions','full')")
    step=0
    scenario='failure'
    fault='empty'
    const failed=wire.length
    await js('testDone.length=0')
    await send('FAIL_AUTOMATIC')
    const attempts=wire.slice(failed)
    assert.equal(attempts.filter(w=>w.kind==='summary').length,1)
    const log=await rows()
    assert.equal(log.filter(e=>e.message?.role==='user').length,1)
    assert.equal(log.filter(e=>e.message?.role==='toolResult').length,step)
    assert.ok(!log.some(e=>e.type==='compaction')&&step>0&&step<9)
    assert.equal(await js('testDone.length'),1)
    assert.ok(await js('testDone[0].failed&&!testDone[0].aborted&&!!testDone[0].budgetError'))
    assert.match(await js("by('notice').textContent"),/窗口|上下文/)
    console.log('PASS T08 failed auto summary, hard budget stops without replay',step)
    app.exit(0)
  }catch(e){
    console.error(e.stack,wire.map(w=>[w.kind,w.step]),observations.slice(-3),await js("[by('notice').textContent,ready,busy,model?.id]"))
    app.exit(1)
  }
}
require('../desktop/main.cjs')
