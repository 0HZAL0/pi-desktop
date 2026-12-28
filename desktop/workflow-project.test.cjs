const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const projects=require('./workflow-project.cjs')
const {workflows,validate}=require('./workflows.cjs')
const model={provider:'fixture',id:'fixture'}
function setup(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pi-workflow-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const folder=path.join(root,'project')
  fs.mkdirSync(folder)
  const library={projectsByMode:[{},...Array.from({length:2},()=>({folders:[root,folder],projectMeta:{}}))]}
  const step={mode:2,folder,tools:'edit',model,message:'项目步骤'}
  const entry={name:'定时',time:'10:00',budget:0,steps:[step]}
  const calls=[]
  const run=workflows({library,root,save(){},locked:()=>false,pool:()=>({runSingle:async s=>{calls.push(s);return {text:'result',id:'c',cost:0}}})})
  return {run,entry,library,step,folder,calls,root}
}
test('模式隔离，项目查阅不能写入或执行命令，编程工具按步骤选择',t=>{
  const {step,entry,folder}=setup(t)
  const invalid=patch=>assert.throws(()=>validate({...entry,steps:[{...step,...patch}]}),/步骤/)
  invalid({mode:1});invalid({mode:0});invalid({assistantId:'a'});invalid({folder:''})
  assert.equal(projects.guard(folder,1,'read','read',{path:'hello.txt'}),null)
  assert.ok(projects.guard(folder,1,'read','read',{path:'../outside'}))
  assert.ok(projects.guard(folder,2,'none','read',{path:'hello.txt'}))
  assert.equal(projects.allowed(2,'edit','write'),true)
  assert.equal(projects.allowed(2,'edit','bash'),false)
  assert.equal(projects.allowed(1,'command','bash'),false)
  assert.equal(projects.allowed(0,'command','read'),false)
})
test('定时工作流离线时留记录，目录同名替换后需重新确认',async t=>{
  const {run,entry,folder,library,root,calls}=setup(t)
  const task=(await run.action({op:'add',entry})).tasks[0]
  await run.action({op:'enable',key:task.id,enabled:true})
  fs.renameSync(folder,folder+'-old')
  await run.tick(new Date(2026,1,2,10,0))
  assert.match(library.executions[0].status,/项目已离线/)
  fs.mkdirSync(folder)
  assert.throws(()=>projects.check(library,root,task.steps[0]),/项目已变化/)
  assert.equal(calls.length,0)
})
test('手动工作流使用发起窗口，绑定模型及知识库失效时不发送',async t=>{
  const {run,entry,library,calls}=setup(t)
  entry.steps[0].knowledge='docs'
  library.knowledgeBases=[{id:'docs',links:['mode:2']}]
  const task=(await run.action({op:'add',entry},undefined,()=> 'pin')).tasks[0]
  const custom=[]
  const owner={runSingle:async step=>{custom.push(step);return {text:'ok',id:'a',cost:0}}}
  const action={op:'run',key:task.id}
  await assert.rejects(run.action(action,owner,()=> 'changed'),/模型连接/)
  await run.action(action,owner,()=> 'pin')
  assert.equal(custom.length,1)
  assert.equal(calls.length,0)
  library.knowledgeBases[0].links=[]
  assert.match((await run.action(action,owner,()=> 'pin')).runs[0].status,/知识库/)
  assert.equal(custom.length,1)
})
test('恢复定义不沿用旧授权或未完成的执行记录',async t=>{
  const {run,entry,library,calls}=setup(t)
  const task=(await run.action({op:'add',entry})).tasks[0]
  library.executions=[{taskId:task.id,pending:true,status:'已暂停',revision:'other',steps:[]}]
  await assert.rejects(run.action({op:'resume',key:task.id}),/任务定义/)
  const {prepare}=require('./backup-work.cjs')
  const raw={workflows:[{...task,enabled:true}]},next={}
  assert.throws(()=>prepare({library},next,raw,{restore:true}),/待恢复/)
  delete library.executions[0].pending
  assert.throws(()=>prepare({library},next,raw,{restore:true}),/待恢复/)
  library.executions=[]
  prepare({library},next,raw,{restore:true})
  assert.equal(next.workflows[0].enabled,false)
  assert.equal(calls.length,0)
})

test('完全访问需项目确认并单独确认步骤，开启定时和项目降权时重新核对',async t=>{
  const {run,entry,library,step,folder}=setup(t)
  step.tools='full'
  entry.steps.unshift({mode:0,model,message:'先聊天'})
  const project=require('./changes.cjs').permissionFor({folder}).project
  library.permissions={[project]:'full'}
  assert.throws(()=>projects.requireFull(library,step),/完全访问/)
  library.fullScope={[project]:true}
  const bind=s=>{projects.requireFull(library,s);return 'pin'}
  await assert.rejects(run.action({op:'add',entry},undefined,bind,()=>false),/未确认/)
  const task=(await run.action({op:'add',entry},undefined,bind,()=>true)).tasks[0]
  const enable={op:'enable',key:task.id,enabled:true}
  await assert.rejects(run.action(enable,undefined,bind,()=>false),/未确认/)
  assert.equal(library.workflows[0].enabled,false)
  assert.equal((await run.action(enable,undefined,bind,()=>true)).tasks[0].enabled,true)
  library.permissions[project]='ask'
  await run.tick(new Date(2026,1,2,10,0))
  assert.match(library.executions[0].status,/未发送.*完全访问/)
  assert.equal(library.workflows[0].enabled,false)
  assert.equal(library.executions[0].steps.length,0)
  await assert.rejects(run.action({op:'run',key:task.id},undefined,bind),/完全访问/)
  assert.throws(()=>projects.clean({...step,mode:1}))
  assert.equal(projects.allowed(2,'full','bash'),true)
  assert.equal(projects.allowed(2,'full','computer_use'),false)
  assert.equal(projects.allowed(2,'full','browser_use'),false)
})

test('工作流交互工具只能用于当前聊天或编程步骤，默认不开放',()=>{
  const {clean}=require('./workflow-project.cjs')
  assert.equal(clean({}).interactive,undefined)
  assert.deepEqual(clean({interactive:['browser_use']}).interactive,['browser_use'])
  assert.throws(()=>clean({mode:1,folder:__dirname,interactive:['browser_use']}))
  assert.throws(()=>clean({interactive:['other']}))
  const {enabled}=require('./browser/tool.cjs')
  const b={mode:0,runId:'x',automated:true}
  assert.equal(enabled(b),false)
  assert.equal(enabled({...b,workflowBrowser:true}),true)
  assert.equal(enabled({...b,workflowBrowser:true,mode:1}),false)
})
