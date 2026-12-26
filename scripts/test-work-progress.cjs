// Loopback only. Exercise the real 20-second threshold without a paid request.
const {app}=require('electron'),fs=require('node:fs'),path=require('node:path')
const assert=require('node:assert/strict'),{setTimeout:delay}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('Requires --smoke')
const smoke=require('../desktop/smoke.cjs'),setup=smoke.setup
const runs=require('../desktop/runs.cjs'),create=runs.createPool
const {reminder}=require('../desktop/work-progress.cjs')
let folder,pool
const reminders=[]
smoke.setup=async dir=>{
  await setup(dir)
  folder=path.join(dir,'progress')
  fs.mkdirSync(folder)
  fs.writeFileSync(path.join(folder,'notes.txt'),'sample')
}
runs.createPool=(...args)=>{
  const group=args[1].library.projectsByMode[1]
  group.folders.push(folder)
  group.projectMeta[folder]={title:'进度测试'}
  return pool=create(...args)
}
smoke.onRequest=async(body,res)=>{
  const i=reminders.push(body.messages.filter(m=>JSON.stringify(m).includes(reminder)).length)-1
  if(i===0)await delay(20500)
  res.writeHead(200,{'content-type':'text/event-stream'})
  const send=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({id:'step'+i,
    object:'chat.completion.chunk',model:'fixture',choices:[{index:0,delta,finish_reason}]})+'\n\n')
  if(i===9)await delay(600)
  send({role:'assistant',content:i===8?'**已读完八次**，正在复核。\n\n- [记录](https://example.org/) `notes.txt`':i===9?'复核完成。':''})
  if(i<9)send({tool_calls:[{id:'read'+i,index:0,type:'function',function:{name:'read',arguments:'{"path":"notes.txt"}'}}]})
  send({},i<9?'tool_calls':'stop')
  res.end('data: [DONE]\n\n')
}
smoke.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  try{
    while(!await js('ready&&!opening&&!busy'))await delay(80)
    await js('openChat(null,1,'+JSON.stringify(folder)+')')
    await js("input.value='执行样本复核';void submit()")
    const {progress,checkHistory}=require('./work-progress-check.cjs')
    const start=Date.now(),live=new Set()
    do{
      await delay(100)
      for(const text of await js('busy?'+progress+':[]'))live.add(text)
      assert.ok(Date.now()-start<60000)
    }while(await js('busy||submitting||opening'))
    const history=await pool.actions.history()
    assert.deepEqual(reminders,[0,0,0,0,0,0,0,0,1,0])
    assert.equal(history.filter(m=>m.role==='toolResult'&&!m.tool.error).length,9)
    assert.equal(history.filter(m=>m.role==='user').length,1)
    assert.ok(!JSON.stringify(history).includes(reminder))
    assert.equal(await js("article.querySelectorAll('.turn-process .tool-log').length"),2)
    await checkHistory(js,pool.actions,history,live,1)
    console.log('PASS markdown live display, reopened history and raw message')
    console.log('PASS isolated reminder, history and tool grouping',reminders)
    app.exit(0)
  }catch(e){console.error(e.stack);app.exit(1)}
}
require('../desktop/main.cjs')
