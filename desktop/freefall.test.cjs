const {test}=require('node:test')
const assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const {createFreefall}=require('./freefall.cjs')

async function setup(t,{confirm=async()=>true,fill,info}={}){
  const win=new EventEmitter(),calls=[],id='opaque-window'
  win.webContents=new EventEmitter()
  const ctx={chat:{id:'test'},mode:0,model:{id:'deepseek-v4.1-flash'},writable:true,enabled:true}
  const api=createFreefall({
    win,context:()=>ctx,begin:()=>new AbortController(),finish:()=>{},confirm,indicator:async()=>()=>{},
    store:()=>({open:async()=>'.',enabled:()=>ctx.enabled}),
    spawnWorker:()=>({exited:Promise.resolve(),async call(message){
      calls.push(message)
      if(message.op==='list')return [{id,label:'private title'},...['a','b','c','d'].map(key=>({id:key,label:'private '+key}))]
      if(message.op==='bind')return info||{kind:'excel',label:'private sheet',rows:1,cols:1}
      if(message.op==='source')return {text:'甲 0012\r\n乙 2345',truncated:false}
      if(message.op==='add')return 1
      if(message.op==='append')return {kind:'excel',label:'追加到 Sheet1 ! $A$3',rows:message.rows,cols:1,append:true}
      if(message.op==='begin')return true
      if(message.op==='transfer')return fill?fill():{verified:true}
      if(message.op==='select')return {target:'excel'}
      if(message.input.action==='observe')return {state:{items:[{ref:'latest'}]}}
      if(message.input.action==='fill')return fill?fill():{verified:true}
      throw Error('unexpected op')
    }})
  })
  t.after(()=>api.stop())
  await api.open()
  await api.bind(id)
  const arm=(index=0)=>api.arm({id,index}).token
  return {api,arm,ctx,win,calls,id}
}

test('FreeFall binds only once, hides window metadata and uses a fresh reference',async t=>{
  const {api,arm,calls,id}=await setup(t)
  const token=arm()
  assert.throws(()=>arm())
  assert.throws(()=>api.take('wrong'))
  await assert.rejects(api.bind(id))
  await assert.rejects(api.run({id,action:'preview',text:''}))
  const grant=api.take(token)
  assert.doesNotMatch(grant.hint,/private|opaque-window/)
  assert.match(grant.hint,/1 行 × 1 列/)
  assert.throws(()=>api.take(token))
  const first=grant.apply('0012')
  await assert.rejects(grant.apply('0012'))
  assert.match(await first,/已填写并回读核实/)
  assert.equal(api.active,false)
  assert.deepEqual(calls.at(-1).input,{target:'excel',action:'fill',ref:'latest',text:'0012'})
  assert.equal(calls.length,5)
})

for(const change of ['model','chat','mode','writable','enabled','reload','stop']){
  test('FreeFall cancels before dispatch on '+change,async t=>{
    const {api,arm,calls,win,ctx}=await setup(t,{confirm:async()=>{
      if(change==='reload')win.webContents.emit('did-start-loading')
      else if(change==='stop')await api.stop()
      else if(change==='model'||change==='chat')ctx[change]={...ctx[change]}
      else ctx[change]=change==='mode'?1:false
      return true
    }})
    await assert.rejects(api.take(arm()).apply('hello'))
    assert.equal(calls.length,2)
    assert.equal(api.active,false)
  })
}

test('FreeFall checks web field, local confirmation and rejection',async t=>{
  const {api,arm,calls}=await setup(t,{info:{kind:'edge',browser:true,label:'private tab',fields:['first','second']},
    confirm:async({detail})=>{
      assert.match(detail,/private tab · second/)
      assert.ok(detail.endsWith('hello'))
      return false
    }})
  for(const invalid of [-1,0.5,2,'0'])assert.throws(()=>arm(invalid))
  const grant=api.take(arm(1))
  assert.doesNotMatch(grant.hint,/private|second/)
  assert.equal(await grant.apply('hello'),'已取消')
  await assert.rejects(grant.apply('hello'))
  assert.equal(calls.length,2)
})

test('FreeFall invalid or ambiguous model text never reaches confirmation',async t=>{
  for(const text of ['','\n','a\u202eb','x'.repeat(181),null]){
    let prompted=false
    const {api,arm,calls}=await setup(t,{confirm:async()=>{prompted=true}})
    await assert.rejects(api.take(arm()).apply(text))
    assert.equal(prompted,false)
    assert.equal(calls.length,2)
  }
})

test('FreeFall uncertain receipt must not be replayed',async t=>{
  const {api,arm,calls}=await setup(t,{fill:()=>{throw Error('lost connection')}})
  const grant=api.take(arm())
  assert.match(await grant.apply('hello'),/待核对/)
  await assert.rejects(grant.apply('hello'))
  assert.equal(calls.filter(m=>m.input?.action==='fill').length,1)
})

test('跨窗口不接受重复目标、额外文字、第四个目标和混用单次授权',async t=>{
  const {api,id,arm,calls}=await setup(t)
  const source=await api.stage({id})
  assert.equal(source.text,'甲 0012\n乙 2345')
  assert.throws(()=>arm())
  await assert.rejects(api.bind(id))
  for(const [i,key] of ['a','b','c'].entries()){
    await api.bind(key)
    await assert.rejects(api.stage({id:key,index:0,instruction:'a\nb'}))
    await assert.rejects(api.run({id:key,action:'preview',text:''}))
    const result=await api.stage({id:key,index:0,instruction:'填写城市'})
    assert.equal(result.count,i+1)
    await assert.rejects(api.bind(key))
  }
  await api.bind('d')
  await assert.rejects(api.stage({id:'d',index:0,instruction:'第四步'}))
  await assert.rejects(api.transfer('额外文字'))
  await assert.rejects(api.transfer('甲 2345'))
  assert.equal(calls.filter(r=>r.op==='add').length,3)
  assert.ok(!calls.some(r=>r.op==='begin'||r.op==='transfer'))
})

test('跨窗口来源预览确认期间撤销权限，不读取正文',async t=>{
  const {api,id,calls,ctx}=await setup(t,{confirm:async()=>{ctx.writable=false;return true}})
  await assert.rejects(api.stage({id}))
  assert.deepEqual(calls.map(c=>c.op),['list','bind'])
})

async function chatSetup(t,options={},targets=1){
  const state=await setup(t,options)
  const {api,id}=state
  await api.stage({id,role:'source'})
  await api.bind('a')
  await api.stage({id:'a',role:'source'})
  for(const key of ['b','c'].slice(0,targets)){
    await api.bind(key)
    await api.append({id:key,rows:1})
    await api.stage({id:key,index:0,instruction:'按要求追加'})
  }
  const token=api.arm({excerpts:['甲','2345']}).token
  const grant=api.take(token)
  return {...state,grant,token}
}
test('跨窗口聊天仅传递所选摘录，不在系统提示中插入来源，授权不可重放',async t=>{
  const {api,grant,token,calls}=await chatSetup(t)
  assert.doesNotMatch(grant.hint,/甲|2345|private|opaque/)
  assert.match(grant.hint,/追加/)
  assert.throws(()=>api.take(token))
  const read=await grant.apply({action:'read'})
  assert.doesNotMatch(read,/private|opaque|0012|乙/)
  assert.deepEqual(JSON.parse(read).data.sources.map(s=>s.text),['甲','2345'])
  assert.match(await grant.apply({action:'fill',values:['0012']}),/1\/1/)
  await assert.rejects(grant.apply({action:'fill',values:['0012']}))
  assert.equal(calls.filter(c=>c.op==='transfer').length,1)
  assert.equal(api.active,false)
})
test('只读汇总没有任何可填写目标，返回摘录时释放进程',async t=>{
  const {api,grant,calls}=await chatSetup(t,{},0)
  assert.equal(grant.route.count,0)
  assert.ok((await grant.apply({action:'read'})).includes('2345'))
  assert.equal(api.active,false)
  await assert.rejects(grant.apply({action:'fill',values:['ok']}))
  assert.ok(!calls.some(c=>c.op==='transfer'))
})
test('任一来源未获同意，所有摘录均不发送',async t=>{
  let n=0
  const {api,grant,calls}=await chatSetup(t,{confirm:async()=>++n!==4})
  const result=await grant.apply({action:'read'})
  assert.match(result,/取消/)
  assert.doesNotMatch(result,/甲|2345/)
  assert.ok(!calls.some(c=>c.op==='begin'))
  assert.equal(api.active,false)
})
test('多目标聊天在第一步前验证全部内容，不写入格式错误、公式或数量不符的批次',async t=>{
  for(const values of [['0012'],['0012','=1'],['0012','x|y'],['0012','a\nb'],['0012','B','C']]){
    const {api,grant,calls}=await chatSetup(t,{},2)
    await grant.apply({action:'read'})
    await assert.rejects(grant.apply({action:'fill',values}))
    assert.equal(api.active,false)
    assert.ok(!calls.some(c=>c.op==='transfer'))
  }
})
test('聊天来源与追加权限不可越过会话变化，禁止跳过原文确认',async t=>{
  for(const skip of [true,false]){
    const {api,grant,calls,ctx}=await chatSetup(t)
    if(!skip){
      await grant.apply({action:'read'})
      ctx.chat={...ctx.chat}
    }
    await assert.rejects(grant.apply({action:'fill',values:['0012']}))
    assert.equal(api.active,false)
    assert.ok(!calls.some(c=>c.op==='transfer'))
  }
})
test('限制三个来源与追加行数，预览和追加绑定互斥',async t=>{
  const {api,id}=await setup(t)
  for(const rows of [0,11,'1',1.1])await assert.rejects(api.append({id,rows}))
  for(const key of [id,'a','b']){
    await api.bind(key)
    await api.stage({id:key,role:'source'})
  }
  await api.bind('c')
  await assert.rejects(api.stage({id:'c',role:'source'}))
  await api.append({id:'c',rows:2})
  await assert.rejects(api.append({id:'c',rows:1}))
  await assert.rejects(api.stage({id:'c',role:'source'}))
  assert.throws(()=>api.arm({excerpts:['甲','2345']}))
})
test('VS Code 只允许作为来源，禁止直接或跨窗口填写',async t=>{
  const {api,id}=await setup(t,{info:{kind:'code',label:'private'}})
  assert.throws(()=>api.arm({id,index:0}))
  await assert.rejects(api.run({id,index:0,action:'background',text:'x'}))
  await api.stage({id,role:'source'})
  await api.bind('a')
  await assert.rejects(api.stage({id:'a',index:0,instruction:'x'}))
})
