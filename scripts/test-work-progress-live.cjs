// Explicit paid test. Run Electron with --live --scratch --smoke.
const {app}=require('electron'),fs=require('node:fs'),path=require('node:path')
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto')
const {setTimeout:delay}=require('node:timers/promises')
const {CUSTOM_LLM_ENDPOINT:endpoint,CUSTOM_LLM_API_KEY:key}=process.env
if(!key||!endpoint||!['--live','--scratch','--smoke'].every(s=>process.argv.includes(s)))throw Error('Explicit scratch live test required')
delete process.env.CUSTOM_LLM_API_KEY
const model='deepseek-v4.1-flash',smoke=require('../desktop/smoke.cjs'),setup=smoke.setup
const runs=require('../desktop/runs.cjs'),create=runs.createPool
const token=()=>randomUUID().slice(0,8)
const files=['start.txt',...Array.from({length:4},()=>token()+'.txt')]
const codes=files.map(token)
let project,pool,session,failure,requests=0
smoke.setup=async dir=>{
  assert.match(path.basename(dir),/^pi-test-/)
  await setup(dir)
  project=path.join(dir,'progress')
  fs.mkdirSync(project)
  files.forEach((name,i)=>fs.writeFileSync(path.join(project,name),
    ['库存盘点','入库核验','出库核验','异常复核','最终签收'][i]+'已通过，凭据 '+codes[i]+(files[i+1]?'，下一份记录 '+files[i+1]:'。')))
  const file=path.join(dir,'models.json'),config=JSON.parse(fs.readFileSync(file))
  config.providers.fixture.models.push({id:model,name:model,input:['text'],contextWindow:65536,maxTokens:4096})
  fs.writeFileSync(file,JSON.stringify(config))
  app.on('browser-window-created',(_,win)=>{win.show=()=>{}})
}
runs.createPool=(...args)=>{
  for(const mode of [1,2]){
    const group=args[1].library.projectsByMode[mode]
    group.folders.push(project)
    group.projectMeta[project]={title:'阶段汇报测试'}
  }
  return pool=create(...args)
}
smoke.onRequest=async(body,res)=>{
  try{
    assert.equal(body.model,model)
    if(++requests>18||failure)throw Error('Request limit or previous failure')
    assert.ok(body.messages.some(m=>['system','developer'].includes(m.role)&&m.content.includes(require('../desktop/work-progress.cjs').instruction)))
    body.tools=body.tools.filter(t=>t.function.name==='read')
    assert.equal(body.tools.length,1)
    const headers=require('../desktop/provider-headers.cjs').applySessionHeaders({'Content-Type':'application/json',Authorization:'Bearer '+key},{baseUrl:endpoint},session)
    const response=await fetch(endpoint+'/chat/completions',{method:'POST',headers,body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(60000)})
    if(!response.ok)throw Error('HTTP '+response.status)
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    for await(const chunk of response.body)res.write(chunk)
    res.end()
  }catch(e){
    failure??=e
    if(!res.headersSent)res.writeHead(400)
    res.end('Live test failed')
  }
}
smoke.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  const {progress,texts,checkHistory}=require('./work-progress-check.cjs')
  try{
    while(!await js('ready&&!opening&&!busy'))await delay(80)
    for(const mode of [1,2,1]){
      const simple=mode===1&&requests>0
      await js('openChat(null,'+mode+','+JSON.stringify(project)+')')
      await js('chooseModel(models.find(m=>m.id==='+JSON.stringify(model)+'))')
      assert.equal(await js('chat.mode'),mode)
      session=await js('chat.id')
      const prompt=simple?'只回答数字，7 加 8 等于几？':'从 start.txt 开始，按记录指向依次核验五个业务阶段。每次用 read 读取下一份记录，最后按顺序列出五个阶段名称与对应凭据。'
      const live=new Set(),start=Date.now()
      await js('input.value='+JSON.stringify(prompt)+';void submit()')
      do{
        await delay(60)
        if(failure)throw failure
        if(Date.now()-start>150000)throw Error('Timeout')
        for(const text of await js('busy?'+progress+':[]'))live.add(text)
      }while(await js('busy||submitting||opening'))
      const history=await pool.actions.history()
      const replies=texts(history).map(t=>t.trim())
      const tools=history.filter(m=>m.role==='toolResult')
      const stages=replies.slice(1,-1).filter(Boolean),answer=replies.at(-1)
      console.log(JSON.stringify({model,mode,simple,requests,tools:tools.length,stages,answer,seconds:(Date.now()-start)/1000}))
      if(simple){assert.deepEqual(replies,['15']);assert.equal(tools.length,0);continue}
      assert.equal(tools.length,5)
      assert.ok(tools.every((m,i)=>!m.tool.error&&m.tool.output.includes(codes[i])))
      assert.ok(codes.every((c,i)=>answer.includes(c)&&(!i||answer.indexOf(c)>answer.indexOf(codes[i-1]))))
      assert.ok(stages.length&&stages.every(s=>s.length<=100))
      await checkHistory(js,pool.actions,history,live,stages.length)
      console.log('PASS live and reopened',mode)
    }
    app.exit(0)
  }catch(e){console.error(e.stack.replaceAll(key,'[redacted]'));app.exit(1)}
}
require('../desktop/main.cjs')
