const test=require('node:test'),assert=require('node:assert/strict')
const {normalize,due,verifyLink}=require('./workflow-schedule.cjs')
const {workflows}=require('./workflows.cjs')
const clock=new Date(2030,5,3,9,30)
test('定时按本地日期、工作日、每周和间隔去重，禁止循环联动',()=>{
  const task={time:'09:30',enabled:true}
  const weekly={...task,...normalize({...task,schedule:'weekly',weekday:1})}
  const fired=due(weekly,clock,[])
  assert.ok(fired)
  assert.equal(due({...weekly,...fired},clock,[]),undefined)
  assert.equal(due({...task,schedule:'weekdays'},new Date(2030,5,2,9,30),[]),undefined)
  assert.equal(due({...task,schedule:'once',date:'2030-06-03'},clock,[]).enabled,false)
  assert.throws(()=>normalize({...task,schedule:'once',date:'2030-02-31'}))
  const interval={...task,schedule:'interval',minutes:5,armedAt:+clock-300000}
  assert.deepEqual(due(interval,clock,[]),{lastTick:+clock})
  assert.throws(()=>verifyLink([{id:'a',schedule:'after',after:'b'}],{schedule:'after',after:'a'},'b'),/循环/)
  const next={...task,schedule:'after',after:'a',armedAt:10}
  assert.deepEqual(due(next,clock,[{taskId:'a',at:12,status:'已完成'}]),{lastSource:12})
  assert.equal(due({...next,lastSource:12},clock,[{taskId:'a',at:12,status:'已完成'}]),undefined)
})
test('重启时只恢复已确认完成且有未发送步骤的工作流',async()=>{
  for(const [status,phase,count] of [['运行中','committed',1],['已暂停','committed',0],['运行中','sent',0],['运行中','preparing',0]]){
    const library={},sent=[]
    const pool=()=>({runSingle:async a=>{sent.push(a.message);return {id:'c',text:'ok',cost:0}}})
    const opts={library,pool,locked:()=>false,save(){},previousText:()=> '上一步'}
    const engine=workflows(opts),step={model:{provider:'p',id:'m'},message:'1'}
    const task=(await engine.action({op:'add',entry:{name:'test',budget:0,steps:[step,{...step,message:'2'}]}})).tasks[0]
    library.executions=[{status,phase,pending:true,inflight:phase==='sent',taskId:task.id,at:Date.now(),revision:'initial',budget:0,cost:0,steps:[{id:'done',outputHash:require('node:crypto').createHash('sha256').update('上一步').digest('hex')}]}]
    const restarted=workflows(opts)
    restarted.recover()
    await restarted.tick();await restarted.tick()
    assert.equal(sent.length,count)
    if(count)assert.match(sent[0],/^2/)
  }
})

test('双窗口重复关闭定时保持关闭，编辑之前的旧窗口禁止运行新内容',async()=>{
  const library={},engine=workflows({library,pool:()=>null,save(){},locked:()=>false})
  const entry={name:'验证',time:'09:30',budget:0,steps:[{model:{provider:'p',id:'m'},message:'原始内容'}]}
  const key=(await engine.action({op:'add',entry})).tasks[0].id
  for(const enabled of [true,false,false])await engine.action({op:'enable',key,enabled})
  assert.equal(library.workflows[0].enabled,false)
  await engine.action({op:'edit',key,entry:{...entry,name:'更新内容'}})
  await assert.rejects(engine.action({op:'run',key,revision:'initial'}),/其他窗口/)
})
test('等待期间汇率发生变化在派发前暂停',async()=>{
  let sent=false
  const library={insights:{currency:'USD',rate:7}},pool=()=>({runSingle:async args=>{
    args.onStart('pending')
    library.insights.currency='CNY';library.insights.rate=8
    args.onDispatch()
    sent=true
  }})
  const engine=workflows({library,pool,save(){},locked:()=>false})
  const entry={name:'预算任务',budget:5,steps:[{model:{provider:'p',id:'m'},message:'验证'}]}
  const key=(await engine.action({op:'add',entry})).tasks[0].id
  const result=await engine.action({op:'run',key})
  assert.equal(sent,false)
  assert.equal(result.runs[0].status,'已暂停')
  assert.ok(!result.runs[0].inflight)
})

test('完整试运行保留条件和预算，不登记任务、不留下可恢复执行',async()=>{
  const library={},sent=[]
  const pool=()=>({runSingle:async a=>{sent.push(a);return {id:'c',text:'通过',cost:1}}})
  const engine=workflows({library,pool,locked:()=>false,save(){}})
  const step={model:{provider:'p',id:'m'},message:'检查'}
  const entry={name:'试运行',budget:0,steps:[step,{...step,when:{op:'excludes',text:'通过'}},{...step,when:{op:'contains',text:'通过'}}]}
  const trial=()=>engine.action({op:'trial',entry,testId:'example'})
  const result=await trial()
  assert.equal(result.steps[1].skipped,true)
  assert.equal(sent.length,2)
  assert.equal(sent[1].testId,'example')
  assert.match(sent[1].message,/上一步输出/)
  assert.equal(library.workflows,undefined)
  assert.equal(library.executions,undefined)
  entry.budget=1
  assert.match((await trial()).status,/预算/)
  assert.equal(sent.length,3)
  entry.steps.shift()
  await assert.rejects(trial(),/条件/)
})
test('触发仅消费一次，不携带文件名，重启不自动订阅',async t=>{
  const fs=require('node:fs'),path=require('node:path')
  const folder=fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pi-trigger-')))
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}))
  const library={projectsByMode:{1:{folders:[folder]}}},sent=[]
  const runtime={runSingle:async a=>{sent.push(a.message);return {id:'c',text:'ok',cost:0}}}
  const download={id:'d',status:'下载中'}
  const engine=workflows({library,pool:()=>runtime,downloads:()=>[download],locked:()=>false,save(){}})
  async function arm(schedule,trigger){
    const entry={schedule,trigger,name:'检查',budget:0,steps:[{model:{provider:'p',id:'m'},message:'检查'}]}
    const key=(await engine.action({op:'add',entry})).tasks[0].id
    await engine.action({op:'enable',key,enabled:true})
  }
  await arm('directory',folder)
  await arm('download','d')
  await engine.tick()
  assert.deepEqual(sent,[])
  fs.writeFileSync(path.join(folder,'private.txt'),'')
  await Promise.all([engine.tick(),engine.tick()])
  download.status='已保存'
  await engine.tick()
  await engine.tick()
  assert.deepEqual(sent,['检查','检查'])
  await arm('directory',folder)
  engine.recover()
  assert.ok(library.workflows.every(w=>!w.enabled))
})
