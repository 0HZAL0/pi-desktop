const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {randomUUID}=require('node:crypto')
const createTrash=require('./trash.cjs')
const {initProjects}=require('./projects.cjs')
const day=86400000

test('legacy projects migrate once by active, archived and deleted chat ownership',()=>{
  const library={folders:['root','empty','review','shared','code','removedChat'],
    projectMeta:{shared:{title:'旧项目',pinnedAt:12,folded:true}},
    chats:[{folder:'review',mode:1,archivedAt:1},{folder:'shared'},{folder:'shared',mode:2}],
    lastWorkspace:{folder:'code',mode:2},
    trash:[{kind:'chat',folder:'removedChat',chats:[{mode:1,folder:'removedChat'}]}]}
  initProjects(library,'root')
  const [chat,review,code]=library.projectsByMode
  assert.deepEqual(chat.folders,['root','empty','shared'])
  assert.deepEqual(review.folders,['root','review','removedChat'])
  assert.deepEqual(code.folders,['root','shared','code'])
  assert.equal(code.lastFolder,'code')
  assert.equal(review.lastFolder,'root')
  code.projectMeta.shared.title='编程'
  assert.deepEqual(chat.projectMeta.shared,{title:'旧项目',pinnedAt:12,folded:true})
  chat.folders.splice(1,1)
  const reloaded=JSON.parse(JSON.stringify(library))
  initProjects(reloaded,'root')
  assert.deepEqual(reloaded.projectsByMode,library.projectsByMode)
})

test('same-folder removal, restore and rollback preserve other modes',t=>{
  const {library,trash,folder,chats}=fixture(t,[1,2,0])
  const [,review,code]=library.projectsByMode
  review.projectMeta[folder]={title:'查阅',folded:true}
  code.projectMeta[folder]={title:'编程',pinnedAt:10}
  trash.remove({kind:'project',key:folder},1)
  const id=trash.list(1)[0].id
  assert.equal(trash.list(2).length,0)
  assert.throws(()=>trash.restore(id,2))
  assert.equal(library.projectsByMode[2],code)
  trash.restore(id,1)
  assert.deepEqual(library.projectsByMode[1].projectMeta[folder],review.projectMeta[folder])
  assert.deepEqual(library.chats,chats)
  const before=structuredClone(library)
  const failing=createTrash({library,root:review.folders[0],save(){throw Error('write failed')}})
  assert.throws(()=>failing.remove({kind:'project',key:folder},2),/write failed/)
  assert.deepEqual(library,before)
})

function fixture(t,modes=[0,0,0]){
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'pi-trash-test-'))
  t.after(()=>fs.rmSync(data,{recursive:true,force:true}))
  const root=path.join(data,'default'),folder=path.join(data,'project')
  fs.mkdirSync(folder)
  const source=path.join(folder,'project.txt')
  fs.writeFileSync(source,'original')
  const chats=[folder,folder,root].map((folder,i)=>({folder,id:randomUUID(),mode:modes[i]}))
  const files=chats.map(c=>{
    const dir=path.join(data,'sessions',c.id)
    fs.mkdirSync(dir,{recursive:true})
    const file=path.join(dir,'history.jsonl')
    fs.writeFileSync(file,'{}')
    return file
  })
  const library={folders:[root,folder],chats,lastWorkspace:{folder,mode:2}}
  const index=path.join(data,'library.json')
  const store=lib=>{
    initProjects(lib,root)
    return createTrash({data,root,library:lib,save:()=>fs.writeFileSync(index,JSON.stringify(lib))})
  }
  return {library,folder,source,files,chats,trash:store(library),restart:()=>store(JSON.parse(fs.readFileSync(index)))}
}
test('linked notes require one proven source and an unchanged revision on both actions',t=>{
  const {library,trash,chats}=fixture(t)
  const key=chats[0].id,origin={chat:key,source:'u',change:'add'}
  const note={scope:'global',title:'偏好',body:'靠窗',origin,id:'one'}
  library.notes=[note,{...note,id:'many',title:'其他',body:'多来源',revisions:[{origin:{...origin,chat:'else'}}]},
    {...note,id:'unknown',title:'历史',body:'未知',revisions:[{}]}]
  const memories=trash.linked(key,0)
  assert.deepEqual(memories.map(t=>t.id),['one'])
  note.body='过道'
  assert.throws(()=>trash.remove({kind:'chat',key,memories}),/变化/)
  assert.equal(library.trash.length,0)
  trash.remove({kind:'chat',key,memories:trash.linked(key,0)})
  assert.ok(library.notes[0].deletedAt)
  const id=library.trash[0].id
  const rows=trash.linked(id,0,true)
  assert.equal(rows.length,1)
  library.notes.push({...note,id:'copy'})
  assert.equal(trash.linked(id,0,true)[0].conflict,true)
  assert.throws(()=>trash.restore(id,0,rows),/冲突/)
  library.notes.pop()
  trash.restore(id,0,rows)
  assert.equal(library.notes[0].deletedAt,undefined)
  trash.remove({kind:'chat',key})
  assert.equal(library.notes[0].deletedAt,undefined)
})
test('retention preview checks concurrent expiry, type precedence, global and legacy exclusions',t=>{
  const {trash,library,chats}=fixture(t)
  const old=Date.now()-3*day
  library.assistants=[{id:'deleted',deleted:true,deletedAt:old},{id:'active'}]
  library.notes=['global','mode:0','assistant:a','project:2:here','mode:1'].map(scope=>({scope,id:scope,deletedAt:old}))
  trash.retention(1)
  assert.equal(library.notes.length,5)
  assert.equal(library.assistants.length,2)
  trash.remove({kind:'chat',key:chats[0].id})
  library.trash[0].deletedAt=old
  const settings={general:1,modes:[1,null,7],types:{chat:0,project:30,assistant:null,memory:null}}
  const plan=trash.configure({settings})
  assert.deepEqual(plan.counts,[0,0,1,4])
  assert.equal(library.notes.length,5)
  library.notes[0].deletedAt=Date.now()
  assert.throws(()=>trash.configure({settings,confirm:plan.stamp}),/变化/)
  trash.configure({settings,confirm:trash.configure({settings}).stamp})
  assert.deepEqual(library.notes.map(t=>t.scope),['global','project:2:here'])
  assert.equal(library.assistants.length,1)
  assert.equal(library.trash.length,1)
  assert.equal(trash.period(1,'project'),30)
  assert.equal(trash.period(1),1)
  assert.throws(()=>trash.configure({settings:{...settings,general:-1}}))
})
for(const days of [1,7,30]){
  test('project expiration after '+days+' days across restart',t=>{
    const {trash,library,folder,source,files,restart}=fixture(t)
    trash.retention(days)
    trash.remove({kind:'project',key:folder})
    assert.equal(library.chats.length,1)
    const cutoff=library.trash[0].deletedAt+days*day
    const next=restart()
    assert.equal(next.expire(cutoff-1),false)
    assert.ok(files.every(f=>fs.existsSync(f)))
    assert.equal(next.expire(cutoff),true)
    assert.deepEqual(files.map(f=>fs.existsSync(f)),[false,false,true])
    assert.equal(fs.readFileSync(source,'utf8'),'original')
    assert.equal(restart().expire(cutoff),false)
  })
}
test('scheduled cleanup only expires the configured mode in a shared project',t=>{
  const {trash,library,chats,files,folder,restart}=fixture(t,[1,2,0])
  trash.remove({kind:'project',key:folder},1)
  assert.deepEqual(library.chats,[chats[1],chats[2]])
  assert.equal(library.lastWorkspace.folder,folder)
  assert.ok(!library.projectsByMode[1].folders.includes(folder))
  assert.ok(library.projectsByMode[2].folders.includes(folder))
  trash.remove({kind:'project',key:folder},2)
  trash.retention(1,1)
  const next=restart()
  assert.equal(next.period(2),0)
  assert.ok(next.expire(library.trash[0].deletedAt+day))
  assert.equal(next.list(2)[0].chats[0].id,chats[1].id)
  assert.deepEqual(files.map(f=>fs.existsSync(f)),[false,true,true])
})
test('mixed project trash keeps other modes intact on restore and purge',t=>{
  const {trash,library,chats,files,folder}=fixture(t,[1,2,0])
  // Simulate an old shared project that was removed before upgrading.
  library.chats=[chats[2]]
  for(const g of library.projectsByMode)g.folders=g.folders.filter(f=>f!==folder)
  library.trash=[{id:randomUUID(),kind:'project',folder,chats:chats.slice(0,2),deletedAt:Date.now()}]
  const id=library.trash[0].id
  assert.deepEqual(trash.list(0),[])
  assert.deepEqual(trash.list(1)[0].chats,[chats[0]])
  assert.equal(trash.purge([id],0),false)
  trash.restore(id,1)
  assert.ok(library.projectsByMode[1].folders.includes(folder))
  assert.ok(!library.projectsByMode[2].folders.includes(folder))
  assert.deepEqual(trash.list(2)[0].chats,[chats[1]])
  trash.purge([id],2)
  assert.deepEqual(files.map(f=>fs.existsSync(f)),[true,false,true])
})
test('disabled retention, independent restore and permanent deletion',t=>{
  const {trash,library,chats,files,folder,source}=fixture(t)
  assert.throws(()=>trash.retention(2))
  trash.remove({kind:'chat',key:chats[0].id})
  const single=library.trash[0].id
  trash.remove({kind:'project',key:folder})
  assert.equal(trash.expire(Date.now()+365*day),false)
  trash.restore(library.trash[0].id)
  assert.deepEqual(library.chats,chats.slice(1))
  assert.ok(library.projectsByMode[0].folders.includes(folder))
  trash.purge([single])
  assert.deepEqual(files.map(f=>fs.existsSync(f)),[false,true,true])
  assert.equal(fs.readFileSync(source,'utf8'),'original')
})

test('project confirmation checks the current mode, chat set and archive count before removal',t=>{
  const {trash,chats,library,folder,source}=fixture(t,[1,2,0])
  chats[0].archivedAt=123
  const expected={mode:1,ids:[chats[0].id],archived:1}
  const item={kind:'project',key:folder,expected}
  for(const patch of [{mode:2},{ids:[]},{ids:['other']},{archived:0}]){
    assert.throws(()=>trash.remove({...item,expected:{...expected,...patch}},1),/已变化/)
    assert.equal(trash.list(1).length,0)
  }
  trash.remove(item,1)
  assert.equal(trash.list(1)[0].chats[0].archivedAt,123)
  assert.ok(library.chats.includes(chats[1]))
  trash.restore(trash.list(1)[0].id,1)
  assert.equal(library.chats.length,3)
  assert.equal(fs.readFileSync(source,'utf8'),'original')
})

test('清空会话回收站不会清空独立的助手回收站',t=>{
  const {trash,library,chats}=fixture(t)
  const assistant={id:randomUUID(),name:'已删除角色',deleted:true,deletedAt:Date.now()}
  library.assistants=[assistant]
  chats[0].assistantId=assistant.id
  trash.remove({kind:'chat',key:chats[0].id})
  trash.purge([library.trash[0].id])
  assert.deepEqual(library.assistants,[assistant])
})

test('保留项目历史时隔离模式、保留分支和归档，过期清理不会触及项目',t=>{
  const {library,trash,chats,folder,files}=fixture(t,[2,2,1])
  chats[1].parentChat=chats[0].id
  chats[1].archivedAt=Date.now()
  const expected={mode:2,ids:chats.slice(0,2).map(c=>c.id),archived:1}
  const item={kind:'project',key:folder,keepHistory:true,expected}
  assert.throws(()=>trash.remove({...item,expected:null},2))
  library.workflows=[{steps:[{mode:2,folder}]}]
  assert.throws(()=>trash.remove(item,2),/工作流/)
  library.workflows=[]
  trash.remove(item,2)
  assert.equal(library.projectsByMode[2].projectMeta[folder].unlinked,folder)
  assert.ok(!library.projectsByMode[1].projectMeta[folder]?.unlinked)
  assert.equal(library.trash.length,0)
  trash.retention(1)
  trash.expire(Date.now()+30*day)
  assert.deepEqual(library.chats,chats)
  assert.equal(library.chats[1].parentChat,chats[0].id)
  assert.ok(files.every(f=>fs.existsSync(f)))
})
