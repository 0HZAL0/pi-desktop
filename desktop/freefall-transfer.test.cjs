const test=require('node:test')
const assert=require('node:assert/strict')
const {createTransfer,validValue}=require('./freefall-transfer.cjs')
function setup({confirm=async()=>true,call=async()=>({verified:true})}={}){
  const controller=new AbortController()
  const calls=[],prompts=[],done=[]
  const outputs=[{info:{kind:'notepad',label:'secret doc'},instruction:'摘取城市',id:'one',label:'secret window'},
    {info:{kind:'excel',label:'secret sheet',rows:1,cols:2},instruction:'两列',id:'two',label:'secret window'}]
  const flow=createTransfer({signal:controller.signal,check:()=>controller.signal.throwIfAborted(),
    confirm:async msg=>{prompts.push(msg);return confirm(msg,controller)},
    call:async msg=>{calls.push(msg);return call(msg)},progress:n=>done.push(n),
    source:{text:'杭州 0012'},outputs})
  const observe=target=>flow.task.run({target,action:'observe'})
  const fill=(target,ref,text)=>flow.task.run({target,action:'fill',ref,text})
  async function start(){
    await observe('source')
    return (await observe('out1')).items[0].ref
  }
  return {flow,controller,calls,prompts,done,observe,fill,start}
}
test('跨窗口只把授权摘录和目标要求交给模型，逐步确认、回读后才能前进',async()=>{
  const {flow,observe,fill,calls,prompts,done}=setup()
  assert.doesNotMatch(flow.prompt,/secret|杭州|0012/)
  assert.deepEqual([...flow.task.targets.keys()],['source','out1','out2'])
  await assert.rejects(observe('out1'))
  assert.equal((await observe('source')).text,'杭州 0012')
  await assert.rejects(observe('out2'))
  const old=(await observe('out1')).items[0].ref
  const state=await observe('out1')
  assert.doesNotMatch(JSON.stringify(state),/secret/)
  await assert.rejects(fill('out1',old,'杭州'))
  const ref=state.items[0].ref
  await fill('out1',ref,'杭州')
  await assert.rejects(fill('out1',ref,'杭州'))
  await assert.rejects(fill('out2',ref,'0012|杭州'))
  await fill('out2',(await observe('out2')).items[0].ref,'0012|杭州')
  assert.deepEqual(calls,[{op:'transfer',id:'one',text:'杭州'},{op:'transfer',id:'two',text:'0012|杭州'}])
  assert.deepEqual(done,[1,2])
  assert.ok(prompts[1].detail.endsWith('0012|杭州'))
  assert.match(flow.summary(),/2\/2/)
  await assert.rejects(observe('source'))
})
test('同一授权无并发写入，等待确认时停止不会派发',async()=>{
  let release
  const {flow,fill,start,calls,controller}=setup({confirm:()=>new Promise(r=>{release=r})})
  const ref=await start()
  const pending=fill('out1',ref,'杭州')
  await assert.rejects(fill('out1',ref,'杭州'))
  controller.abort()
  release(true)
  await assert.rejects(pending)
  assert.equal(calls.length,0)
  assert.match(flow.summary(),/0\/2/)
})
for(const [name,opts,reason,sent] of [
  ['拒绝', {confirm:async()=>false},/已取消/,0],
  ['目标改变',{call:async()=>{throw Object.assign(Error(),{beforeWrite:true})}},/未写入/,1],
  ['回读异常',{call:async()=>({verified:false})},/待核对/,1],
  ['派发后失联',{call:async()=>{throw Error('secret')}},/待核对/,1]
]){
  test('跨窗口遇到'+name+'不可重放或转到下个目标',async()=>{
    const {flow,fill,start,observe,calls}=setup(opts)
    const ref=await start()
    await assert.rejects(fill('out1',ref,'杭州'))
    assert.match(flow.summary(),reason)
    await assert.rejects(fill('out1',ref,'杭州'))
    await assert.rejects(observe('out2'))
    assert.equal(calls.length,sent)
  })
}
test('跨窗口限制单行文字、表格尺寸，拒绝公式和双向控制',()=>{
  const info={kind:'excel',rows:2,cols:2}
  assert.ok(validValue(info,'杭州|0012;北京|50.10'))
  for(const value of ['a|b','a|b;c|=A1','a|b;c|@x','a|b;c|','a|b;c|\u202e恶意'])assert.ok(!validValue(info,value))
  for(const value of ['\x00abc','a\nb','a\u2029b','a'.repeat(181)])assert.ok(!validValue({},value))
})
