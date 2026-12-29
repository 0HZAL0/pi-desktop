const test=require('node:test')
const assert=require('node:assert/strict')
const {journal,empty}=require('./queue.cjs')
const {workflows}=require('./workflows.cjs')
const fs=require('node:fs'),vm=require('node:vm')
for(const kind of ['followUp','steering'])for(const next of [['A2','B'],['B','A'],['B','B']]){
  test('stop during acknowledgement preserves '+kind+' '+next,async()=>{
    const store={},q=journal(store,()=>{},()=>true),other=journal(store,()=>{},()=>true)
    const before={...empty(),[kind]:['A','B','B']},after={...empty(),[kind]:next}
    q.update('a',before)
    const sent=[],block=Promise.withResolvers(),entered=Promise.withResolvers()
    const editing=q.replace('a',before,after,async(k,p)=>{
      if(k==='clear_queue')return before
      sent.push(p.message);entered.resolve();await block.promise
    })
    await entered.promise
    await other.stop('a',async k=>k==='clear_queue'?{...empty(),[kind]:[...sent]}:undefined)
    block.resolve()
    await editing.catch(()=>{})
    const restarted=journal(structuredClone(store),()=>{},()=>false)
    assert.deepEqual(restarted.saved('a'),after)
    assert.deepEqual(sent,[next[0]])
    assert.deepEqual(restarted.details('a')[kind],['returned','unsent'])
    restarted.clear('a')
    assert.deepEqual(restarted.saved('a'),empty())
  })
}
test('only terminal workflow history may expire',async()=>{
  const library={},sent=[]
  const opts={library,save(){},locked:()=>false,previousText:()=> 'one',pool:()=>({runSingle:async a=>{sent.push(a.message);return {id:'id',cost:.1,text:'one'}}})}
  const engine=workflows(opts),step={model:{provider:'p',id:'m'},message:'first'}
  const key=(await engine.action({op:'add',entry:{name:'A',budget:1,time:'08:00',steps:[step,{...step,message:'second'}]}})).tasks[0].id
  await engine.action({op:'enable',key,enabled:true})
  const running=engine.action({op:'run',key})
  await engine.action({op:'pause',key});await running
  const b=(await engine.action({op:'add',entry:{name:'B',budget:1,steps:[{...step,message:'other'}]}})).tasks[0].id
  for(let i=1;i<=120;i++){
    await engine.action({op:'run',key:b})
    if([99,100,101,120].includes(i))assert.equal(library.executions.filter(r=>r.taskId===b).length,Math.min(i,100))
  }
  const next=workflows({...opts,library:structuredClone(library)})
  next.recover();await next.tick(new Date(2030,5,2,8))
  assert.equal(sent.filter(s=>s==='first').length,1)
  assert.equal((await next.action({op:'list'})).runs.find(r=>r.taskId===key).status,'已暂停')
  await next.action({op:'resume',key})
  assert.equal(sent.filter(s=>s.startsWith('second')).length,1)
  const finished=(await next.action({op:'list'})).runs
  assert.equal(finished.length,100)
  assert.equal(finished[0].taskId,key)
  assert.equal(finished[0].steps.length,2)
})
test('reply metrics and reasoning durations stay with each event in one millisecond',()=>{
  const history=['a','b'].map(entryId=>({role:'assistant',timestamp:123,entryId}))
  const rows=[{entryId:'b',input:92,output:8,speed:8,cost:.9,summaryMs:900},{entryId:'a',input:25,output:5,speed:5,cost:.25,summaryMs:250}].map(r=>({...r,stamp:123,kind:'assistant',cacheWrite:0,cacheRead:0}))
  const answers=history.map(m=>({dataset:{summaryKey:'assistant:123:'+m.entryId,messageKey:'assistant:123:'+m.entryId},firstChild:{},
    querySelector(selector){if(selector==='.message-actions')return this},
    classList:{toggle(){}},insertBefore(metrics){this.label=metrics.textContent}}))
  const source=fs.readFileSync(require.resolve('./insights.js'),'utf8')
  const helpers=fs.existsSync(__dirname+'/message-identity.js')?require('./message-identity.js'):{}
  vm.runInNewContext(source.replace('return {get working()', 'stats={rows};history=messages;metrics();return {get working()'),{
    toolActivity:require('./tool-activity.js'),messageIdentity:helpers,rows,messages:history,article:{querySelectorAll:()=>answers},elapsedLabel:n=>n+'ms',
    preferencesUI:{active:()=>({statsView:'hover'})},
    icon:()=>({}),el:(a,b,textContent='')=>({dataset:{},setAttribute(){},textContent,prepend(){},append(node){this.textContent+=node.textContent}}),
    tokenPricing:require('./prices.js'),usageTotals:require('./totals.js'),features:{enabled:()=>true},info:{insights:{currency:'USD'}}
  })
  assert.match(answers[0].label,/30 Token.*5 Token\/s.*\$0.25/)
  assert.match(answers[1].label,/100 Token.*8 Token\/s.*\$0.9/)
  assert.match(answers[0].firstChild.textContent,/250ms/)
  assert.match(answers[1].firstChild.textContent,/900ms/)
})

test('abort is issued immediately during initial clear, with no stale editor writes after explicit discard',async()=>{
  const store={},q=journal(store,()=>{},()=>true)
  const old={steering:[],followUp:['A','B']},next={...old,followUp:['A2','B']}
  const first=Promise.withResolvers(),second=Promise.withResolvers(),log=[]
  q.update('b',old)
  q.update('a',old)
  const edit=q.replace('a',old,next,async k=>{log.push(k);return first.promise})
  assert.throws(()=>q.clear('a'))
  const stop=q.stop('a',k=>{log.push(k);if(k==='clear_queue')return second.promise})
  assert.deepEqual(log,['clear_queue','clear_queue','abort'])
  assert.equal(q.stop('a',()=>assert.fail('duplicate abort')),stop)
  assert.equal(q.update('a',empty()),false)
  assert.deepEqual(q.saved('a'),next)
  second.resolve(empty());await stop
  q.clear('a')
  first.resolve(old);await assert.rejects(edit)
  assert.deepEqual(q.saved('a'),empty())
  assert.deepEqual(q.saved('b'),old)
})
test('mixed queue, interrupted edit persists returned / uncertain / not submitted by position',async()=>{
  let snapshot
  const store={},q=journal(store,()=>{snapshot=structuredClone(store)},()=>true)
  const current={steering:['a'],followUp:['b','c']},next={steering:['a'],followUp:['b','b','c']}
  let count=0
  await assert.rejects(q.replace('a',current,next,async type=>{
    if(type==='clear_queue')return current
    if(++count===2)throw Error('disconnect')
  }))
  const restored=journal(snapshot,()=>{},()=>false)
  assert.deepEqual(restored.saved('a'),next)
  assert.deepEqual(restored.details('a'),{steering:['queued'],followUp:['uncertain','unsent','unsent']})
  await assert.rejects(restored.clear('a',async()=>{throw Error('offline')}))
  assert.deepEqual(restored.saved('a'),next)
  assert.equal(count,2)
})
test('stop during direct append preserves identical strings when previous item was delivered',async()=>{
  const old={steering:['A'],followUp:[]},next={steering:['A','A'],followUp:[]}
  const q=journal({},()=>{},()=>true),block=Promise.withResolvers()
  const edit=q.replace('chat',old,next,()=>block.promise,'steering')
  await q.stop('chat',async k=>k==='clear_queue'?old:null)
  block.resolve();await assert.rejects(edit)
  assert.deepEqual(q.saved('chat'),next)
  assert.deepEqual(q.details('chat').steering,['delivered','returned'])
})
test('scheduled tick consumes a blocked slot, restart rejects unknown results until abandoned',async()=>{
  const task={id:'a',time:'08:00',enabled:true,budget:0,steps:[{message:'first',model:{id:'x'}}]}
  const run={taskId:'a',status:'运行中',steps:[],inflight:true}
  const library={workflows:[task],executions:[run]}
  let calls=0
  const engine=workflows({library,save(){},locked:()=>false,pool:()=>({runSingle:async()=>{calls++;return {id:'r',text:'ok',cost:0}}})})
  const op=op=>engine.action({op,key:'a'})
  engine.recover()
  assert.match(run.status,/未完成/)
  for(const action of ['run','resume','remove'])await assert.rejects(op(action))
  const at=new Date(2030,6,1,8)
  await engine.tick(at);assert.equal(calls,0)
  await op('abandon');await engine.tick(at);assert.equal(calls,0)
  at.setDate(2);await engine.tick(at);await engine.tick(at)
  assert.equal(calls,1)
})
test('budget and rate checks still apply to resumed steps',async()=>{
  const task={id:'a',budget:1,currency:'USD',steps:[{},{}]}
  for(const [cost,rate] of [[1,7],[null,7],[.1,6]]){
    const run={taskId:'a',status:'已暂停',steps:[{id:'1'}],rate,cost}
    const library={workflows:[task],executions:[run],insights:{rate:7}}
    let calls=0
    const engine=workflows({library,save(){},locked:()=>false,previousText:()=> 'ok',pool:()=>({runSingle:async()=>{calls++}})})
    await engine.action({op:'resume',key:'a'})
    assert.equal(calls,0)
    assert.match(run.status,/汇率变化|预算已达/)
  }
})
test('ambiguous legacy timestamps do not share metrics or permit imprecise branches',()=>{
  const identity=require('./message-identity.js')
  const msgs=[{role:'assistant',timestamp:123},{role:'assistant',timestamp:123}]
  assert.equal(identity.index(msgs,[{stamp:123}]).size,0)
  assert.notEqual(identity.key(msgs[0]),identity.key(msgs[1]))
  assert.equal(identity.index([{role:'assistant',timestamp:123}],[{stamp:123},{stamp:123}]).size,0)
  assert.equal(identity.index([{role:'assistant',timestamp:123}],[{stamp:123}]).size,1)
  const entries=[{},...msgs.map((message,i)=>({id:String(i+1),type:'message',message,parentId:i?'1':null}))]
  const branch=require('./message-branch.cjs')
  const arg={role:'assistant',timestamp:123,action:'branch'}
  assert.throws(()=>branch(entries,arg))
  assert.equal(branch(entries,{...arg,entryId:'1'}).entries.length,2)
  assert.equal(branch(entries,{...arg,entryId:'2'}).entries.length,3)
})
test('same-millisecond live entries reopen, bind once and inherit only their own ancestry',t=>{
  const dir=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'pi-entry-'))
  const chats=['a','b','fork'].map(id=>({id,folder:dir,...(id==='fork'?{parentChat:'a'}:{})}))
  const open=()=>require('./usage.cjs').openUsage(dir,{chats,projectsByMode:{}},dir,{list:()=>[]})
  let db=open()
  t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true})})
  const messages=['one','two'].map(entryId=>({entryId,role:'assistant',timestamp:123,usage:{input:25,output:5,cacheRead:0,cacheWrite:0}}))
  for(const c of chats.slice(0,2)){
    for(const [i,{entryId,...m}] of messages.entries())db.record(c,m,{liveId:c.id+i,duration:1100+i*1000,first:100})
    for(const m of messages)db.record(c,m)
  }
  db.close();db=open()
  for(const m of messages)db.record(chats[2],m)
  assert.equal(db.read().length,4)
  db.attachLiveIds(chats[2],messages)
  assert.deepEqual(messages.map(m=>m.liveId),['a0','a1'])
  assert.deepEqual(messages.map(m=>m.durationMs),[1100,2100])
  assert.deepEqual(db.read('fork',messages.slice(1)).map(r=>[r.entryId,r.speed]),[['two',2.5]])
  assert.deepEqual(db.read('b',messages).map(r=>r.liveId),['b0','b1'])
})


test('edit when clear observes a consumed prefix preserves edited text without replay',async()=>{
  const before={steering:[],followUp:['A','B']},after={steering:[],followUp:['A2','B']}
  const store={},q=journal(store,()=>{},()=>true)
  q.update('chat',before)
  const sent=[]
  await assert.rejects(q.replace('chat',before,after,async k=>{
    sent.push(k)
    return {...empty(),followUp:['B']}
  }))
  assert.deepEqual(q.saved('chat'),after)
  assert.deepEqual(q.details('chat').followUp,['unsent','returned'])
  assert.deepEqual(sent,['clear_queue'])
})
test('a late queue update cannot discard a partially restored transaction on disconnect',async()=>{
  const before={steering:[],followUp:['A','B']},after={steering:[],followUp:['A2','B']}
  const store={},q=journal(store,()=>{},()=>true)
  await assert.rejects(q.replace('chat',before,after,async k=>{
    if(k==='clear_queue')return before
    throw Error('ack lost')
  }))
  q.update('chat',empty())
  assert.deepEqual(q.saved('chat'),after)
  await q.stop('chat',async k=>k==='clear_queue'?{...empty(),followUp:['A2']}:null)
  assert.deepEqual(q.saved('chat'),after)
})
test('an acknowledged discard and concurrent stop must not resurrect discarded items',async()=>{
  const before={steering:[],followUp:['A','B']}
  const store={},q=journal(store,()=>{},()=>true)
  q.update('chat',before)
  const ack=Promise.withResolvers()
  const clearing=q.clear('chat',()=>ack.promise)
  const stopping=q.stop('chat',async k=>k==='clear_queue'?empty():null)
  ack.resolve(before)
  await Promise.all([clearing,stopping])
  assert.deepEqual(q.saved('chat'),empty())
})

test('user-paused background conversation does not show a failure badge',async()=>{
  const {createPool}=require('./runs.cjs')
  const library={chats:[{id:'a'}]}
  const pool=createPool((initial,send)=>{
    let id=initial,busy=false
    const actions={
      async open(arg){id=arg.id;return {chat:{id}}},
      async prompt(){busy=true},
      async abort(){busy=false;send({type:'done',failed:true,aborted:true})}
    }
    return {actions,id:()=>id,busy:()=>busy,describe:()=>({id}),stop(){},compacting:()=>false}
  },{initialId:'a',emit(){},count:()=>0,library,save(){}})
  await pool.actions.prompt({owner:'a'})
  await pool.actions.open({id:'b'})
  await pool.actions.pauseTask('a')
  assert.equal(library.chats[0].paused,true)
  assert.notEqual(pool.actions.taskState().unread.a,'failed')
})

test('a background completion must not disconnect a pending pause or stop acknowledgement',async()=>{
  for(const method of ['pauseTask','stopTask']){
    const {createPool}=require('./runs.cjs')
    const library={chats:[{id:'a'}]},ack=Promise.withResolvers()
    let released=0
    const pool=createPool((initial,send)=>{
      let id=initial,busy=false
      const actions={
        async open(arg){id=arg.id;return {chat:{id}}},
        async prompt(){busy=true},
        async abort(){busy=false;send({type:'done',aborted:true});await ack.promise}
      }
      return {actions,id:()=>id,busy:()=>busy,describe:()=>({id}),stop(){released++},compacting:()=>false}
    },{initialId:'a',emit(){},count:()=>0,library,save(){}})
    await pool.actions.prompt({owner:'a'})
    await pool.actions.open({id:'b'})
    const stopping=pool.actions[method]('a')
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(released,0,method)
    ack.resolve()
    await stopping
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(released,1,method)
  }
})

test('暂停队列部分送达后不重复派发，保留未发和未知状态',async()=>{
  const store={},q=journal(store,()=>{},()=>true)
  const batch={...empty(),followUp:['first','second','third']},sent=[]
  const rpc=async(k,p)=>{sent.push(p.message);if(p.message==='second')throw Error('断开')}
  q.claim('a',batch.followUp,'claim')
  assert.deepEqual(journal(structuredClone(store),()=>{},()=>false).saved('a'),batch)
  await assert.rejects(q.replace('a',empty(),batch,rpc,'followUp',null,'claim'),/断开/)
  const restarted=journal(structuredClone(store),()=>{},()=>true)
  assert.deepEqual(restarted.details('a').followUp,['queued','uncertain','unsent'])
  await assert.rejects(restarted.replace('a',empty(),batch,rpc,'followUp',null,'claim'),/已变化/)
  assert.deepEqual(sent,['first','second'])
  assert.deepEqual(restarted.saved('a'),batch)
  restarted.claim('a',['fourth'],'single')
  restarted.acknowledge('a','single')
  assert.deepEqual(restarted.saved('a'),batch)
})
test('旧工作流手动确认绑定后只继续剩余步骤，拒绝变更已绑定的连接',async()=>{
  const task={id:'a',budget:0,currency:'USD',steps:[{message:'first'},{message:'second'}]}
  const run={taskId:'a',status:'已暂停',at:Date.now(),steps:[{id:'done'}],cost:0}
  const library={workflows:[task],executions:[run]},sent=[]
  const engine=workflows({library,save(){},locked:()=>false,previousText:()=> 'ok',pool:()=>({
    runSingle:async s=>{sent.push(s);return {id:'result',text:'ok',cost:0}}
  })})
  const resume=confirm=>engine.action({op:'resume',key:'a'},undefined,()=> 'pin',undefined,confirm)
  task.steps.forEach(step=>step.model={provider:'p',id:'m',name:'m'})
  await assert.rejects(resume(()=>false),/未确认/)
  assert.equal(task.steps[0].modelPin,undefined)
  task.steps[0].modelPin='other'
  await assert.rejects(resume(()=>true),/连接已变化/)
  task.steps[0].modelPin='pin'
  await resume(()=>true)
  assert.deepEqual(sent.map(s=>s.modelPin),['pin'])
  assert.match(sent[0].message,/^second/)
  assert.deepEqual(run.steps.map(s=>s.id),['done','result'])
  assert.equal(library.workflows[0].steps[1].modelPin,'pin')
})
test('临时会话切换回收标签，已保存会话和同一会话保留标签及选中状态',()=>{
  const tabs=new Map(),data={sessions:[],people:[]}
  const spaces=require('./browser/spaces.cjs').spaces({data,tabs,save(){}})
  const release=id=>{
    spaces.forget(id)
    for(const [k,v] of tabs)if(v.space===id)tabs.delete(k)
  }
  const enter=id=>spaces.enter(id,0,'kept',true,owner=>owner==='saved',release)
  enter('saved')
  tabs.set('kept',{id:'kept',space:'saved'})
  for(let n=0;n<25;n++){
    const id='draft'+n
    enter(id)
    tabs.set(id,{id,space:id})
    enter(id)
    assert.equal(tabs.size,2)
  }
  assert.deepEqual(enter('saved'),{selected:'kept',visible:true})
  assert.equal(tabs.size,1)
})

test('界面恢复排队在首次 RPC 前移交所有权，部分失败后重按不重发',async()=>{
  const q=journal({},()=>{},()=>true),sent=[]
  let paused=JSON.stringify(['first','second'])
  const ui={addEventListener(){}}
  const context={
    window:ui,el:()=>({}),by:()=>({before(){}}),chat:{id:'a'},busy:true,
    navigator:{locks:{request:(_,fn)=>fn()}},
    localStorage:{getItem:()=>paused,removeItem:()=>{paused=null}},
    call:async(op,{id,action,items,token})=>{
      assert.equal(op,'queue')
      if(action==='claimPause'){
        q.claim(id,items,'batch')
        return 'batch'
      }
      assert.equal(action,'resume')
      assert.equal(paused,null)
      return q.replace(id,empty(),{...empty(),followUp:items},async(_,p)=>{
        sent.push(p.message)
        if(p.message==='second')throw Error('连接中断')
      },'followUp',null,token)
    }
  }
  const source=fs.readFileSync(require.resolve('./inline-queue.js'),'utf8')
  vm.runInNewContext(source.replace('return {send,render}', 'return {send,render,resume}'),context)
  await assert.rejects(ui.inlineQueue.resume('a'),/连接中断/)
  await ui.inlineQueue.resume('a')
  assert.deepEqual(sent,['first','second'])
  assert.deepEqual(q.details('a').followUp,['queued','uncertain'])
})
