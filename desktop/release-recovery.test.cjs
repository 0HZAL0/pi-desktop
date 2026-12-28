const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const work=require('./backup-work.cjs'),settings=require('./backup-settings.cjs')
const trash=require('./trash.cjs'),{journal,empty}=require('./queue.cjs')
test('迁移与局部导入保留类型例外，不改变其他模式继承',async t=>{
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'pi-retention-'))
  t.after(()=>fs.rmSync(data,{recursive:true,force:true}))
  const dep={status:()=>({aliases:[]}),importSettings(){}}
  const ctx=extra=>({data,toneFile:path.join(data,'tone'),catalog:dep,updater:dep,save(){},
    library:{projectsByMode:[0,1,2].map(()=>({folders:[]})),...extra}})
  const payload=await settings.snapshot(ctx({retention:1,retentionByMode:{0:1},retentionTypes:{chat:0}}),{})
  for(const modes of [[0],[0,1,2]])for(const overwrite of [true,false]){
    const dest=ctx({retention:7})
    const commit=await settings.prepare(dest,{...payload,migrationModes:modes},{includeSettings:true,overwrite})
    commit()
    const bin=trash(dest)
    assert.equal(bin.period(0,'chat'),0)
    assert.equal(bin.rules().modes[2],null)
    if(modes.length===1)assert.equal(bin.period(2,'chat'),7)
  }
})
test('局部迁移隔离提示词、扩展、文档、记忆及工作流',()=>{
  const scope='project:2:code'
  const systemPrompts=structuredClone(require('./system-prompts.cjs').defaults)
  systemPrompts[2].extra='private'
  const raw={resources:{'mode:2':{secret:'private'}},notes:[{scope},{scope:'kb:a',doc:true}],
    knowledgeBases:[{id:'a',links:[scope]}],workflows:[{steps:[{mode:2,folder:'code'}]}],systemPrompts}
  const result=work.select(raw,{},undefined,[0])
  assert.equal(result.notes.length+result.workflows.length+result.knowledgeBases.length,0)
  assert.doesNotMatch(JSON.stringify(result),/private/)
})
test('模板覆盖不改知识库更新和清理规则',()=>{
  const db={documentSources:[{auto:true,includeNew:true}],documentPolicies:{other:7}}
  const before=structuredClone(db)
  work.prepare({library:{}},db,{notes:[],workflows:[],resources:{},generation:{},templates:[]},{overwrite:true})
  assert.deepEqual(db.documentSources,before.documentSources)
  assert.deepEqual(db.documentPolicies,before.documentPolicies)
})
test('队列暂停应答丢失或队头已消费时持久保留且不重复',async()=>{
  for(const rpc of [async()=>{throw Error('lost')},async()=>({steering:[],followUp:['b']})]){
    const j=journal({},()=>{},()=>true),q={steering:[],followUp:['a','b']}
    j.update('a',q)
    await assert.rejects(j.replace('a',q,empty(),rpc,null,'pause'))
    assert.deepEqual(j.saved('a'),q)
  }
})
test('恢复交接持久化，旧令牌不能重发',async()=>{
  const j=journal({},()=>{},()=>true),q={steering:[],followUp:['a','b']}
  j.claim('x',q.followUp,'claim')
  let count=0
  await j.replace('x',empty(),q,async()=>{count++},'followUp',null,'claim')
  assert.equal(count,2)
  await assert.rejects(j.replace('x',empty(),q,async()=>{count++},'followUp',null,'claim'))
  assert.equal(count,2)
  assert.deepEqual(j.saved('x'),q)
})
test('编号决策按用户更正更新',()=>{
  const branch=['决策[05.1] A','05.1改为选b，05.2选b'].map((content,i)=>({entryId:'u'+i,role:'user',content}))
  const {markers}=require('./context-notes.cjs').inspect({},branch)
  assert.deepEqual(markers.map(t=>[t.key,t.choice,t.entry]),[['05.1','B','u1'],['05.2','B','u1']])
})
test('外部只读授权不得向模型暴露操作',()=>{
  const payload={tools:[{name:'browser_use',parameters:{properties:{action:{enum:['observe','external_read','external_tabs','external_action']}}}}]}
  require('./browser/tool.cjs').scopeTools(payload,1,false,'external-read')
  assert.deepEqual(payload.tools[0].parameters.properties.action.enum,['external_read','external_tabs'])
})

test('全局回收记忆在未导入设置时也受保护，确认后才按本机期限清理',()=>{
  const library={retention:1,retentionTypes:{memory:1},notes:[],chats:[],trash:[]}
  const n={id:require('node:crypto').randomUUID(),body:'example',title:'sample',scope:'global',deletedAt:1}
  work.prepare({library},library,{notes:[n],workflows:[],resources:{},generation:{}},{overwrite:true})
  const bin=trash({library,save(){}})
  assert.equal(bin.rules().protectedCount,1)
  assert.equal(bin.expire(),false)
  assert.equal(library.notes.length,1)
  const rules=bin.rules()
  delete rules.protectedCount
  const review=bin.configure({settings:rules})
  assert.equal(review.counts.at(-1),1)
  bin.configure({settings:rules,confirm:review.stamp})
  assert.equal(library.notes.length,0)
})
test('两个窗口同时追加暂停消息，旧窗口不能覆盖刚写入的新消息',async()=>{
  const vm=require('node:vm'),script=fs.readFileSync(path.join(__dirname,'inline-queue.js'),'utf8')
  let value='["one"]'
  const errors=[]
  const node=()=>({append(){},replaceChildren(){},before(){},dataset:{}})
  function window(){
    const w={addEventListener(){}}
    vm.runInNewContext(script,{window:w,el:node,by:node,icon:node,button:node,chat:{id:'x'},input:{},busy:false,
      navigator:{locks:{request:async(k,fn)=>fn()}},attachmentUI:{searchChoice:()=>({}),consumeSearch(){}},
      uxRules:{queueText:t=>t,queueChoice:text=>({text})},fail:e=>errors.push(e.message),
      localStorage:{getItem:()=>value,setItem:(k,v)=>value=v}})
    w.inlineQueue.render()
    return w.inlineQueue
  }
  const a=window(),b=window()
  await a.send('extra','followUp')
  await b.send('stale','followUp')
  assert.deepEqual(JSON.parse(value),['one','extra'])
  assert.match(errors[0],/其他窗口/)
})
test('助手转交清除本会话技能、MCP 和插件覆盖，保留其他会话',async()=>{
  const {edit,actions}=require('./assistants.cjs'),scopes=require('./extension-scopes.cjs')
  const library={chats:[],trash:[]},noop=()=>{}
  const id=edit(library,noop,{name:'甲'}),target=edit(library,noop,{name:'乙'})
  const api=actions({library,save:noop,changed:noop,guardSessions:noop,forgetSession:noop})
  library.chats.push({id:'one',assistantId:id,mode:0})
  const scopeRules={'chat:one':true,'chat:two':true}
  library.resources={['assistant:'+id]:{skills:[{id:'x',on:true,scopeRules}],mcp:[{id:'z',on:true,scopeRules}]}}
  library.pluginScopes={p:scopeRules}
  await api.removeAssistantSessions({...api.assistantRemovalPlan(id),id,action:'transfer',target,targetRevision:api.assistant(target).revision})
  const [chat]=library.chats
  assert.equal(chat.assistantId,target)
  assert.equal(scopes.catalog(library,chat,'skills').length+scopes.catalog(library,chat,'mcp').length,0)
  assert.deepEqual(library.pluginScopes.p,{'chat:two':true})
})

test('只从当前搜索工具调用提取来源片段，忽略普通回答与其他工具',()=>{
  const {excerpts}=require('./web-search.cjs')
  const msg={role:'toolResult',toolCallId:'q',content:'手册\nhttps://example.org/page\nBing · 片段'}
  assert.deepEqual(excerpts([msg]),[])
  const question={role:'assistant',content:[{type:'toolCall',id:'q',name:'desktop_resource',arguments:{operation:'search'}}]}
  assert.deepEqual(excerpts([question,msg]),[['https://example.org/page','Bing · 片段']])
})
test('导出完整预览隐藏路径，原件必须由用户单独补充',()=>{
  const question='文本'.repeat(380)+' SECRET',name='readme.txt'
  const {message,attachmentLayout}=require('./ux-rules.js').compose(question,[{name,body:'正文',path:'C:\\private\\readme.txt',offset:0}])
  const records=require('./attachment-record.cjs'),{produce}=require('./reading-export.cjs')
  const entries=[{id:'a',type:'custom',customType:records.type,data:records.prepare(message,[],attachmentLayout)},
    {id:'b',parentId:'a',message:{role:'user',content:message}}]
  const data={chats:[{id:'x',entries}]},opts={format:'zip',attachments:true}
  const {rows:[row],stamp}=produce(data,opts,true)
  assert.match(row.preview,/SECRET/)
  assert.doesNotMatch(row.preview,/private/)
  const bytes=Buffer.from('original')
  const files=require('fflate').unzipSync(produce(data,{...opts,stamp,selected:[row.key],originalFiles:{[row.key]:[{name,bytes}]}}))
  assert.deepEqual(Buffer.from(files['attachments/1/1.txt']),bytes)
})
