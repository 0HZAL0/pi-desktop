// Abruptly terminate only the child process created with this private IPC channel.
// Its storage lives in a new scratch folder. No OS reboot or live account involved.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const {fork}=require('node:child_process')
const source=path.resolve(process.env.PI_GATE_APP||'dist/preflight-build/x64/win-unpacked/resources/app','desktop')+path.sep
const {journal}=require(source+'queue.cjs'),{workflows}=require(source+'workflows.cjs')
const {openUsage}=require(source+'usage.cjs')
const root=path.resolve(process.env.PI_GATE_OUTPUT||'dist/release-gate')
const old={steering:['C'],followUp:['A','B','B']},next={steering:['C2'],followUp:['A2','B','B']}
const turns=['one','two'].map((entryId,i)=>({entryId,timestamp:123456789,role:'assistant',model:'fixture',provider:'fixture',usage:{input:20+i,output:2,cacheWrite:0,cacheRead:0}}))
async function execute(dir,stage,phase){
  assert.equal(path.dirname(dir),root)
  assert.match(path.basename(dir),/^interruption-\w+$/)
  const file=path.join(dir,'library.json')
  const library=phase==='write'?{projectsByMode:{},chats:[{id:'local',mode:0,folder:dir}]}:JSON.parse(fs.readFileSync(file))
  function save(){fs.writeFileSync(file+'.tmp',JSON.stringify(library));fs.renameSync(file+'.tmp',file)}
  const block=()=>new Promise(()=>{setInterval(()=>{},1000);process.send('ready')})
  const q=journal(library,save,()=>true)
  const db=openUsage(dir,library,dir,{list:()=>[]})
  const calls=[]
  const pool=()=>({runSingle:async args=>{
    args.onStart('step'+(calls.length+1))
    if(phase==='write'&&stage==='preparing'&&calls.length===1)return block()
    args.onDispatch()
    calls.push(args.message.split('\n')[0])
    if(phase==='write'&&stage==='inflight'&&calls.length===2)return block()
    if(phase==='write'&&stage==='paused')await jobs.action({op:'pause',key:library.workflows[0].id})
    return {id:'step'+calls.length,text:'ok',cost:.01,tokens:5}
  }})
  const jobs=workflows({library,pool,save,locked:()=>false,previousText:()=>'ok'})
  if(phase==='write'){
    for(const m of turns)db.record(library.chats[0],m)
    const entry={name:'task',budget:0,time:'08:00',steps:['first','second'].map(message=>({message,model:{provider:'local',id:'fixture',name:'sample'}}))}
    const key=(await jobs.action({op:'add',entry})).tasks[0].id
    await jobs.action({op:'enable',key,enabled:true})
    if(stage==='queue'){
      await q.replace('local',old,next,async type=>{
        if(type==='clear_queue')return old
        if(type==='follow_up')return block()
      })
    }
    await jobs.action({op:'run',key})
    if(stage==='paused')return block()
    throw Error('did not stop at intended boundary')
  }
  assert.equal(db.read().length,2)
  for(const m of turns)db.record(library.chats[0],m)
  assert.equal(db.read().length,2)
  db.close()
  if(stage==='queue'){
    q.hold('local')
    assert.deepEqual(q.held('local'),next)
    assert.deepEqual(q.details('local'),{steering:['queued'],followUp:['uncertain','unsent','unsent']})
    assert.equal(calls.length,0)
    return
  }
  jobs.recover()
  const key=library.workflows[0].id
  await jobs.tick(new Date(2026,11,18,8,0))
  assert.equal(calls.length,0)
  assert.equal(library.executions[0].steps.length,1)
  if(stage==='paused'||stage==='preparing'){
    assert.equal(library.executions[0].status,stage==='paused'?'已暂停':'待恢复')
    await jobs.action({op:'resume',key})
    assert.deepEqual(calls,['second'])
    assert.equal(library.executions[0].steps.length,2)
  }else{
    assert.match(library.executions[0].status,/未完成/)
    await assert.rejects(jobs.action({op:'resume',key}))
    await assert.rejects(jobs.action({op:'run',key}))
    assert.equal(calls.length,0)
  }
}
async function run(){
  if(process.send)return execute(...process.argv.slice(-3))
  fs.mkdirSync(root,{recursive:true})
  for(const stage of ['queue','paused','preparing','inflight']){
    const dir=fs.mkdtempSync(path.join(root,'interruption-'))
    for(const phase of ['write','read'])await new Promise((resolve,reject)=>{
      const child=fork(__filename,[dir,stage,phase],{windowsHide:true})
      const timer=setTimeout(()=>{child.kill();reject(Error('timeout'))},15000)
      let stopped=false
      child.on('error',reject)
      child.on('message',m=>{if(m==='ready'&&phase==='write')stopped=child.kill('SIGKILL')})
      child.on('exit',code=>{
        clearTimeout(timer)
        if(phase==='read'?code===0:stopped)resolve()
        else reject(Error(stage+'/'+phase+' failed'))
      })
    })
    console.log('PASS child termination and fresh process recovery',stage,'SQLite retained 2 distinct events, no duplication')
  }
}
run().catch(e=>{console.error(e);process.exitCode=1})

