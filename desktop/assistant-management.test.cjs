const test=require('node:test')
const assert=require('node:assert/strict')
const {actions,prompt,validate,edit}=require('./assistants.cjs')
const prompts=require('./system-prompts.cjs')

test('助手独立选择继承聊天提示词，旧助手保持原行为，角色和聊天可分别关闭',()=>{
  const a={...validate({name:'分析',text:'角色',allowOverride:true}),id:'a'}
  const l={assistants:[a]},c={mode:0,assistantId:'a'}
  assert.equal(prompt(l,c,'聊天'),'角色')
  a.includeChat=true
  assert.equal(prompt(l,c,'聊天'),'聊天\n\n角色')
  c.assistantPrompt='局部'
  assert.equal(prompt(l,c,''),'局部')
  a.enabled=false
  assert.equal(prompt(l,c,'聊天'),'聊天')
  assert.equal(prompt(l,{...c,mode:2},null),null)
  const entries=structuredClone(prompts.defaults)
  entries[1].extra='补充'
  entries[2].extra='另一个补充'
  assert.equal(prompts.resolve(prompts.validate(entries),1),entries[1].text+'\n\n补充')
  assert.equal(prompts.resolve(prompts.validate(entries),2),null)
  entries[1].enabled=false
  assert.equal(prompts.resolve(entries,1),'')
})
test('跨组拖动保留角色，旧窗口操作被拒绝，保存失败恢复原顺序及版本',()=>{
  const library={assistants:[]},noop=()=>{}
  const id=edit(library,noop,{name:'甲',group:'收藏',text:'A'})
  const target=edit(library,noop,{name:'乙',group:'工作'})
  let fail=false
  const {organizeAssistants:change}=actions({library,changed:noop,save(){if(fail)throw Error('写入失败')}})
  const versions=()=>library.assistants.map(a=>a.revision)
  const order=versions()
  change({order,op:'move',id,target})
  assert.equal(library.assistants[1].text,'A')
  assert.equal(library.assistants[1].group,'工作')
  assert.throws(()=>change({order,op:'pin',id}),/已变化/)
  const before=structuredClone(library.assistants)
  fail=true
  assert.throws(()=>change({order:versions(),op:'pin',id}),/写入失败/)
  assert.deepEqual(library.assistants,before)
  fail=false
  change({order:versions(),op:'group',group:'工作',name:''})
  assert.ok(library.assistants.every(a=>!a.group))
})

test('分享不带模型、密钥或关联数据，迁移保留偏好，重名不覆盖',async()=>{
  const {packageRows}=require('./assistants.cjs')
  const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-assistant-'))
  try{
    const library={assistants:[]},noop=()=>{}
    const raw={name:'测试',description:'简介',text:'角色说明',pinned:true,group:'工作',includeChat:true,model:{id:'a',provider:'b'},apiKey:'never',memory:['never'],headers:{x:'never'}}
    assert.deepEqual(packageRows([raw],'share'),[{name:'测试',description:'简介',text:'角色说明',avatar:''}])
    assert.ok(!JSON.stringify(packageRows([raw],'migration')).includes('never'))
    const id=edit(library,noop,raw)
    let file
    const ctx={library,pick:(kind,name)=>kind==='assistant'?file:path.join(dir,name),changed:noop,save:noop}
    const action=actions(ctx)
    await assert.rejects(action.writeAssistantPack({kind:'share',ids:[id],revisions:['old']}),/已更新/)
    file=path.join(dir,await action.writeAssistantPack({kind:'migration',ids:[id],revisions:[library.assistants[0].revision]}))
    const [{entry,missing}]=await action.readAssistantPack()
    assert.ok(missing&&entry.pinned&&entry.includeChat)
    assert.throws(()=>action.addAssistantPack([entry]),/同名/)
    const target={assistants:[]}
    actions({...ctx,library:target}).addAssistantPack([entry])
    assert.equal(target.assistants[0].model,null)
    assert.notEqual(target.assistants[0].id,id)
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
})

test('按单项使用会话、助手、模式偏好并遵守当前模型能力',()=>{
  const {generation,sampling}=require('./assistants.cjs')
  const l={assistants:[{id:'a',sampling:{temperature:1,topP:0.8}}]}
  const c={assistantId:'a',mode:0,sessionSampling:{topP:0,headers:{forbidden:true}}}
  const prefs={advanced:true,output:3000,temperature:0.1}
  assert.deepEqual(generation(l,c,prefs,{maxTokens:2000},{sampling:true}),{temperature:1,topP:0,output:2000})
  assert.deepEqual(generation(l,c,prefs,{},{sampling:false}),{output:3000})
  assert.deepEqual(generation(l,{...c,mode:1},prefs,{},{sampling:true}),{temperature:0.1,output:3000})
  assert.throws(()=>sampling({output:-1}),/范围/)
  assert.throws(()=>sampling({topP:1.1}),/范围/)
  assert.equal(l.assistants[0].sampling.topP,0.8)
})

test('无会话助手可以恢复，保留配置并处理重名、并发操作及写入失败',()=>{
  const library={assistants:[],chats:[],trash:[]},noop=()=>{}
  const api=actions({library,save:noop,changed:noop})
  const id=edit(library,noop,{name:'旧名',text:'保留角色',group:'写作'})
  const entry=library.assistants[0]
  library.workflows=[{steps:[{assistantId:id}]}]
  assert.throws(()=>api.saveAssistant({entry,remove:true}),/工作流/)
  library.workflows=[]
  api.saveAssistant({entry,remove:true})
  const deleted=library.assistants[0]
  assert.ok(deleted.deleted&&deleted.deletedAt)
  assert.equal(prompt(library,{mode:0,assistantId:id},''),'保留角色')
  edit(library,noop,{name:'旧名'})
  assert.throws(()=>api.restoreAssistant(deleted),/已存在/)
  const retry={id,revision:deleted.revision,name:'新名'}
  const bad=actions({library,save(){throw Error('磁盘写入失败')},changed:noop})
  assert.throws(()=>bad.restoreAssistant(retry),/写入失败/)
  assert.equal(library.assistants[0],deleted)
  assert.equal(api.restoreAssistant(retry),id)
  assert.equal(api.assistant(id).group,'写作')
  assert.equal(api.assistant(id).name,'新名')
  assert.throws(()=>api.restoreAssistant(retry),/其他窗口/)
})

test('助手副本区分不关联、共享和独立资料，写入失败回滚',()=>{
  const library={}
  const id=edit(library,()=>{},{name:'阅读',pinned:true,includeChat:true,text:'原始提示',sampling:{temperature:0.3}})
  const entry=library.assistants[0]
  library.knowledgeBases=[{id:'a',name:'笔记',links:['assistant:'+id,'mode:1']},{id:'b',name:'其他',links:['mode:0']}]
  library.notes=[{id:'d',doc:true,body:'原文',scope:'kb:a',revisions:[{body:'旧文'}]}]
  let fail=false
  const api=actions({library,save(){if(fail)throw Error('磁盘')},changed(){}})
  const first=api.copyAssistant({entry})
  assert.equal(library.knowledgeBases[0].links.includes('assistant:'+first),false)
  const shared=api.copyAssistant({entry,bases:'share'})
  assert.ok(library.knowledgeBases[0].links.includes('assistant:'+shared))
  assert.deepEqual(library.knowledgeBases[1].links,['mode:0'])
  const copy=api.copyAssistant({entry,bases:'clone'})
  assert.equal(!!api.assistant(copy).pinned,false)
  assert.deepEqual(api.assistant(copy).sampling,entry.sampling)
  assert.equal(api.assistant(copy).includeChat,true)
  const base=library.knowledgeBases[2]
  assert.deepEqual(base.links,['assistant:'+copy])
  assert.equal(library.notes[1].scope,'kb:'+base.id)
  assert.notEqual(library.notes[1].id,'d')
  library.notes[1].revisions[0].body='副本'
  assert.equal(library.notes[0].revisions[0].body,'旧文')
  const before=structuredClone(library)
  fail=true
  assert.throws(()=>api.copyAssistant({entry,bases:'clone'}),/磁盘/)
  assert.throws(()=>api.copyAssistant({entry:{...entry,revision:'stale'}}),/重新打开/)
  assert.deepEqual(library,before)
})

test('助手转交保留分支与原角色记录，不移交覆盖提示词，恢复助手不逆转',async()=>{
  const library={chats:[],trash:[]},noop=()=>{}
  const id=edit(library,noop,{name:'甲'}),target=edit(library,noop,{name:'乙'})
  const api=actions({library,save:noop,changed:noop,guardSessions:noop,forgetSession:noop})
  library.chats.push({id:'one',assistantId:id,mode:0,assistantPrompt:'仅限甲'})
  const stale=api.assistantRemovalPlan(id)
  library.chats.push({id:'two',assistantId:id,mode:0,parentChat:'one'})
  library.cuSessions={one:true,two:true,other:true}
  library.cuPoints={one:[1],other:[2]}
  const args={id,action:'transfer',target,targetRevision:api.assistant(target).revision}
  await assert.rejects(api.removeAssistantSessions({...stale,...args}),/重新确认/)
  await api.removeAssistantSessions({...api.assistantRemovalPlan(id),...args})
  assert.deepEqual(library.cuSessions,{other:true})
  assert.deepEqual(library.cuPoints,{other:[2]})
  assert.equal(library.chats[1].parentChat,'one')
  assert.equal(library.chats[0].assistantPrompt,undefined)
  assert.equal(library.chats[0].assistantHistory[0].name,'甲')
  api.restoreAssistant({id,revision:library.assistants[0].revision})
  assert.ok(library.chats.every(c=>c.assistantId===target))
})
test('助手与关联会话回收及恢复按删除批次隔离，保存失败回滚',async()=>{
  const library={chats:[],trash:[{id:'other'}]},noop=()=>{}
  const id=edit(library,noop,{name:'甲'})
  library.chats.push({id:'one',assistantId:id,mode:0},{id:'two',assistantId:id,mode:0},{id:'three',mode:2})
  let fail=true
  const api=actions({library,save(){if(fail)throw Error('写入失败')},changed:noop,guardSessions:noop,forgetSession:noop})
  const plan={...api.assistantRemovalPlan(id),id,action:'trash'},before=structuredClone(library)
  await assert.rejects(api.removeAssistantSessions(plan),/写入失败/)
  assert.deepEqual(library,before)
  fail=false
  await api.removeAssistantSessions(plan)
  assert.equal(library.trash.length,3)
  assert.equal(library.chats.length,1)
  const restore={id,revision:library.assistants[0].revision,withSessions:true,expected:2}
  assert.throws(()=>api.restoreAssistant({...restore,expected:1}),/已变化/)
  fail=true
  assert.throws(()=>api.restoreAssistant(restore),/写入失败/)
  assert.equal(library.chats.length,1)
  assert.ok(library.assistants[0].deleted)
  fail=false
  api.restoreAssistant(restore)
  assert.equal(library.chats.length,3)
  assert.deepEqual(library.trash,[{id:'other'}])
})
