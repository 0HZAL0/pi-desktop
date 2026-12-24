const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createSession,policy}=require('./cu/chat.cjs')

function setup(overrides={},options={}){
  const job=new AbortController(),calls=[],dialogs=[]
  const windows=[{index:0,title:'Excluded',pid:1},{index:1,title:'Selected',pid:2,app:'Editor',handle:'41'}]
  const env={win:{},model:{id:'fixture'},open:async()=>'',valid:()=>true,begin:()=>job,end:()=>calls.push('end'),...options}
  const session=createSession(env,{
    start:async()=>({signal:job.signal,close:async()=>calls.push('close'),run:async input=>{
      calls.push(input.action)
      if(input.action==='list')return windows
      if(input.action==='bind')assert.equal(input.index,1)
      return {items:[{role:'Edit',ref:'ref'+calls.length,name:'正文',actions:['fill'],value:input.text}]}
    }}),
    pick:async()=>windows[1],show:async()=>()=>{},
    confirm:async options=>{dialogs.push(options);return {response:1}},
    ...overrides
  })
  return {...session,job,calls,dialogs,env}
}
test('CU respects full and read project policies, otherwise follows plugin defaults',()=>{
  assert.equal(policy('ask','full'),'full')
  assert.equal(policy('full','read'),'read')
  assert.equal(policy('turn','edit'),'turn')
  assert.equal(policy('unexpected'),'ask')
})
test('same window is rebound across turns without copying live refs or per-turn grants',async()=>{
  for(const level of ['read','ask','turn','full']){
    const memory={}
    let picks=0
    for(let i=0;i<2;i++){
      const s=setup({pick:async(_,__,data)=>{picks++;return data.windows[1]}},{memory,level})
      try{
        const output=JSON.parse(await s.run({action:'select'}))
        assert.equal(picks,1)
        const edit={action:'fill',ref:'ref2',text:'1'}
        if(level==='read'){
          assert.deepEqual(output.items[0].actions,[])
          assert.equal(output.items[0].ref,null)
        }else{
          await s.run(edit)
          await s.run({...edit,ref:'ref3',text:'2'})
          assert.equal(s.dialogs.length,level==='ask'?2:level==='turn'?i:0)
          if(i===1){
            s.recover()
            await assert.rejects(s.run({...edit,ref:'ref4'}),/重复/)
          }
        }
      }finally{s.stop(true)}
      if(i===0)assert.equal(memory.window.handle,'41')
    }
  }
})
test('read blocks forged edits and changed window identity requires a new pick',async()=>{
  const memory={window:{pid:42,app:'Editor',title:'Selected',handle:'41'}}
  let picked=false
  const s=setup({pick:async(_,__,data)=>{picked=true;return data.windows[1]}},{memory,level:'read'})
  await s.run({action:'select'})
  assert.equal(picked,true)
  await assert.rejects(s.run({action:'fill',ref:'ref2',text:'test'}),/仅观察/)
  assert.ok(!s.calls.includes('fill'))
  assert.ok(!memory.window)
})
test('chat CU keeps other windows local, confirms edits and expires references',async()=>{
  const s=setup()
  try{
    const view=await s.run({action:'select'})
    assert.doesNotMatch(view,/Excluded/)
    const edit={action:'fill',ref:'ref2',text:'新内容'}
    assert.match(await s.run(edit),/新内容/)
    assert.match(s.dialogs[0].detail,/Selected.*PID 2[\s\S]+新内容/)
    assert.equal(s.dialogs[0].defaultId,0)
    assert.match(await s.run(edit),/过期/)
    assert.deepEqual(s.calls,['list','bind','fill'])
  }finally{s.stop()}
  assert.deepEqual(s.calls.slice(-2),['close','end'])
})
test('a previous-turn edit before selection is never dispatched and permits fresh selection',async()=>{
  const s=setup()
  try{
    const old={action:'fill',ref:'old',text:'abc'}
    await assert.rejects(s.run(old),/select/)
    assert.deepEqual(s.calls,[])
    await s.run({action:'select'})
    assert.match(await s.run(old),/过期/)
    assert.equal(s.dialogs.length,0)
    assert.deepEqual(s.calls,['list','bind'])
    await s.run({...old,ref:'ref2'})
    assert.deepEqual(s.calls,['list','bind','fill'])
  }finally{s.stop()}
})
test('declining selection never reads controls or reopens the picker',async()=>{
  const s=setup({pick:async()=>undefined})
  await assert.rejects(s.run({action:'select'}),/取消/)
  await assert.rejects(s.run({action:'select'}),/停止/)
  assert.deepEqual(s.calls,['list','close','end'])
})
test('rejecting, stopping or changing chat while approving cannot dispatch',async()=>{
  for(const reason of ['reject','switch','abort']){
    let release
    const s=setup({confirm:()=>new Promise(r=>release=r)})
    await s.run({action:'select'})
    const pending=s.run({action:'fill',ref:'ref2',text:'abc'})
    await assert.rejects(s.run({action:'observe'}),/等待/)
    if(reason==='abort')s.job.abort()
    if(reason==='switch')s.stop()
    release({response:reason==='reject'?0:1})
    await assert.rejects(pending,/拒绝|停止/)
    assert.deepEqual(s.calls,['list','bind','close','end'])
  }
})
