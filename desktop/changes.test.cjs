const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {changes}=require('./changes.cjs')
function setup(t,scanProject){
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'pi-checkpoint-'))
  const folder=path.join(data,'project')
  fs.mkdirSync(folder)
  t.after(()=>fs.rmSync(data,{recursive:true,force:true}))
  const library={},events=[],chat={id:'foo',folder,mode:2}
  const manager=changes({data,library,scanProject,save(){},send:e=>events.push(e),storage:{
    isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()
  }})
  manager.begin(chat)
  return {manager,chat,events,library,data,file:path.join(folder,'sample.md')}
}
test('项目新会话继承最近选择，旧会话、回收站及其他项目不变，保存失败回滚',t=>{
  const {manager:m,chat,library,data}=setup(t)
  const fresh=id=>({id,folder:chat.folder,mode:2})
  const legacy=fresh('legacy'),deleted=fresh('trash'),blank=fresh('blank')
  library.chats=[chat,legacy]
  library.trash=[{chats:[deleted]}]
  m.inheritPolicy(blank)
  m.setPolicy(chat,'full')
  assert.deepEqual([legacy,deleted,blank,chat,fresh('next')].map(m.policy),['ask','ask','ask','full','full'])
  const next=fresh('next')
  m.inheritPolicy(next)
  library.chats.push(next)
  m.setPolicy(chat,'read')
  assert.equal(m.policy(next),'full')
  assert.equal(m.policy({...next,folder:data}),'ask')
  assert.equal(m.policy({...fresh('other'),folder:data}),'ask')
  assert.equal(m.policy(fresh('new')),'read')
  const bad=changes({library,data,save(){throw Error('保存失败')}})
  assert.throws(()=>bad.setPolicy(next,'edit'),/保存失败/)
  assert.equal(m.policy(next),'full')
  assert.equal(m.policy(fresh('new')),'read')
})
test('pre-execution denial, session grants, revocation and project containment',async t=>{
  const {manager:m,chat:c,events}=setup(t)
  const a={id:'x',name:'write',input:{path:'sample.md',content:'new'}}
  assert.equal(m.policy(c),'ask')
  let job=m.authorize(c,a)
  assert.equal(events[0].type,'approval')
  m.answer({id:'x',choice:'deny'})
  await assert.rejects(job)
  job=m.authorize(c,a)
  m.answer({id:'x',choice:'session'})
  await job;m.finish('x')
  await m.authorize(c,a);m.finish('x')
  m.setPolicy(c,'read')
  await assert.rejects(m.authorize(c,a))
  m.setPolicy(c,'edit')
  await assert.rejects(m.authorize(c,{...a,input:{path:'../escape.txt'}}))
  job=m.authorize(c,{id:'b',name:'bash',input:{command:'echo ok'}})
  m.cancel()
  await assert.rejects(job)
})
test('重试历史写入即使在完全权限下也要单次确认，保留只读限制',async t=>{
  const {manager:m,chat:c,events}=setup(t)
  const e={id:'retry',name:'write',input:{path:'sample.md',content:'new'}}
  m.setPolicy(c,'full')
  const job=m.authorize(c,e,false,true)
  assert.equal(events.at(-1).recheck,true)
  m.answer({id:e.id,choice:'session'})
  await assert.rejects(job,/未授权/)
  m.setPolicy(c,'read')
  await assert.rejects(m.authorize(c,e,false,true),/只读/)
})
test('one turn records net edits and excludes reverted files and transient output',async t=>{
  const {manager:m,chat:c,file}=setup(t)
  const restored=path.join(c.folder,'restored.md'),temp=path.join(c.folder,'scratch.md')
  fs.writeFileSync(file,'first\nold\nlast\n')
  fs.writeFileSync(restored,'original')
  m.setPolicy(c,'full')
  for(const id of ['a','b','c']){
    await m.authorize(c,{id,name:'bash',input:{command:'fixture'}})
    fs.writeFileSync(file,id==='c'?'first\nnew\nextra\nlast\n':'intermediate '+id)
    fs.writeFileSync(restored,id==='c'?'original':'pending')
    if(id==='a')fs.writeFileSync(temp,'scratch')
    if(id==='c')fs.unlinkSync(temp)
    await m.finish(id)
  }
  m.end()
  const rows=m.list(c)
  assert.equal(rows.length,1)
  assert.equal(rows[0].files.length,1)
  const net=m.view(c,rows[0].id,0)
  assert.equal(net.name,'sample.md')
  assert.deepEqual(net.parts.filter(p=>p.mode!=='same'),[{mode:'del',text:'old\n'},{mode:'add',text:'new\nextra\n'}])
})

test('command diff, whole turn conflict precheck and inverse checkpoints',async t=>{
  const {manager:m,chat:c,file}=setup(t)
  const b=file+'.b',d=file+'.d'
  fs.writeFileSync(file,'old');fs.writeFileSync(d,'deleted')
  m.setPolicy(c,'full')
  await m.authorize(c,{id:'b',name:'bash',input:{command:'fixture'}})
  fs.writeFileSync(file,'new');fs.writeFileSync(b,'added');fs.unlinkSync(d)
  await m.finish('b');await m.end()
  const [change]=m.list(c)
  assert.deepEqual(change.files.map(f=>f.status).sort(),['删除','修改','新增'].sort())
  fs.writeFileSync(b,'conflict')
  assert.throws(()=>m.revert(c,change.id),/其他修改/)
  assert.equal(fs.readFileSync(file,'utf8'),'new')
  fs.writeFileSync(b,'added')
  const undo=m.revert(c,change.id).find(r=>r.undo)
  assert.equal(fs.readFileSync(file,'utf8'),'old')
  assert.equal(fs.existsSync(b),false)
  assert.equal(fs.readFileSync(d,'utf8'),'deleted')
  m.revert(c,undo.id)
  assert.equal(fs.readFileSync(file,'utf8'),'new')
})

test('workbench respects read-only, file conflicts and checkpoint restore',async t=>{
  const {workbench}=require('./workbench.cjs')
  const {manager:m,chat:c,file}=setup(t)
  fs.writeFileSync(file,'start')
  const update={op:'write',name:'sample.md',original:'start',content:'new'}
  m.setPolicy(c,'read')
  await assert.rejects(workbench(c,m,update),/只读/)
  await assert.rejects(workbench(c,m,{op:'shell',command:'Get-Date'}),/只读/)
  m.setPolicy(c,'ask')
  await assert.rejects(workbench(c,m,{...update,original:'old'}),/外部修改/)
  assert.equal(fs.readFileSync(file,'utf8'),'start')
  await workbench(c,m,update)
  m.revert(c,m.list(c)[0].id)
  assert.equal(fs.readFileSync(file,'utf8'),'start')
})

test('旧版完全访问需要重新确认跨目录权限，且只向同项目新会话继承',async t=>{
  const {manager:m,chat:c,events}=setup(t)
  const action={id:'scope',name:'write',input:{path:'../outside.txt',content:'x'}}
  m.setPolicy(c,'full')
  await assert.rejects(m.authorize(c,action),/项目目录外/)
  m.setPolicy(c,'full',true)
  assert.equal(await m.authorize(c,action),true)
  assert.equal(events.at(-1).type,'checkpoint-unavailable')
  m.finish('scope')
  const next={id:'new',folder:c.folder,mode:2}
  m.inheritPolicy(next)
  assert.equal(next.sessionPermission.crossDirectory,true)
  m.setPolicy(c,'read')
  await assert.rejects(m.authorize(c,action),/只读/)
})

test('工作流独立确认，普通完全访问保持原范围，历史重试仅允许单次审批',async t=>{
  const {manager:m,chat:c,events}=setup(t)
  m.setPolicy(c,'full',true)
  const action={id:'one',name:'write',input:{path:'inside.txt',content:'x'}}
  for(const workflow of [true,false]){
    const job=m.authorize(c,action,false,!workflow,workflow)
    assert.equal(events.at(-1).workflow,workflow)
    assert.equal(events.at(-1).recheck,!workflow)
    m.answer({id:action.id,choice:'session'})
    await assert.rejects(job,/未授权/)
  }
  await assert.rejects(m.authorize(c,{...action,input:{path:'../outside.txt'}},false,false,true),/项目目录外/)
  const retry=m.authorize(c,{...action,input:{path:'../outside.txt',content:'new'}},false,true)
  assert.equal(events.at(-1).path,'../outside.txt')
  assert.equal(events.at(-1).untracked,true)
  m.answer({id:action.id,choice:'deny'})
  await assert.rejects(retry,/未授权/)
  assert.equal(await m.authorize(c,action),true)
  m.finish(action.id)
})

test('降权立即停用相关计划，恢复项目权限不会恢复旧工作流的授权',t=>{
  const {manager:m,library,chat:c}=setup(t)
  const step={folder:c.folder,tools:'full',mode:2}
  const projects=require('./workflow-project.cjs')
  library.projectsByMode={2:{folders:[c.folder],projectMeta:{}}}
  const root=path.dirname(c.folder)
  m.setPolicy(c,'full',true)
  projects.check(library,root,step,true)
  library.workflows=[{enabled:true,steps:[step]},{enabled:true,steps:[{...step,tools:'edit'}]}]
  m.setPolicy(c,'read')
  assert.deepEqual(library.workflows.map(t=>t.enabled),[false,true])
  m.setPolicy(c,'full',true)
  assert.throws(()=>projects.check(library,root,step),/撤销/)
  projects.check(library,root,step,true)
  assert.doesNotThrow(()=>projects.check(library,root,step))
})

test('命令会话授权绑定原始命令、参数和项目路径',async t=>{
  const {manager:m,chat:c,events,data}=setup(t)
  const run=(id,command)=>m.authorize(c,{id,name:'bash',input:{command}})
  let first=run('one','echo one')
  m.answer({id:'one',choice:'session'})
  await first;await m.finish('one')
  const count=events.filter(e=>e.type==='approval').length
  await run('same','echo one');await m.finish('same')
  assert.equal(events.filter(e=>e.type==='approval').length,count)
  const second=run('two','echo two')
  assert.equal(events.at(-1).id,'two')
  m.answer({id:'two',choice:'deny'})
  await assert.rejects(second,/未授权/)
  c.folder=data
  const moved=run('moved','echo one')
  assert.equal(events.at(-1).id,'moved')
  m.answer({id:'moved',choice:'deny'})
  await assert.rejects(moved,/未授权/)
})

test('拒绝时将补充要求返回模型，不产生会话授权',async t=>{
  const {manager,chat,events}=setup(t)
  const e={id:'denied',name:'bash',input:{command:'echo test'}}
  const first=manager.authorize(chat,e)
  manager.answer({id:e.id,choice:'deny',feedback:'请先说明计划'})
  await assert.rejects(first,/请先说明计划/)
  const next=manager.authorize(chat,e)
  assert.equal(events.filter(e=>e.type==='approval').length,2)
  manager.answer({id:e.id,choice:'deny'})
  await assert.rejects(next,/未授权/)
})

test('新代码文件仅允许独占创建，重名不覆盖，可从检查点撤销',async t=>{
  const {workbench}=require('./workbench.cjs')
  const {manager:m,chat:c,file}=setup(t)
  const update={op:'write',name:'sample.md',original:null,content:'new'}
  m.setPolicy(c,'read')
  await assert.rejects(workbench(c,m,update),/只读/)
  assert.equal(fs.existsSync(file),false)
  m.setPolicy(c,'ask')
  await workbench(c,m,update)
  const checkpoint=m.list(c)[0].id
  await assert.rejects(workbench(c,m,{...update,content:'collision'}),/外部修改/)
  assert.equal(fs.readFileSync(file,'utf8'),'new')
  m.revert(c,checkpoint)
  assert.equal(fs.existsSync(file),false)
})

test('手动保存落盘失败保留原文并清理临时文件，拒绝路径歧义',async t=>{
  const {workbench}=require('./workbench.cjs')
  const {manager:m,chat:c,file}=setup(t)
  fs.writeFileSync(file,'原始内容')
  m.setPolicy(c,'ask')
  const update={op:'write',name:'sample.md',original:'原始内容',content:'替换'}
  const sync=t.mock.method(fs,'fsyncSync',()=>{throw Error('磁盘已满')})
  await assert.rejects(workbench(c,m,update),/磁盘已满/)
  sync.mock.restore()
  assert.equal(fs.readFileSync(file,'utf8'),'原始内容')
  assert.deepEqual(fs.readdirSync(c.folder),['sample.md'])
  await assert.rejects(workbench(c,m,{op:'view',name:' sample.md'}),/特殊字符/)
})

test('自定义权限按目录校验并继承，默认拒绝命令，失效规则回退只读',async t=>{
  const {manager:m,chat:c,library}=setup(t)
  const rules={directory:'docs',files:'allow',commands:'deny'}
  for(const directory of ['../docs','C:/docs','docs/..','/docs'])assert.throws(()=>m.setPolicy(c,'custom',false,{...rules,directory}))
  m.setPolicy(c,'custom',false,rules)
  const {permissionFor}=require('./changes.cjs')
  assert.deepEqual(permissionFor({folder:c.folder},library.permissions).rules,rules)
  const e={id:'a',name:'write',input:{path:'docs2/a.md',content:'hi'}}
  await assert.rejects(m.authorize(c,e),/自定义/)
  await assert.rejects(m.authorize(c,{...e,name:'bash',input:{command:'echo hi'}},true),/自定义/)
  e.input.path='docs/a.md'
  await m.authorize(c,e)
  m.finish('a')
  delete c.sessionPermission.rules
  assert.equal(permissionFor(c,library.permissions).value,'read')
})
test('替我审批仅放行小幅普通文本编辑，命令及规则文件要求单次确认',async t=>{
  const {manager:m,chat:c,file,events}=setup(t)
  fs.writeFileSync(file,'old')
  m.setPolicy(c,'review')
  const edit={id:'doc',name:'edit',input:{path:file,oldText:'old',newText:'new'}}
  await m.authorize(c,edit);m.finish('doc')
  for(const event of [{...edit,input:{...edit.input,path:'AGENTS.md'}},{id:'cmd',name:'bash',input:{command:'echo hi'}}]){
    const job=m.authorize(c,event)
    assert.equal(events.at(-1).onceOnly,true)
    m.answer({id:event.id,choice:'session'})
    await assert.rejects(job,/未授权/)
  }
})

test('运行中的完全访问步骤不能沿用另一会话降权前的授权',t=>{
  const {manager,library,chat,data}=setup(t)
  const project=require('./workflow-project.cjs')
  manager.setPolicy(chat,'full',true)
  const grant={mode:2,folder:chat.folder,tools:'full'}
  library.projectsByMode={2:{folders:[chat.folder]}}
  project.check(library,data,grant,true)
  project.verifyGrant(library,chat,grant)
  const other={id:'other',mode:2,folder:chat.folder}
  manager.setPolicy(other,'read')
  assert.equal(chat.sessionPermission.crossDirectory,true)
  assert.throws(()=>project.verifyGrant(library,chat,grant),{code:'WORKFLOW_PERMISSION'})
  manager.setPolicy(other,'full',true)
  assert.throws(()=>project.verifyGrant(library,chat,grant),{code:'WORKFLOW_PERMISSION'})
})

test('完全访问步骤只接受最初绑定的项目，拒绝缺失、离线和被同名替换的目录',t=>{
  const {manager,library,chat,data}=setup(t)
  const project=require('./workflow-project.cjs')
  const grant={mode:2,folder:chat.folder,tools:'full'}
  library.projectsByMode={2:{folders:[chat.folder]}}
  manager.setPolicy(chat,'full',true)
  project.check(library,data,grant,true)
  const verify=()=>project.verifyGrant(library,chat,grant)
  const invalid={code:'WORKFLOW_PERMISSION'}
  verify()
  assert.throws(()=>project.verifyGrant(library,chat,{...grant,projectStamp:undefined}),invalid)
  fs.writeFileSync(path.join(chat.folder,'notes.md'),'new')
  verify()
  const original=path.join(data,'original')
  fs.renameSync(chat.folder,original)
  assert.throws(verify,invalid)
  fs.mkdirSync(chat.folder)
  assert.throws(verify,invalid)
  assert.throws(()=>project.check(library,data,grant),/项目已变化/)
})
