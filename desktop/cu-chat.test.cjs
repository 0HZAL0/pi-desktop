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
test('顶部提示条只显示模型名，选窗授权保留提供商',async()=>{
  let banner,picker
  const s=setup({
    show:async options=>{banner=options.model;return ()=>{}},
    pick:async(_win,_signal,options)=>{picker=options.model;return options.windows[1]}
  },{model:{id:'deepseek-v4.1-flash',provider:'测试提供商'}})
  try{
    await s.run({action:'select'})
    assert.equal(banner,'deepseek-v4.1-flash')
    assert.equal(picker,'deepseek-v4.1-flash · 测试提供商')
  }finally{s.stop()}
})
test('CU permissions stay independent of project policies',()=>{
  assert.equal(policy('ask','full'),'ask')
  assert.equal(policy('full','read'),'full')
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
          assert.equal(s.dialogs.length,level==='ask'?2:level==='turn'?2*i:0)
          if(i===1){
            s.recover()
            assert.match(await s.run({...edit,ref:'ref4'}),/resumed/)
            await assert.rejects(s.run({...edit,ref:'ref5'}),/重复/)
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
    assert.equal(s.checkpoint().pending,undefined)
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

test('禁止访问在绑定前阻止，应用仅观察覆盖全局完全访问',async()=>{
  for(const rule of ['deny','read']){
    const s=setup({},{level:'full',preferences:{apps:[{exe:'C:\\Apps\\Editor.exe',rule}]}})
    try{
      if(rule==='deny'){
        await assert.rejects(s.run({action:'select'}),/禁止访问/)
        assert.ok(!s.calls.includes('bind'))
      }else{
        const result=JSON.parse(await s.run({action:'select'}))
        assert.equal(result.readOnly,true)
        await assert.rejects(s.run({action:'fill',ref:'ref2',text:'内容'}),/仅观察/)
        assert.ok(!s.calls.includes('fill'))
      }
    }finally{s.stop()}
  }
})
test('完全访问只自动通过普通点击，敏感控件仍需确认，询问模式与应用限制仍生效',async()=>{
  for(const [level,rule,expected] of [['full','inherit',1],['ask','inherit',2],['full','ask',2]]){
    const clicks=[]
    const s=setup({start:async({signal})=>({signal,close:async()=>{},run:async a=>{
      if(a.action==='list')return [{index:1,title:'Selected',app:'Editor',handle:'41',pid:2}]
      if(a.action==='click')clicks.push(a.ref)
      return {popup:clicks.length>0,items:[{role:'Button',name:clicks.length?'提交':'打开',ref:'b'+clicks.length,actions:['click']}]}
    }})},{level,preferences:{apps:rule==='ask'?[{exe:'C:\\Apps\\Editor.exe',rule}]:[]}})
    try{
      await s.run({action:'select'})
      for(const ref of ['b0','b1'])await s.run({action:'click',ref})
      assert.deepEqual(clicks,['b0','b1'])
      assert.equal(s.dialogs.length,expected)
    }finally{s.stop()}
  }
})
test('询问模式可以仅为当前窗口授予本轮权限',async()=>{
  let count=0
  const s=setup({confirm:async()=>{count++;return {response:2}}})
  try{
    await s.run({action:'select'})
    for(const n of [2,3])await s.run({action:'fill',ref:'ref'+n,text:String(n)})
    assert.equal(count,1)
  }finally{s.stop()}
})

test('resume requires the current pause token and is idempotent across surfaces',async()=>{
  let pause,bar,progress,resumes=0
  const s=setup({
    start:async options=>{
      pause=options.onPause
      return {signal:options.signal,run:async a=>a.action==='list'?[{index:0,title:'Editor',app:'Editor',pid:1,handle:'41'}]:{items:[]},close:async()=>{},resume:()=>resumes++}
    }
  },{panel:async options=>{
    bar=options
    return Object.assign(()=>{},{progress:value=>{progress=value}})
  }})
  try{
    await s.run({action:'select'})
    pause(true,'已暂停',true)
    const first=progress.pauseToken
    assert.ok(first)
    s.resumePause('old')
    assert.equal(resumes,0)
    s.resumePause(first)
    bar.resume()
    assert.equal(resumes,1)
    pause(false)
    pause(true,'需要协助')
    s.resumePause(first)
    assert.equal(resumes,1)
    bar.resume()
    assert.equal(resumes,2)
    pause(false)
  }finally{s.stop()}
})

test('完全访问下拒绝付款只允许取消或单次确认，不能派发',async()=>{
  let clicked=false,prompted=false
  const s=setup({
    confirm:async options=>{
      assert.deepEqual(options.buttons,['取消','允许一次'])
      assert.equal(options.defaultId,0)
      prompted=true
      return {response:0}
    },
    start:async({signal})=>({signal,close:async()=>{},run:async input=>{
      if(input.action==='list')return [{index:1,title:'Selected',app:'Editor',handle:'41',pid:2}]
      if(input.action==='click')clicked=true
      return {items:[{name:'付款',role:'Button',actions:['click'],ref:'pay'}]}
    }})
  },{level:'full'})
  try{
    await s.run({action:'select'})
    await assert.rejects(s.run({action:'click',ref:'pay'}),/用户拒绝/)
    assert.ok(prompted&&!clicked)
  }finally{s.stop()}
})
