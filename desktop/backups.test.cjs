const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {randomUUID}=require('node:crypto')
const {createBackups}=require('./backups.cjs')
const {pack,unpack,readable}=require('./backup-format.cjs')
test('reading exports label each reply using its own model',()=>{
  const entries=['google/gemini-4-neon','gpt-5.4',undefined].map(model=>({message:{role:'assistant',model,content:'hello'}}))
  for(const format of ['html','md','txt']){
    const output=readable({chats:[{title:'test',entries}]},format)
    assert.match(output,/Gemini.*GPT.*助手/s)
  }
})
const {createProviders}=require('./providers.cjs')
const chats=require('./backup-chats.cjs')
const messageBranch=require('./message-branch.cjs')
test('message branches keep only the chosen path, images and complete tool calls',()=>{
  const image={type:'image',mimeType:'image/png',data:'YQ=='}
  const row=(id,parentId,role,content,extra)=>({type:'message',id,parentId,message:{role,content,timestamp:id,...extra}})
  const entries=[{type:'session'},row(1,null,'user',[{type:'text',text:'first'},image]),
    row(2,1,'assistant','discarded'),
    row(3,1,'assistant',[{type:'text',text:'checking'},{type:'toolCall',id:'tool'}]),
    row(4,3,'toolResult','result',{toolCallId:'tool'}),row(5,4,'assistant','answer'),
    row(6,5,'user','next'),row(7,6,'assistant','more')]
  const request=(role,timestamp,action,text)=>messageBranch(entries,{role,timestamp,action,text})
  const edit=request('user',1,'edit','changed')
  assert.deepEqual(edit.replay,{message:'changed',images:[image]})
  assert.equal(edit.entries.length,1)
  assert.deepEqual(request('assistant',5,'retry').replay,{message:'first',images:[image]})
  assert.deepEqual(request('assistant',7,'retry').entries.slice(1).map(e=>e.id),[1,3,4,5])
  assert.deepEqual(request('assistant',3,'branch').entries.slice(1).map(e=>e.id),[1,3,4])
  assert.throws(()=>request('assistant',2,'branch'))
  assert.equal(request('assistant',5,'edit','revised').entries.at(-1).message.content[0].text,'revised')
  assert.equal(entries[5].message.content,'answer')
})
const storage={
  encryptStringAsync:async s=>Buffer.from(s),decryptStringAsync:async b=>({result:b.toString()}),
  isAsyncEncryptionAvailable:async()=>true
}
const password='not-a-real-password'
const provider={name:'服务',url:'https://example.org',protocol:'gpt',key:'old-key',models:['demo']}
const all={format:'pichat',scope:'all',modes:[0,1,2],archived:true,trash:true,attachments:true}
function create(t){
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'pi-backup-'))
  t.after(()=>fs.rmSync(data,{recursive:true,force:true}))
  const root=path.join(data,'workspace')
  fs.mkdirSync(root)
  const library={projectsByMode:[0,1,2].map(()=>({folders:[root],lastFolder:root,projectMeta:{}})),chats:[],trash:[]}
  const ctx={data,root,library,storage,providers:createProviders(data,storage),toneFile:path.join(data,'audio'),
    catalog:{status:()=>({auto:true,aliases:[]}),importSettings(){}},updater:{status:()=>({autoCheck:true,autoUpdate:false,intervalDays:0}),importSettings(){}},
    busy:()=>false,version:'1.2.0',pick:async()=>data,save(){},changed(){},progress(){}}
  const service=createBackups(ctx),win={isDestroyed:()=>false}
  const op=(kind,action,args)=>service.handle(win,{...args,kind,op:action})
  const config=(action,args)=>op('config',action,args)
  const chat=(action,args)=>op('chat',action,args)
  return {...ctx,ctx,config,chat}
}
function add({library,root,data},folder=root,mode=0){
  const c={id:randomUUID(),mode,title:'测试',folder,pinnedAt:1,selectedModel:{provider:'demo',id:'x'}}
  const g=library.projectsByMode[mode]
  if(!g.folders.includes(folder))g.folders.push(folder)
  library.chats.push(c)
  const dir=path.join(data,'sessions',c.id)
  fs.mkdirSync(dir,{recursive:true})
  const entries=[{type:'session',version:3,timestamp:new Date().toISOString()},
    {type:'custom',id:'c1234567',parentId:null,customType:require('./attachment-record.cjs').type,
      data:require('./attachment-record.cjs').prepare('Hello\n\n附件 a.txt\nsecret',[{}],require('./ux-rules.js').layout('Hello',[{name:'a.txt',body:'secret'},{name:'test.png',image:{}}]))},
    {type:'message',id:'a1234567',parentId:'c1234567',message:{role:'user',content:[{type:'text',text:'Hello\n\n附件 a.txt\nsecret'},{type:'image',mimeType:'image/png',data:'YQ=='}],timestamp:1}},
    {type:'message',id:'b1234567',parentId:'a1234567',message:{role:'assistant',content:[{type:'text',text:'**reply** <script>alert(1)</script>'}],timestamp:2}}]
  fs.writeFileSync(path.join(dir,'session.jsonl'),chats.writeSession(entries,folder))
  return c
}
test('migration pair restores project notes, concurrency, workflow settings, bookmarks and reading position',async t=>{
  const src=create(t),dest=create(t)
  const f=path.join(src.root,'project'),c=add(src,f,2)
  src.library.notes=[{scope:'project:2:'+f,id:randomUUID(),title:'note',body:'local-only-text',on:true}]
  src.library.concurrency=5
  src.library.workflows=[{id:randomUUID(),name:'task',enabled:true,budget:1,currency:'USD',steps:[{message:'run',model:{id:'m',provider:'x'}}]}]
  const reading={['marks.'+c.id]:JSON.stringify({answer:'tag'}),['position.'+c.id]:'53'}
  await assert.rejects(src.config('bundle',{password:'short'}))
  const {file}=await src.config('bundle',{password,reading})
  for(const [run,ext] of [[dest.chat,'pichat'],[dest.config,'piconfig']]){
    const bytes=fs.readFileSync(path.join(file,'Pi.'+ext))
    assert.equal(bytes[5],1)
    assert.ok(!bytes.includes('local-only-text'))
    const {token}=await run('preview',{bytes,password})
    const result=await run('apply',{token,policy:'overwrite',includeSettings:true,includeWork:true})
    if(ext==='pichat')assert.deepEqual(result.reading,reading)
  }
  assert.equal(dest.library.notes[0].scope,'project:2:'+dest.library.chats[0].folder)
  assert.equal(dest.library.workflows[0].enabled,false)
  assert.equal(dest.library.concurrency,5)
})
const presets=require('./assistants.cjs')
test('chat-only migration preserves offline transcripts, rollback, branches and mixed trash',async t=>{
  const ctx=create(t),{library:l,root,data}=ctx,folder=path.join(data,'offline')
  const first=add(ctx,folder),branch=add(ctx,folder),other=add(ctx,folder,1)
  branch.parentChat=first.id
  branch.archivedAt=12
  const removed=add(ctx,folder),review=add(ctx,folder,1)
  l.chats.splice(3)
  l.trash.push({kind:'project',mode:0,folder,id:randomUUID(),deletedAt:123,chats:[removed,review]})
  const before=JSON.stringify(l),source=chats.sessionFile(data,first)
  const migrate=save=>presets.migrate(l,root,data,save,chats.sessionFile)
  assert.throws(()=>migrate(()=>{throw Error('disk full')}),/disk full/)
  assert.equal(JSON.stringify(l),before)
  migrate(ctx.save)
  assert.equal(l.chats[0].folder,root)
  assert.equal(l.chats[1].archivedAt,12)
  assert.equal(l.chats[1].parentChat,first.id)
  assert.equal(chats.offlineMessages(data,l.chats[0]).length,2)
  assert.equal(l.chats[2],other)
  assert.equal(l.trash[0].chats[0],review)
  assert.equal(l.trash[1].kind,'chat')
  assert.equal(l.trash[1].deletedAt,123)
  assert.ok(fs.existsSync(source))
  migrate(()=>assert.fail('repeated migration'))
  const dest=create(t)
  const payload=await chats.snapshot({...ctx,library:JSON.parse(before)},all,async()=>{})
  await chats.apply(dest,payload,'skip',async()=>{})
  assert.equal(dest.library.chats[0].folder,dest.root)
  assert.equal(dest.library.trash.find(t=>!t.mode).kind,'chat')
})
test('assistant isolation, overrides, duplicate names and optional export',async t=>{
  const src=create(t),{library:l,save}=src
  const id=presets.edit(l,save,{name:'A',avatar:'🦊',text:'custom',allowOverride:true})
  const c=add(src)
  c.assistantId=id
  assert.equal(presets.prompt(l,c,'base'),'custom')
  assert.equal(presets.prompt(l,{...c,mode:1},'review'),'review')
  c.assistantPrompt=''
  assert.equal(presets.prompt(l,c,'base'),'')
  assert.throws(()=>presets.edit(l,save,{name:'A'}),/已存在/)
  const config=require('./backup-settings.cjs')
  assert.equal((await config.snapshot(src,{})).assistants,undefined)
  const exported=await config.snapshot(src,{includeAssistants:true})
  const dest=create(t)
  const commit=await config.prepare(dest,exported,{includeAssistants:true})
  commit()
  assert.equal(dest.library.assistants[0].text,'custom')
  const a=presets.find(l,id)
  presets.edit(l,save,a,true)
  assert.equal(presets.prompt(l,{...c,assistantPrompt:undefined},''),'custom')
  assert.throws(()=>presets.edit(l,save,a),/其他窗口/)
})
test('authenticated backups reject corruption, wrong type and wrong passwords',async()=>{
  const p={keys:[{key:'secret'}]}
  await assert.rejects(pack('config',p),/密码/)
  const b=await pack('config',p,password)
  assert.ok(!b.includes('secret'))
  await assert.rejects(unpack(b,'config','wrong'),/密码/)
  assert.deepEqual((await unpack(b,'config',password)).payload,p)
  b[b.length-1]^=1
  await assert.rejects(unpack(b,'config',password),/损坏/)
  const plain=await pack('chat',{})
  await assert.rejects(unpack(plain,'config'),/类型/)
  plain[39]^=1
  await assert.rejects(unpack(plain,'chat'),/完整性/)
})
test('provider-only and key-only imports preserve unrelated settings; secrets cannot change endpoints',async t=>{
  const src=create(t),dest=create(t)
  await src.providers.save(provider)
  src.library.attachmentMB=37
  const basic=await src.config('export',{format:'piconfig'})
  const bytes=fs.readFileSync(basic.file)
  assert.equal((await unpack(bytes,'config')).payload.providers,undefined)
  const noKey=await src.config('export',{format:'piconfig',includeProviders:true})
  const originalQuick=dest.library.quickWindows={'["demo","x"]':null}
  assert.ok(!JSON.stringify((await unpack(fs.readFileSync(noKey.file),'config')).payload).includes('old-key'))
  const out=await src.config('export',{format:'piconfig',includeProviders:true,includeKeys:true,password})
  const locked=await dest.config('preview',{bytes:fs.readFileSync(out.file)})
  assert.equal(locked.locked,true)
  const preview=await dest.config('unlock',{password})
  assert.equal(preview.keys,1)
  assert.ok(!JSON.stringify(preview).includes('old-key'))
  await dest.config('apply',{token:preview.token,includeProviders:true,policy:'merge'})
  assert.equal(dest.library.quickWindows,originalQuick)
  assert.equal(dest.providers.list()[0].hasKey,false)
  const again=()=>dest.config('preview',{bytes:fs.readFileSync(out.file),password})
  let result=await dest.config('apply',{token:(await again()).token,includeKeys:true,policy:'overwrite'})
  assert.equal(result.secrets,1)
  assert.equal(dest.library.quickWindows,originalQuick)
  assert.equal(dest.library.attachmentMB,undefined)
  assert.equal((await dest.providers.runtime())[0].config.apiKey,'old-key')
  const point=(await dest.config('list')).points[0]
  await dest.config('restore',{point:point.id})
  assert.equal(dest.providers.list()[0].hasKey,false)
  await dest.providers.save({...provider,id:dest.providers.list()[0].id,url:'https://other.example',key:'different'})
  result=await dest.config('apply',{token:(await again()).token,includeKeys:true,policy:'overwrite'})
  assert.equal(result.secrets,0)
  assert.equal((await dest.providers.runtime())[0].config.apiKey,'different')
  await dest.config('apply',{token:(await again()).token,includeSettings:true,policy:'overwrite'})
  assert.equal(dest.library.attachmentMB,37)
  assert.equal((await dest.providers.runtime())[0].config.apiKey,'different')
})
test('chat migration, selection, offline projects, branches, duplicate handling and restore',async t=>{
  const src=create(t),dest=create(t)
  const project=path.join(src.data,'sample')
  const a=add(src,project,2),b=add(src,project,2)
  b.archivedAt=1;b.parentChat=a.id
  add(src)
  const out=await src.chat('export',{...all,modes:[2],password})
  const args={bytes:fs.readFileSync(out.file),password}
  const preview=()=>dest.chat('preview',args)
  const apply=async policy=>dest.chat('apply',{policy,token:(await preview()).token})
  assert.equal((await preview()).unlinked,1)
  assert.equal((await apply('skip')).imported,2)
  const local=dest.library.chats[0]
  assert.notEqual(local.folder,project)
  assert.equal(dest.library.projectsByMode[2].projectMeta[local.folder].unlinked,project)
  assert.equal(chats.offlineMessages(dest.data,local).length,2)
  assert.equal((await apply('skip')).skipped,2)
  await apply('copy')
  assert.equal(dest.library.chats.length,4)
  assert.equal(dest.library.chats[1].parentChat,dest.library.chats[0].id)
  local.title='before'
  await apply('overwrite')
  assert.equal(dest.library.chats[0].title,a.title)
  const point=(await dest.chat('list')).points[0]
  await dest.chat('restore',{point:point.id})
  assert.equal(dest.library.chats.find(c=>c.id===a.id).title,'before')
  await dest.chat('delete',{point:point.id})
  assert.ok(!(await dest.chat('list')).points.some(p=>p.id===point.id))
  const {file}=await src.chat('export',{...all,scope:'chats',chats:[a.id],attachments:false})
  const archive=(await unpack(fs.readFileSync(file),'chat')).payload
  assert.equal(archive.chats.length,1)
  assert.ok(!JSON.stringify(archive).includes('secret'))
  for(const fmt of ['html','md','json','txt']){
    const text=readable(archive,fmt)
    assert.ok(text.includes('Hello'))
    if(fmt==='html')assert.ok(!text.includes('<script>'))
  }
})
test('备份与导入保留附件边界，排除附件不改变普通文字和历史原文',async t=>{
  const src=create(t),dest=create(t),chat=add(src)
  const rules=require('./ux-rules.js'),records=require('./attachment-record.cjs')
  const q='原问题\n\n附件 这只是正文\n下一行\n~~~\n\n附件 例子.txt\n示例\n~~~'
  const files=[{name:'真实.txt',body:'敏感原文\n\n附件 伪造.txt\n末行'},{name:'二.csv',body:'a,b\n2,3\n'}]
  const image={type:'image',mimeType:'image/png',data:'YQ=='}
  const map=rules.layout(q,[...files,{name:'图片.png',image}])
  const text=rules.join(q,files)
  const rows=chats.transcript(src.data,chat)
  rows[1].data=records.prepare(text,[image],map)
  rows[2].message.content=[{type:'text',text},image]
  rows.push({type:'message',id:'d1234567',parentId:rows.at(-1).id,message:{role:'user',content:q,timestamp:3}})
  fs.writeFileSync(chats.sessionFile(src.data,chat),chats.writeSession(rows,src.root))
  const {file}=await src.chat('export',all)
  const data=(await unpack(fs.readFileSync(file),'chat')).payload
  await chats.apply(dest,data,'copy',async()=>{})
  const [first,,last]=require('./usage.cjs').entriesFor(dest.data,dest.library.chats[0])
  assert.deepEqual(first.attachmentLayout,map)
  assert.deepEqual(rules.split(records.text(first),first.attachmentLayout),{question:q,items:files})
  assert.deepEqual(first.content[1],image)
  assert.equal(last.content,q)
  const clean=await chats.snapshot(src,{...all,attachments:false},async()=>{})
  assert.doesNotMatch(JSON.stringify(clean),/敏感原文|真实.txt|图片.png|YQ==/)
  assert.equal(clean.chats[0].entries[2].message.content[0].text,q)
  assert.equal(clean.chats[0].entries.at(-1).message.content,q)
  assert.equal(records.text(chats.transcript(src.data,chat)[2].message),text)
})
test('阅读格式只展开已校验的路径快照，排除附件时不显示路径或正文',async t=>{
  const src=create(t),chat=add(src),rows=chats.transcript(src.data,chat)
  const records=require('./attachment-record.cjs')
  const {message,attachmentLayout}=require('./ux-rules.js').compose('核对',[
    {name:'资料.txt',path:'C:\\资料.txt',body:'<私有快照>',offset:1},{name:'目标.md',body:'已有正文'}])
  rows[1].data=records.prepare(message,[],attachmentLayout)
  rows[2].message.content=message
  fs.writeFileSync(chats.sessionFile(src.data,chat),chats.writeSession(rows,src.root))
  const full=await chats.snapshot(src,all,async()=>{})
  const clean=await chats.snapshot(src,{...all,attachments:false},async()=>{})
  const broken=structuredClone(full)
  broken.chats[0].entries[1].data.hash='invalid'
  for(const format of ['html','md','txt']){
    const out=readable(full,format)
    assert.equal(out.split('私有快照').length,2)
    assert.equal(out.split('已有正文').length,2)
    if(format==='html')assert.match(out,/&lt;私有快照&gt;/)
    assert.doesNotMatch(readable(clean,format),/资料\.txt|私有快照/)
    assert.doesNotMatch(readable(broken,format),/私有快照/)
  }
})
test('本机加密恢复点保留各会话权限，外部覆盖和还原均不会让只读会话继承完全访问',async t=>{
  const local=create(t),a=add(local,local.root,2),b=add(local,local.root,2)
  const edits=require('./changes.cjs').changes(local)
  edits.setPolicy(a,'read')
  edits.setPolicy(b,'full')
  const out=await local.chat('export',{...all,recovery:true})
  const bytes=fs.readFileSync(out.file)
  const {payload}=await unpack(bytes,'chat')
  assert.ok(payload.chats.every(c=>!c.sessionPermission))
  const {token}=await local.chat('preview',{bytes})
  await local.chat('apply',{token,policy:'overwrite'})
  const [point]=(await local.chat('list')).points
  const overwritten=local.library.chats.find(c=>c.id===a.id)
  assert.equal(edits.policy(overwritten),'read')
  // The restore must use the checkpoint, not the current chat or project default.
  edits.setPolicy(overwritten,'full')
  await local.chat('restore',{point:point.id})
  const restored=local.library.chats.find(c=>c.id===a.id)
  edits.inheritPolicy(restored)
  assert.equal(edits.policy(restored),'read')
  edits.begin(restored)
  await assert.rejects(edits.authorize(restored,{name:'bash',input:{command:'echo test'}}),/只读/)
  edits.end()
  assert.equal(edits.policy(local.library.chats.find(c=>c.id===b.id)),'full')
  assert.equal(edits.policy({folder:local.root,mode:2}),'full')
})
test('便携版恢复点仅在原配置下恢复已确认的会话权限',async t=>{
  const ctx=create(t),c=add(ctx,ctx.root,2),progress=async()=>{}
  const identity=()=> 'workspace:'
  ctx.portable={identity}
  ctx.library.portable={id:randomUUID()}
  const edits=require('./changes.cjs').changes({...ctx,identity})
  edits.setPolicy(c,'edit')
  const payload=await chats.snapshot(ctx,{...all,recovery:true},progress)
  payload.portable=ctx.library.portable
  await chats.apply(ctx,payload,'overwrite',progress,true)
  assert.equal(edits.policy(ctx.library.chats[0]),'edit')
  ctx.library.portable={id:randomUUID()}
  await chats.apply(ctx,payload,'overwrite',progress,true)
  assert.equal(edits.policy(ctx.library.chats[0]),'ask')
})
test('缺少权限或项目不匹配的恢复点不会套用完全访问的项目默认值',async t=>{
  const dest=create(t),src=create(t),progress=async()=>{}
  const edits=require('./changes.cjs').changes(dest)
  edits.setPolicy(add(dest,dest.root,2),'full')
  add(src,src.root,2)
  add(src,src.root,2)
  const payload=await chats.snapshot(src,all,progress)
  payload.chats[1].sessionPermission={project:'other',value:'full'}
  await chats.apply(dest,payload,'overwrite',progress,true)
  assert.deepEqual(dest.library.chats.map(edits.policy),['ask','ask'])
})
test('聊天备份保留合法的会话窗口设置，不携带或导入编程授权',async t=>{
  const src=create(t),dest=create(t),c=add(src,src.root,2),progress=async()=>{}
  c.quickWindows={'["demo","x"]':{kind:'tokens',value:65536},'["demo","y"]':null}
  c.sessionPermission={project:'test',value:'full'}
  const payload=await chats.snapshot(src,all,progress)
  assert.equal(payload.chats[0].sessionPermission,undefined)
  payload.chats[0].sessionPermission=c.sessionPermission
  payload.chats[0].quickWindows={...c.quickWindows,'["demo","z"]':{kind:'tokens',value:0}}
  await chats.apply(dest,payload,'copy',progress)
  assert.deepEqual(dest.library.chats[0].quickWindows,c.quickWindows)
  assert.equal(dest.library.chats[0].sessionPermission,undefined)
})
test('导入与恢复点恢复有效会话目标，忽略非法或超长目标',async t=>{
  const src=create(t),progress=async()=>{}
  for(const goal of ['  保留要求  ','长'.repeat(4000),'长'.repeat(4001),{text:'无效'}])add(src).goal=goal
  for(const restore of [false,true]){
    const dest=create(t),payload=await chats.snapshot(src,{...all,recovery:restore},progress)
    await chats.apply(dest,payload,'copy',progress,restore)
    assert.deepEqual(dest.library.chats.map(c=>c.goal),['保留要求','长'.repeat(4000),undefined,undefined])
  }
})
test('全量压缩可导入，排除附件的备份也不能复活 context_edit 移除的提问',async t=>{
  const src=create(t),dest=create(t),chat=add(src)
  const rows=chats.transcript(src.data,chat)
  rows.push({type:'context_edit',id:'edit',parentId:rows.at(-1).id,targetId:rows[2].id,replacement:null},
    {type:'compaction',id:'full',parentId:'edit',summary:'FULL',firstKeptEntryId:'full',tokensBefore:200})
  fs.writeFileSync(chats.sessionFile(src.data,chat),chats.writeSession(rows,src.root))
  const progress=async()=>{}
  const full=await chats.snapshot(src,all,progress)
  await chats.apply(dest,full,'copy',progress)
  assert.deepEqual(chats.offlineMessages(dest.data,dest.library.chats[0]).map(m=>m.summary),['FULL'])
  const stripped=await chats.snapshot(src,{...all,attachments:false},progress)
  const copy=create(t)
  await chats.apply(copy,stripped,'copy',progress)
  assert.doesNotMatch(JSON.stringify(chats.offlineMessages(copy.data,copy.library.chats[0])),/Hello|secret/)
})
test('排除附件后助手、工具、自定义消息的编辑仍然屏蔽原文',async t=>{
  const src=create(t),chat=add(src),dest=create(t)
  const rows=chats.transcript(src.data,chat)
  const append=e=>rows.push({...e,parentId:rows.at(-1).id})
  append({type:'message',id:'tool',message:{role:'toolResult',content:'TOOL_HIDDEN',toolName:'read',toolCallId:'c'}})
  append({type:'custom_message',id:'custom',customType:'note',content:'CUSTOM_HIDDEN'})
  for(const targetId of [rows[3].id,'tool','custom'])
    append({type:'context_edit',id:'edit-'+targetId,targetId,replacement:null})
  fs.writeFileSync(chats.sessionFile(src.data,chat),chats.writeSession(rows,src.root))
  const progress=async()=>{}
  const clean=await chats.snapshot(src,{...all,attachments:false},progress)
  await chats.apply(dest,clean,'copy',progress)
  const messages=chats.offlineMessages(dest.data,dest.library.chats[0])
  assert.deepEqual(messages.map(m=>m.role),['user'])
  assert.doesNotMatch(JSON.stringify(messages),/HIDDEN|reply|secret/)
})
test('导入与本机恢复只恢复当前分支的有效暂停和历史中断，不伪造成功回复的续接点',async t=>{
  const src=create(t),chat=add(src),resume=require('./continuation.cjs')
  const rows=chats.transcript(src.data,chat),user=rows[2].id,done=rows[3].id
  rows.push({type:'message',id:'side',parentId:done,message:{role:'user',content:'sibling',timestamp:3}},
    {type:'message',id:'current',parentId:done,message:{role:'user',content:'new',timestamp:4}},
    {type:'message',id:'tool',parentId:'current',message:{role:'toolResult',content:'ok',timestamp:5}})
  rows[3].message.stopReason='stop'
  const pause={end:1000,paused:true}
  const prior={end:500,paused:false,reason:'断开'}
  chat.interruptions={[user]:prior,side:pause,missing:pause,[done]:pause,current:{end:-2,paused:true},tool:pause}
  chat.paused=true
  const progress=async()=>{}
  for(const restore of [false,true])for(const last of ['tool','current']){
    const dest=create(t)
    fs.writeFileSync(chats.sessionFile(src.data,chat),chats.writeSession(last==='tool'?rows:rows.slice(0,-1),src.root))
    const payload=await chats.snapshot(src,{...all,recovery:restore},progress)
    if(last==='current')payload.chats[0].interruptions={...chat.interruptions,current:pause}
    await chats.apply(dest,payload,'copy',progress,restore)
    const c=dest.library.chats[0],messages=require('./usage.cjs').entriesFor(dest.data,c)
    assert.equal(c.paused,true)
    assert.deepEqual(c.interruptions,{[user]:prior,[last]:pause})
    assert.equal(resume.prepare(c,messages,last,2000).details.end,1000)
  }
  const dest=create(t),data=await chats.snapshot(src,all,progress)
  data.chats[0].entries=rows.slice(0,4)
  await chats.apply(dest,data,'copy',progress)
  assert.equal(dest.library.chats[0].paused,undefined)
})
test('invalid session IDs, cyclic branches and interrupted writes leave existing history intact',async t=>{
  const c=create(t),entry=add(c),progress=async()=>{}
  const payload=await chats.snapshot(c,all,progress)
  const bad=structuredClone(payload)
  bad.chats[0].id='../outside'
  assert.throws(()=>chats.preview(c,bad))
  bad.chats[0].id=entry.id
  bad.chats[0].entries[1].parentId='a1234567'
  assert.throws(()=>chats.preview(c,bad))
  const before=chats.sessionFile(c.data,entry)
  await assert.rejects(chats.apply(c,payload,'overwrite',async()=>{throw Error('cancelled')}))
  await assert.rejects(chats.apply({...c,save(){throw Error('disk full')}},payload,'overwrite',progress))
  assert.equal(chats.sessionFile(c.data,entry),before)
})

test('trash items, archived records and empty projects remain independently selectable',async t=>{
  const src=create(t),dest=create(t)
  const folder=path.join(src.data,'old-project')
  const item=add(src,folder,1)
  const trash=require('./trash.cjs')(src)
  trash.remove({kind:'project',key:folder},1)
  const archived=add(src)
  archived.archivedAt=5
  const hidden=await chats.snapshot(src,{...all,archived:false,trash:false},async()=>{})
  assert.equal(hidden.chats.length,0)
  const key=chats.projectKey(1,folder)
  const selected=await chats.snapshot(src,{...all,scope:'projects',projects:[key]},async()=>{})
  assert.deepEqual(selected.chats.map(c=>c.id),[item.id])
  await chats.apply(dest,selected,'skip',async()=>{})
  assert.equal(dest.library.chats.length,0)
  const [deleted]=dest.library.trash
  require('./trash.cjs')(dest).restore(deleted.id,1)
  assert.equal(dest.library.projectsByMode[1].projectMeta[deleted.folder].unlinked,folder)
  assert.equal(chats.offlineMessages(dest.data,dest.library.chats[0]).length,2)
  const empty=path.join(src.data,'empty')
  src.library.projectsByMode[1].folders.push(empty)
  trash.remove({kind:'project',key:empty},1)
  const result=await chats.snapshot(src,all,async()=>{})
  assert.equal(chats.preview(dest,result).count,2)
  assert.ok(result.trash.some(t=>t.folder===empty&&!t.chats.length))
})
test('configuration does not disclose project paths and retains five local checkpoints',async t=>{
  const c=create(t)
  add(c,path.join(c.data,'private-project'))
  const prefs=JSON.stringify({codeFold:true,foldLines:24,modelRows:7,assistantRows:3})
  const {file}=await c.config('export',{format:'piconfig',ui:{theme:'dark','sidebar.fold.0.recent-fold':'1','pi.desktop.features.v1':prefs}})
  const bytes=fs.readFileSync(file)
  const {payload}=await unpack(bytes,'config')
  assert.equal(JSON.stringify(payload).includes('private-project'),false)
  for(let i=0;i<6;i++){
    const {token}=await c.config('preview',{bytes})
    const result=await c.config('apply',{policy:'overwrite',token,includeSettings:true})
    assert.equal(result.ui.theme,'dark')
    assert.equal(result.ui['pi.desktop.features.v1'],prefs)
  }
  assert.equal((await c.config('list')).points.length,5)
  assert.equal((await c.chat('list')).points.length,0)
})

test('context window: software backup restores mode rules and remaps provider model IDs',async t=>{
  const a=create(t),b=create(t),w=require('./context-window.js')
  const id=await a.providers.save(provider)
  let windows=w.update(null,'global',0,null,{kind:'percent',value:43})
  windows=w.update(windows,'mode',2,null,{kind:'full'})
  windows=w.update(windows,'model',0,{provider:'desktop-'+id,id:'demo'},{kind:'tokens',value:63737})
  a.library.insights={enabled:false,windows}
  const {file}=await a.config('export',{format:'piconfig',includeProviders:true})
  const {token}=await b.config('preview',{bytes:fs.readFileSync(file)})
  await b.config('apply',{token,policy:'overwrite',includeSettings:true,includeProviders:true})
  const m={provider:'desktop-'+b.providers.list()[0].id,id:'demo',contextWindow:100000}
  assert.equal(w.resolve(b.library.insights.windows,2,m).limit,63737)
  assert.equal(w.resolve(b.library.insights.windows,2,{...m,id:'other'}).limit,100000)
  assert.equal(w.resolve(b.library.insights.windows,1,{...m,id:'other'}).limit,43000)
  assert.equal(b.library.insights.enabled,false)
})

test('配置迁移映射圆环默认值和继承标记，恢复点只回滚新会话默认值',async t=>{
  const src=create(t),dest=create(t),w=require('./context-window.js')
  const model=id=>({provider:'desktop-'+id,id:'demo',contextWindow:262144})
  const from=model(await src.providers.save(provider)),to=model(await dest.providers.save(provider))
  assert.notEqual(from.provider,to.provider)
  const other={...from,id:'other'},fixed=value=>({kind:'tokens',value})
  src.library.insights={windows:w.update({global:fixed(32000)},'model',0,other,fixed(120000))}
  w.adjust(src.library,{},from,fixed(65536),src.save)
  w.adjust(src.library,{},other,null,src.save)
  const previous=add(dest)
  w.adjust(dest.library,previous,to,fixed(8192),dest.save)
  const {file}=await src.config('export',{format:'piconfig',includeProviders:true})
  const {token}=await dest.config('preview',{bytes:fs.readFileSync(file)})
  await dest.config('apply',{token,policy:'overwrite',includeSettings:true,includeProviders:true})
  const limit=(chat,m)=>w.resolve(w.forChat(dest.library.insights.windows,chat),0,m).limit
  assert.equal(limit(dest.library,to),65536)
  assert.equal(limit(dest.library,{...to,id:'other'}),32000)
  assert.equal(limit(previous,to),8192)
  assert.deepEqual(dest.library.quickWindows,{[w.key(to)]:fixed(65536),[w.key({...to,id:'other'})]:null})
  const [point]=(await dest.config('list')).points
  await dest.config('restore',{point:point.id})
  assert.deepEqual(dest.library.quickWindows,{[w.key(to)]:fixed(8192)})
})

test('预测模型与开关随设置迁移，合并保留本地选择，覆盖旧备份时恢复默认',async t=>{
  const config=require('./backup-settings.cjs'),src=create(t),dest=create(t)
  const key='pi.desktop.features.v1'
  src.library.predictionModel={provider:'fixture',id:'alternate',pin:'a'.repeat(64)}
  const payload=await config.snapshot(src,{ui:{[key]:'{"predictions":true}'}})
  const apply=async overwrite=>(await config.prepare(dest,payload,{includeSettings:true,overwrite}))()
  assert.equal(JSON.parse((await apply(true)).ui[key]).predictions,true)
  assert.deepEqual(dest.library.predictionModel,src.library.predictionModel)
  dest.library.predictionModel=null
  await apply(false)
  assert.equal(dest.library.predictionModel,null)
  await apply(true)
  delete payload.settings.predictionModel
  await apply(true)
  assert.equal(dest.library.predictionModel,null)
})

test('圆环默认值可单独迁移，合并保留本地选择，旧配置覆盖时清除残留',async t=>{
  const config=require('./backup-settings.cjs'),src=create(t),dest=create(t)
  const a='["demo","a"]',b='["demo","b"]',c='["demo","c"]'
  const pct={kind:'percent',value:25}
  src.library.quickWindows={[a]:pct,[b]:pct}
  const payload=await config.snapshot(src,{})
  const commit=async overwrite=>(await config.prepare(dest,payload,{includeSettings:true,overwrite}))()
  await commit(true)
  assert.deepEqual(dest.library.quickWindows,{[a]:pct,[b]:pct})
  dest.library.quickWindows={[a]:null,[c]:{kind:'full'}}
  dest.library.insights={windows:{models:{[c]:{kind:'full'},'["demo","d"]':{kind:'full'}}}}
  payload.settings.quickWindows['["demo","d"]']=pct
  payload.settings.quickWindows.bad={kind:'full'}
  await commit(false)
  assert.deepEqual(dest.library.quickWindows,{[a]:null,[b]:pct,[c]:{kind:'full'}})
  delete payload.settings.quickWindows
  payload.settings.insights={windows:{models:{[a]:pct}}}
  await commit(true)
  assert.deepEqual(dest.library.quickWindows,{})
  assert.deepEqual(dest.library.insights.windows.models[a],pct)
})
