// Real desktop extension and bundled RPC. Only the isolated loopback service is used.
const {app}=require('electron'),fs=require('node:fs'),path=require('node:path')
const assert=require('node:assert/strict'),{setTimeout:delay}=require('node:timers/promises')
const smoke=require('../desktop/smoke.cjs'),setup=smoke.setup
if(!process.argv.includes('--smoke'))throw Error('Requires isolated smoke mode')
const usageStore=require('../desktop/usage.cjs'),openUsage=usageStore.openUsage
let library,project
usageStore.openUsage=(folder,state,...rest)=>{
  library=state
  return openUsage(folder,state,...rest)
}
const wire=[],observations=[]
require('node:diagnostics_channel').subscribe('pi.context.budget',data=>observations.push(data))
process.env.PI_CONTEXT_OBSERVE='1'
const file=n=>'HEAD-'+n+'\n'+'a'.repeat(2700)+'\n验收凭据: PROOF-'+n+'-831\n'+'b'.repeat(8400)+'\nARCHIVE-'+n+'-407\n'+'c'.repeat(24000)+'\nERROR TAIL-'+n+'-217'
let dir,ref,requestId=0
smoke.setup=async folder=>{
  dir=folder
  assert.match(path.basename(dir),/^pi-test-/)
  await setup(dir)
  project=path.join(dir,'fixture-project')
  fs.mkdirSync(project)
  fs.writeFileSync(path.join(project,'task.log'),file(1))
  library.projectsByMode[2].folders.push(project)
  library.projectsByMode[2].projectMeta[project]={title:'上下文测试'}
  for(const n of [1,2])fs.writeFileSync(path.join(dir,n+'.txt'),file(n))
  const models=path.join(dir,'models.json'),config=JSON.parse(fs.readFileSync(models))
  for(const m of config.providers.fixture.models)Object.assign(m,{contextWindow:131072,maxTokens:16384})
  fs.writeFileSync(models,JSON.stringify(config))
  fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify({retry:{enabled:false},compaction:{keepRecentTokens:32}}))
}
smoke.onRequest=(body,res)=>{
  const last=body.messages.at(-1),msg=JSON.stringify(last)
  const kind=!body.tools?.length?'summary':last.role==='tool'?'resume':
    msg.includes('TOOLS_PAIR')?'pair':msg.includes('TOOLS_ONE')?'one':msg.includes('TOOLS_PAGE')?'page':
    msg.includes('TOOLS_BASH')?'bash':'answer'
  wire.push({body,kind})
  if(msg.includes('COLD_FAILURE')){
    return res.writeHead(400,{'Content-Type':'application/json'}).end(JSON.stringify({error:{message:'拒绝临时预览测试'}}))
  }
  const id=++requestId
  const usage=kind==='resume'&&JSON.stringify(body.messages).includes('TOOLS_ONE')?14800:220
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  const chunk=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({
    id:'local-'+id,object:'chat.completion.chunk',model:body.model,choices:[{index:0,delta,finish_reason}],
    ...(finish_reason?{usage:{prompt_tokens:usage,completion_tokens:20,total_tokens:usage+20}}:{})
  })+'\n\n')
  const call=(name,args,index=0)=>({index,id:'tool_'+id+'_'+index,type:'function',function:{name,arguments:JSON.stringify(args)}})
  const read=n=>call('read',{path:path.join(dir,n+'.txt')},n-1)
  const calls=kind==='pair'?[read(1),read(2),read(3)]:kind==='one'?[read(1)]:
    kind==='bash'?[call('bash',{command:'cat task.log'})]:
    kind==='page'?[call('desktop_context_read',{ref,offset:file(1).indexOf('ARCHIVE'),limit:13})]:null
  chunk({role:'assistant',...calls?{tool_calls:calls}:{content:kind==='summary'?'短摘要':'FINISHED'}})
  chunk({},calls?'tool_calls':'stop')
  res.end('data: [DONE]\n\n')
  return true
}
smoke.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  const ready=async()=>{
    for(let i=0;i<400;i++){
      if(await js('typeof ready!=="undefined"&&ready&&!busy&&!opening&&!submitting&&!insights.working'))return
      await delay(60)
    }
    throw Error('会话超时')
  }
  const open=async(id=null)=>{
    await js('openChat('+JSON.stringify(id)+',1,info.root,false,true,{navigate:true})')
    await ready()
  }
  const send=async text=>{
    await js('input.value='+JSON.stringify(text)+';void submit()')
    await ready()
  }
  const save=value=>js("call('setWindow',{scope:'global',value:{kind:'tokens',value:"+value+"}})")
  const entries=async()=>{
    const root=path.join(dir,'sessions',await js('chat.id'))
    const file=fs.readdirSync(root).find(n=>n.endsWith('.jsonl'))
    return fs.readFileSync(path.join(root,file),'utf8').trim().split('\n').map(line=>JSON.parse(line))
  }
  const rendered=()=>js("Array.from(document.querySelectorAll('.tool-log pre'),n=>n.textContent).join(' ')")
  const kinds=()=>wire.map(w=>w.kind)
  const output=m=>typeof m.content==='string'?m.content:m.content.map(x=>x.text).join('')
  const hasTool=w=>w.body.tools.some(t=>t.function.name==='desktop_context_read')
  const verify=async()=>{
    const rows=await entries(),edits=rows.filter(e=>e.type==='context_edit')
    const results=rows.filter(e=>e.message?.role==='toolResult')
    assert.equal(results.length,3)
    assert.equal(results.filter(e=>e.message.isError).length,1)
    assert.ok(edits.length>0)
    assert.ok(!rows.some(e=>e.type==='compaction'))
    for(const edit of edits){
      const target=results.find(e=>e.id===edit.targetId)
      assert.ok(target&&!target.message.isError)
      assert.match(output(target.message),/ARCHIVE-/)
    }
    const reply=wire.at(-1).body.messages
    const calls=reply.flatMap(m=>m.tool_calls||[]),tools=reply.filter(m=>m.role==='tool')
    assert.deepEqual(tools.map(t=>t.tool_call_id).sort(),calls.map(c=>c.id).sort())
    assert.match(output(tools[2]),/3\.txt|not found|ENOENT/i)
    const short=output(tools[0])
    assert.ok(short.length<=2000)
    assert.match(short,/HEAD-1/)
    assert.match(short,/PROOF-1-831/)
    assert.match(short,/TAIL-1-217/)
    assert.doesNotMatch(short,/ARCHIVE-1/)
    ref=short.match(/ctx1_[a-f0-9]{32}/)?.[0]
    assert.ok(ref)
    assert.equal(JSON.stringify(reply).split('TOOLS_PAIR').length,2)
    const display=await rendered()
    assert.ok(display.includes('HEAD-1')&&display.includes('PROOF-1-831')&&!display.includes(ref))
  }
  try{
    await ready()
    await save(32768)
    await js("call('setInsights',{...info.insights,policy:'native',enabled:true})")
    process.env.PI_CONTEXT_CLEAN='0'
    await open()
    await send('TOOLS_PAIR')
    assert.deepEqual(kinds(),['pair'])
    assert.ok(!hasTool(wire[0])&&!(await entries()).some(e=>e.type==='context_edit'))
    console.log('PASS baseline final budget stopped the second request')
    process.env.PI_CONTEXT_CLEAN='1'
    await open()
    wire.length=0
    await send('TOOLS_PAIR')
    assert.deepEqual(kinds(),['pair','resume'])
    assert.ok(wire.every(hasTool))
    await verify()
    const cleaned=observations.find(o=>o.phase==='after-clean')
    const pressure=observations.find(o=>o.phase==='tools'&&o.action==='clean')
    assert.ok(pressure.input>pressure.capacity&&cleaned.input<=cleaned.capacity)
    const sent=observations.filter(o=>o.phase==='provider').at(-1)
    assert.ok(sent.input<=sent.capacity)
    console.log('PASS T01 32K parallel successful and failed reads, two requests, zero summaries, original UI',
      {before:pressure.input,after:cleaned.input,final:sent.input})
    const owner=await js('chat.id')
    await open()
    fs.writeFileSync(path.join(dir,'1.txt'),'NEW_FILE_VERSION')
    await open(owner)
    assert.ok((await rendered()).includes('PROOF-1-831'))
    wire.length=0
    process.env.PI_CONTEXT_CLEAN='0'
    await send('TOOLS_PAGE')
    assert.deepEqual(kinds(),['page','resume'])
    assert.match(JSON.stringify(wire.at(-1).body.messages.at(-1)),/ARCHIVE-1-407/)
    assert.doesNotMatch(JSON.stringify(wire.at(-1).body.messages.at(-1)),/NEW_FILE_VERSION/)
    console.log('PASS T14 restarted CLI, paged historical output after source changed')
    process.env.PI_CONTEXT_CLEAN='1'
    await send('AFTER_'+'x'.repeat(220))
    wire.length=0
    await js("call('compress',{id:chat.id,focus:'keep evidence'}).then(()=>null)")
    assert.ok(wire.length&&wire.every(w=>w.kind==='summary'))
    const text=JSON.stringify(wire.map(w=>w.body.messages))
    for(const evidence of ['PROOF-1-831','TAIL-1-217','HEAD-1',ref,'PROOF-2-831','TAIL-2-217'])assert.ok(text.includes(evidence),evidence)
    console.log('PASS T14 serialized summary carries head, late evidence, tail error and reference')
    await open()
    fs.writeFileSync(path.join(dir,'1.txt'),file(1))
    wire.length=0
    await send('TOOLS_ONE')
    assert.deepEqual(kinds(),['one','resume'])
    assert.ok(!(await entries()).some(e=>e.type==='context_edit'))
    const cold=await js('chat.id')
    await open()
    await save(8192)
    await open(cold)
    wire.length=0
    await send('COLD_FAILURE')
    assert.deepEqual(kinds(),['answer'])
    assert.match(JSON.stringify(wire[0].body.messages),/ctx1_/)
    assert.ok(!(await entries()).some(e=>e.type==='context_edit'))
    console.log('PASS cold failed provider request discarded all temporary edits')
    wire.length=0
    await send('COLD_SEND')
    assert.deepEqual(kinds(),['answer'])
    assert.match(JSON.stringify(wire[0].body.messages),/ctx1_/)
    assert.doesNotMatch(JSON.stringify(wire[0].body.messages),/ARCHIVE-1/)
    const rows=await entries()
    assert.equal(rows.filter(e=>e.type==='context_edit').length,1)
    assert.ok(rows.at(-1).type==='context_edit')
    assert.ok(rows.some(e=>e.message?.role==='toolResult'&&output(e.message).includes('ARCHIVE-1-407')))
    console.log('PASS cold 32K to 8K temporary projection, committed once after success')
    await open()
    wire.length=0
    await send('TOOLS_PAGE')
    assert.deepEqual(kinds(),['page','resume'])
    assert.match(output(wire.at(-1).body.messages.at(-1)),/原文不可用/)
    console.log('PASS reference denied in another session')
    await save(16384)
    await js('openChat(null,2,'+JSON.stringify(project)+')')
    await ready()
    assert.equal(await js('chat.folder'),project)
    await js("call('permissions','full')")
    wire.length=0
    await send('TOOLS_BASH')
    assert.deepEqual(kinds(),['bash','resume'])
    const saved=output(wire.at(-1).body.messages.at(-1))
    assert.match(saved,/bash exit=(0|success)/)
    assert.match(saved,/PROOF-1-831/)
    ref=saved.match(/ctx1_[a-f0-9]{32}/)?.[0]
    assert.ok(ref)
    fs.writeFileSync(path.join(project,'task.log'),'CHANGED')
    await send('TOOLS_PAGE')
    assert.match(output(wire.at(-1).body.messages.at(-1)),/ARCHIVE-1-407/)
    await js("call('permissions','read')")
    await send('TOOLS_PAGE')
    assert.match(output(wire.at(-1).body.messages.at(-1)),/原文不可用/)
    assert.equal((await entries()).filter(e=>e.message?.toolName==='bash').length,1)
    console.log('PASS coding mode bash snapshot, no command replay, read-only permission downgrade denied')
    app.exit(0)
  }catch(e){
    console.error(e.stack,kinds(),observations.slice(-5),await js("[by('notice').textContent,ready,busy,model?.id,chat.mode]"))
    app.exit(1)
  }
}
require('../desktop/main.cjs')
