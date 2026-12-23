const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {randomUUID}=require('node:crypto')
const history=require('./context-recovery.cjs')
test('全量压缩允许 SDK 自引用，仅切点可引用自身',async()=>{
  const {SessionManager}=await import('@earendil-works/pi-coding-agent')
  const s=SessionManager.inMemory()
  s.appendMessage({role:'user',content:'test',timestamp:1})
  s.appendCompaction('summary',undefined,100)
  const rows=[s.getHeader(),...s.getBranch()],last=rows.at(-1)
  assert.equal(last.firstKeptEntryId,last.id)
  history.parse(rows.map(e=>JSON.stringify(e)).join('\n'))
  last.details={desktop:{throughEntryId:last.id}}
  assert.throws(()=>history.validate(rows),/祖先/)
})
const {openUsage}=require('./usage.cjs')
const state=require('./context-state.cjs')
const msg=(id,parentId,role)=>({type:'message',id,parentId,message:{role,content:'text'}})
const entries=[{type:'session',version:3},msg('u',null,'user'),msg('a','u','assistant'),
  msg('t','a','toolResult'),msg('v','t','user'),
  {id:'e',parentId:'v',type:'context_edit',targetId:'t',replacement:{content:'SECRET'}},
  {id:'p',parentId:'e',type:'compaction',summary:'SECRET',firstKeptEntryId:'v',details:{desktop:{version:1,throughEntryId:'t'}}},
  {id:'s',parentId:'p',type:'custom',customType:state.type,data:{throughEntryId:'t',intentRefs:[{entryId:'u'}],preview:'SECRET'}}]
test('T09 各追加边界可重建，拒绝损坏记录与跨分支编辑、切点和状态引用',()=>{
  for(const n of [5,6,7,8])history.validate(entries.slice(0,n))
  const broken=structuredClone(entries)
  broken[4].parentId='u'
  assert.throws(()=>history.validate(broken),/祖先/)
  for(const [i,key] of [[6,'firstKeptEntryId'],[7,'data']]){
    const bad=structuredClone(entries)
    bad[i][key]=i===6?'missing':{intentRefs:[{entryId:'missing'}]}
    assert.throws(()=>history.validate(bad),/祖先/)
  }
  assert.throws(()=>history.parse(entries.map(e=>JSON.stringify(e)).join('\n')+'\n{"type":'),/损坏/)
  const filtered=history.withoutDerived(entries)
  history.validate(filtered)
  assert.doesNotMatch(JSON.stringify(filtered),/SECRET|compaction/)
  assert.equal(filtered.at(-1).targetId,'t')
  assert.equal(filtered.at(-1).replacement,null)
  assert.equal(filtered.at(-1).parentId,'v')
  assert.equal(entries.length,8)
})
test('T08 摘要未提交、未知用量、补录与重启分支去重',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-meter-'))
  const c={id:randomUUID(),folder:dir,mode:0},branch={...c,id:randomUUID(),parentChat:c.id}
  const library={chats:[c,branch],trash:[],projectsByMode:{}}
  const open=()=>openUsage(dir,library,dir,{list:()=>[]})
  let db=open()
  t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true})})
  const id=randomUUID(),now=Date.now()
  const info={provider:'fixture',model:'local',operationId:id,attempt:1}
  db.summary(c,info)
  assert.equal(db.read()[0].input,null)
  const usage={input:9,output:1,cacheRead:0,cacheWrite:0}
  db.summary(c,{...info,usage})
  assert.equal(db.read()[0].input,9)
  db.close()
  db=open()
  for(const owner of [c,branch])db.record(owner,{...info,usage,timestamp:now},{eventId:'p',operationId:id},'compaction')
  db.summary(c,info)
  const rows=db.read()
  assert.equal(rows.length,1)
  assert.equal(rows[0].outcome,'成功')
  assert.equal(rows[0].input,9)
})
test('T06 切后台释放待确认操作，硬上限原因带回原会话，收尾只检查一次',async()=>{
  const {createPool}=require('./runs.cjs')
  for(const hard of [true,false]){
    let settle,defers=0,charges=0
    const pool=createPool((initial,send)=>{
      let id=initial,busy=false
      const actions={
        async open(arg){id=arg.id;return {chat:{id}}},
        async prompt(){busy=true;settle=()=>{busy=false;send({type:'done',skipThreshold:true,budgetError:hard?'超出窗口':null})}},
        async compress(){charges++}
      }
      return {actions,id:()=>id,busy:()=>busy,describe:()=>({id}),stop(){},compacting:()=>false,
        onBackground(){defers++;send({type:'context-deferred',hard})}}
    },{initialId:'a',emit(){},count:()=>0,library:{insights:{enabled:true,policy:'ask'}},save(){}})
    await pool.actions.prompt({owner:'a'})
    await pool.actions.open({id:'b'})
    settle()
    assert.equal(defers,1)
    const back=await pool.actions.open({id:'a'})
    assert.equal(back.checkThreshold,!hard)
    assert.equal(back.compactError,hard?'超出窗口':undefined)
    const again=await pool.actions.open({id:'a'})
    assert.equal(again.checkThreshold,false)
    assert.equal(again.compactError,undefined)
    assert.equal(charges,0)
    pool.stop()
  }
})
test('T06 T10 摘要期间队列更新使候选失效，自动任务不进入摘要流程',async()=>{
  const {toolRuntime}=await import('./context-runtime.mjs')
  const {Type}=await import('typebox')
  const hooks={},pi={on:(type,fn)=>{hooks[type]=fn},registerTool(){},getActiveTools:()=>[]}
  const branch=[msg('u',null,'user'),msg('a','u','assistant'),msg('v','a','user'),msg('z','v','assistant')]
  for(const e of branch)if(e.message.role==='assistant')
    e.message.content=[{type:'text',text:'a'.repeat(7800)}]
  const ctx={model:{id:'m',provider:'demo',api:'openai-completions'},sessionManager:{
    getSessionId:()=>'s',getLeafId:()=>'z',getBranch:()=>branch
  }}
  let sent=0
  const budget={sessionId:'s',runId:'r',mode:0,modelKey:JSON.stringify(['demo','m']),continuity:true,enabled:true,
    policy:'custom',threshold:25,limit:16384,max:8192,reserve:4096}
  const runtime=toolRuntime(pi,Type,()=>require('./context-budget.cjs').estimatePayload,()=>{},(_,m,c,o)=>{
    o.onPayload(c)
    sent++
    process.emit('message',{type:'context-queue',runId:'r'})
    return {result:async()=>({stopReason:'stop',content:[{type:'text',text:'ok'}]})}
  })
  const event={outcome:'completed',entries:[],toolResults:[],context:{
    contextEntries:branch.map(sourceEntry=>({sourceEntry,messages:[sourceEntry.message]})),pendingMessages:[]
  }}
  runtime.configure({...budget,automated:true},ctx)
  assert.equal(await hooks.turn_end(event,ctx),undefined)
  assert.equal(sent,0)
  runtime.configure(budget,ctx)
  assert.equal(await hooks.turn_end(event,ctx),undefined)
  assert.equal(sent,1)
})
