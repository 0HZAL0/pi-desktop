// electron scripts/test-context-boundary-ui.cjs --smoke
const {app}=require('electron')
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const child=require('node:child_process'),spawn=child.spawn
const {setTimeout:delay}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('Requires isolated smoke mode')
const smoke=require('../desktop/smoke.cjs'),setup=smoke.setup
let dir,mode='edit',wire=[],pending=false
child.spawn=(exe,args,options)=>{
  if(!args?.includes('rpc'))return spawn(exe,args,options)
  assert.equal(options.env.PI_CODING_AGENT_DIR,dir)
  return spawn(exe,[...args,'-e',path.join(__dirname,'context-probe-extension.mjs')],
    {...options,env:{...options.env,PI_CONTEXT_PROBE:mode}})
}
smoke.setup=async folder=>{
  assert.match(path.basename(folder),/^pi-test-/)
  dir=folder
  await setup(dir)
  fs.writeFileSync(path.join(dir,'probe-log.txt'),'RAW_SAMPLE code=CITRUS-745 '+'z'.repeat(18000))
}
smoke.onRequest=(body,res)=>{
  const isSummary=!body.tools?.length&&JSON.stringify(body).includes('PROBE_SEED')
  const tool=body.messages.at(-1).role==='user'&&!isSummary&&JSON.stringify(body.messages.at(-1)).includes('PROBE_TASK')
  wire.push({body,isSummary,tool})
  const finish=()=>{
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    const chunk=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({
      id:'fixture-'+wire.length,object:'chat.completion.chunk',model:'fixture',choices:[{index:0,delta,finish_reason}],
      ...(finish_reason?{usage:{prompt_tokens:240,completion_tokens:10,total_tokens:250}}:{})
    })+'\n\n')
    if(tool)chunk({role:'assistant',tool_calls:[{index:0,id:'read_once',type:'function',function:{name:'read',
      arguments:JSON.stringify({path:path.join(dir,'probe-log.txt')})}}]})
    else chunk({role:'assistant',content:isSummary?'Project MAPLE-962':'FIXTURE_DONE'})
    chunk({},tool?'tool_calls':'stop')
    res.end('data: [DONE]\n\n')
    pending=false
  }
  if(isSummary){pending=true;setTimeout(finish,6300)}
  else finish()
  return true
}
smoke.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  const wait=async(test,name)=>{
    for(let i=0;i<320;i++){if(await test())return;await delay(60)}
    throw Error('Timeout '+name)
  }
  const ready=()=>wait(()=>js('typeof ready!=="undefined"&&ready&&!opening&&!busy&&!submitting'),'ready')
  const open=async s=>{await js('openChat('+s+')');await ready()}
  const submit=async text=>js('input.value='+JSON.stringify(text)+';void submit()')
  const rendered=async()=>js("Array.from(document.querySelectorAll('.tool-log pre'),n=>n.textContent).join(' ')")
  try{
    await ready()
    await js("call('setWindow',{scope:'global',value:{kind:'tokens',value:8192}})")
    for(const current of ['edit','both']){
      mode=current
      wire=[]
      await open('null,1,info.root')
      await js("chooseModel(models.find(m=>m.id==='fixture'))")
      await ready()
      if(current==='both'){
        await submit('PROBE_SEED. Remember MAPLE-962.')
        await ready()
      }
      await submit('PROBE_TASK. Read the synthetic log.')
      await wait(()=>wire.some(w=>w.tool),'tool')
      const owner=await js('chat.id')
      if(current==='both'){
        await wait(()=>pending,'delayed summary')
        await open('null,0,info.root')
        assert.notEqual(await js('chat.id'),owner)
        await wait(()=>!pending&&wire.length===4,'background completion')
        await delay(600)
        assert.equal(await js("article.textContent.includes('FIXTURE_DONE')"),false)
        await open(JSON.stringify(owner)+',1,info.root,false,true,{navigate:true}')
      }
      await ready()
      assert.equal(wire.filter(w=>w.tool).length,1)
      assert.equal(wire.length,current==='edit'?2:4)
      const last=JSON.stringify(wire.at(-1).body)
      assert.ok(last.includes('REF_SAMPLE')&&!last.includes('RAW_SAMPLE'))
      assert.ok(await js("article.textContent.includes('FIXTURE_DONE')"))
      const output=await rendered()
      const original=output.includes('RAW_SAMPLE'),reference=output.includes('REF_SAMPLE')
      assert.ok(original&&!reference,'UI must show original tool output, even with edits only')
      if(current==='both')assert.ok(original&&await js("!!document.querySelector('.compact-result')"))
      const ledger=()=>js("call('contextStats',chat.id).then(s=>s.rows.map(r=>[r.kind,r.model,r.input,r.output]))")
      const records=await ledger()
      assert.deepEqual(await ledger(),records)
      assert.equal(records.filter(r=>r[0]==='compaction').length,current==='both'?1:0)
      console.log('PASS',current,JSON.stringify({original,reference,requests:wire.length,background:current==='both',records}))
      await open('null,0,info.root')
    }
    app.exit(0)
  }catch(e){
    console.error(e.message,e.stack,wire.map(w=>[w.tool,w.isSummary]))
    console.error(await js("[by('notice').textContent,ready,busy,opening,chat.mode,model?.id,article.textContent.slice(-120)]"))
    app.exit(1)
  }
}
require('../desktop/main.cjs')
