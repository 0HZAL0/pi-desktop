const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {randomUUID}=require('node:crypto')
const {workflows}=require('./workflows.cjs')
const {studio}=require('./studio.cjs')
const storage={encryptString:v=>Buffer.from('local:'+v),decryptString:b=>b.toString().slice(6),isEncryptionAvailable:()=>true}
function temp(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-audit-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}))
  return dir
}
const step={message:'hello',model:{provider:'test',id:'m',name:'test'}}
const entry={name:'demo',time:'12:30',budget:1,steps:[step]}
test('reject before dispatch without blocking retry, keep uncertainty after dispatch',async()=>{
  const library={}
  let dispatch=false
  const w=workflows({library,locked:()=>false,save(){},pool:()=>({runSingle:async args=>{
    if(dispatch)args.onDispatch()
    throw Error('助手不可用')
  }})})
  const key=(await w.action({op:'add',entry})).tasks[0].id
  const run=()=>w.action({op:'run',key})
  const fail=(await run()).runs[0]
  assert.equal(fail.pending,false)
  assert.match(fail.status,/未发送/)
  dispatch=true
  assert.equal((await run()).runs[0].pending,true)
  await assert.rejects(run())
  await assert.rejects(w.action({op:'resume',key}))
})
test('editing retains task identity, disables schedule and detects stale editors',async()=>{
  const library={}
  const w=workflows({library,locked:()=>false,save(){}})
  const key=(await w.action({op:'add',entry})).tasks[0].id
  await w.action({op:'enable',key,enabled:true})
  const edit=()=>w.action({op:'edit',key,entry:{...entry,name:'edited'}})
  const [t]=(await edit()).tasks
  assert.equal(t.id,key);assert.equal(t.name,'edited');assert.equal(t.enabled,false)
  await assert.rejects(edit(),/其他窗口/)
})
test('explicit retry skips completed steps and counts both attempts',async()=>{
  const library={},sent=[]
  const w=workflows({library,save(){},locked:()=>false,previousText:()=> 'ok',pool:()=>({runSingle:async a=>{
    sent.push(a.message)
    return {id:randomUUID(),cost:.1,text:'ok',failed:sent.length===2}
  }})})
  const key=(await w.action({op:'add',entry:{...entry,steps:[step,{...step,message:'next'}]}})).tasks[0].id
  const last=(await w.action({op:'run',key})).runs[0]
  const retry=()=>w.action({op:'retry',key,at:last.at})
  const result=(await retry()).runs[0]
  assert.equal(result.status,'已完成');assert.equal(result.cost.toFixed(1),'0.3')
  assert.equal(sent.length,3);assert.equal(sent[1],sent[2])
  await assert.rejects(retry())
})
test('MCP and skill dedupe, service edit clears auth, skill edit and rollback disable it',async()=>{
  const c={id:'one',mode:0},library={}
  const api=studio({library,owner:()=>c,storage,save(){},test:true,pick:async()=>[{name:'skill.md',bytes:Buffer.from('one')}]})
  const send=(key,op,extra)=>api.resources({key,op,id:c.id,...extra})
  const url='https://example.invalid'
  const server=(await send('mcp','add',{url})).mcp[0].id
  await assert.rejects(send('mcp','add',{url:url+'/'}))
  await send('mcp','auth',{server,url:url+'/',token:'sample'})
  const edited=await send('mcp','edit',{server,url:url+'/new'})
  assert.equal(edited.mcp[0].authenticated,false)
  await assert.rejects(send('mcp','auth',{server,url:url+'/',token:'old'}),/已变化/)
  assert.deepEqual(edited.mcp[0].previousConfig,{url:url+'/',title:undefined})
  const restored=(await send('mcp','restoreConfig',{server,value:url+'/new',expectedPreviousUrl:url+'/'})).mcp[0]
  assert.equal(restored.url,url+'/')
  assert.equal(restored.on,false)
  assert.equal(restored.authenticated,false)
  assert.deepEqual(restored.allowed,[])
  assert.deepEqual(restored.tools,[])
  assert.equal(restored.previousConfig.url,url+'/new')
  const value=(await send('skills','add')).skills[0].id
  await assert.rejects(send('skills','add'))
  await send('skills','toggle',{value})
  await send('skills','lockSkill',{value,locked:true})
  await assert.rejects(send('skills','edit',{value,body:'two'}),/锁定/)
  await send('skills','lockSkill',{value,locked:false})
  await assert.rejects(send('skills','edit',{value,body:'two',expectedBody:'stale'}),/已变化/)
  const changed=await send('skills','edit',{value,body:'two'})
  assert.equal(changed.skills[0].on,false)
  assert.equal((await send('skills','rollback',{value})).skills[0].body,'one')
})
test('skill folder only imports Markdown and leaves scripts out',async t=>{
  const dir=temp(t),owner={mode:0,id:'1'}
  fs.mkdirSync(path.join(dir,'references'))
  fs.writeFileSync(path.join(dir,'SKILL.md'),'name: helper')
  fs.writeFileSync(path.join(dir,'references','example.md'),'manual')
  fs.writeFileSync(path.join(dir,'references','do.cmd'),'unused')
  const api=studio({library:{},save(){},owner:()=>owner,documents:async()=>dir})
  const {skills}=await api.resources({id:'1',key:'skills',op:'directory'})
  assert.match(skills[0].body,/manual/)
  assert.doesNotMatch(skills[0].body,/unused/)
  assert.equal(skills[0].on,false)
})
test('avoid duplicate knowledge and enforce total quota when editing',async()=>{
  const c={id:'a',mode:0},library={}
  const api=studio({library,owner:()=>c,save(){},documents:async()=>[{name:'note.md',bytes:Buffer.from('test')}]})
  const send=(op,args)=>api.memory({id:'a',scope:'global',op,...args})
  await send('file')
  await assert.rejects(send('file'),/相同内容/)
  await send('add',{title:'hello',body:'hi'})
  const key=library.notes[0].id
  library.notes.push({body:'X'.repeat(3999994)})
  await assert.rejects(send('edit',{key,title:'hello',body:'changed'}),/400/)
  assert.equal(library.notes[0].body,'hi')
})
test('purge fails closed on first save, deletes queue and snapshots only after commit',t=>{
  const data=temp(t),id=randomUUID(),item=randomUUID()
  const dir=path.join(data,'sessions',id)
  fs.mkdirSync(dir,{recursive:true})
  fs.mkdirSync(path.join(data,'checkpoints'))
  const file=path.join(data,'checkpoints',require('node:crypto').createHash('sha256').update(id).digest('hex')+'-'+randomUUID()+'.bin')
  fs.writeFileSync(file,'test')
  const library={queueJournal:{[id]:{held:'secret'}},chats:[],trash:[{id:item,chats:[{id}]}]}
  let fail=true
  const trash=require('./trash.cjs')({library,data,save(){if(fail)throw Error('write failed')}})
  assert.throws(()=>trash.purge([item]),/write failed/)
  assert.ok(fs.existsSync(dir)&&fs.existsSync(file))
  fail=false;trash.purge([item])
  assert.equal(library.queueJournal[id],undefined)
  assert.ok(!fs.existsSync(dir)&&!fs.existsSync(file))
})
test('interrupted edit must be reviewed, later external writes prevent rollback',async t=>{
  const data=temp(t),c={id:randomUUID(),mode:2,folder:data}
  const create=()=>require('./changes.cjs').changes({library:{},storage,data,save(){},send(){}})
  const file=path.join(data,'demo.md')
  fs.writeFileSync(file,'before')
  const a=create()
  a.begin(c)
  await a.authorize(c,{id:'one',name:'write',input:{path:'demo.md'}},true)
  fs.writeFileSync(file,'after')
  const [pending]=a.list(c)
  assert.ok(pending.unfinished)
  const backup=fs.readdirSync(path.join(data,'checkpoints'))[0]
  const f=path.join(data,'checkpoints',backup),bytes=fs.readFileSync(f)
  a.finish('one');a.end();fs.writeFileSync(f,bytes)
  const b=create()
  assert.throws(()=>b.revert(c,pending.id),/核对/)
  b.review(c,pending.id)
  assert.equal(b.view(c,pending.id,0).before,'before')
  fs.writeFileSync(file,'external')
  assert.throws(()=>b.revert(c,pending.id,0),/其他修改/)
  assert.equal(fs.readFileSync(file,'utf8'),'external')
})
test('pip cache cleanup leaves installed packages and linked directories untouched',async t=>{
  const data=temp(t),cache=path.join(data,'python','cache')
  for(const name of ['http-v2','other','selfcheck'])fs.mkdirSync(path.join(cache,name),{recursive:true})
  fs.mkdirSync(path.join(data,'python','Python313'))
  fs.symlinkSync(path.join(data,'python','Python313'),path.join(cache,'wheels'),'junction')
  await require('./storage.cjs').clearPip({data})
  assert.deepEqual(fs.readdirSync(cache).sort(),['other','wheels'])
  assert.ok(fs.existsSync(path.join(data,'python','Python313')))
})
test('workbench searches files and content and pages long directories',async t=>{
  const folder=temp(t),call=args=>require('./workbench.cjs').workbench({folder},null,args)
  fs.mkdirSync(path.join(folder,'src'))
  fs.writeFileSync(path.join(folder,'src','hello.txt'),'foo\nneedle')
  assert.equal((await call({op:'search',name:'hello'})).rows.length,1)
  assert.match((await call({op:'search',name:'needle',content:true})).rows[0].name,/行 2/)
  assert.deepEqual(await call({op:'tree',offset:1000}),[])
})
test('sync revision blocks changes between preview and commit and saves previous file',t=>{
  const dir=temp(t),{exchange,describe}=require('./sync.cjs')
  const write=(ui,revision)=>exchange(dir,{op:'push',ui,revision},{},()=>{})
  write({theme:'dark'})
  const local={theme:'light'},plan=describe(dir,local,{})
  write(local)
  assert.throws(()=>write(local,plan.revision),/更改/)
  assert.ok(fs.readdirSync(dir).some(f=>f.endsWith('.previous')))
})
test('extended backup enforces encryption and rewraps tools without auto authorization',async()=>{
  const work=require('./backup-work.cjs'),format=require('./backup-format.cjs')
  const task={...require('./workflows.cjs').validate(entry),enabled:true,currency:'USD'}
  const settings={mcp:[{id:randomUUID(),url:'https://example.invalid',secret:storage.encryptString('test-secret').toString('base64'),on:true}],skills:[],auto:true}
  const ctx={library:{workflows:[task],resources:{'assistant:default':settings}},storage}
  const payload={work:work.snapshot(ctx,false)}
  await assert.rejects(format.pack('config',payload))
  const bytes=await format.pack('config',payload,'sample-key')
  assert.ok(!bytes.includes('test-secret'))
  const next={}
  work.prepare(ctx,next,(await format.unpack(bytes,'config','sample-key')).payload.work,{})
  assert.equal(next.workflows[0].enabled,false)
  assert.equal(next.resources['assistant:default'].auto,false)
  assert.deepEqual(next.resources['assistant:default'].mcp[0].secret,settings.mcp[0].secret)
})
