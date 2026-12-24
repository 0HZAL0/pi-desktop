const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createSession}=require('./cu/chat.cjs')
const {validateBatch,validateLayout,waitFor,resolveControl}=require('./cu/sequence.cjs')

const select={action:'select',query:'记事本'}
const batch=steps=>({action:'batch',steps})
const edit={id:'Editor',role:'Edit',name:'正文',actions:['fill','focus_control']}
const focus={action:'focus_control',controlId:'Editor',role:'Edit'}
function fixture({level='full',duration='standard',hook}={}){
  const calls=[],updates=[]
  let params
  const session=createSession({level,duration,instruction:'请在记事本中编辑',model:{id:'unit',input:['image']},
    valid:()=>true,open:async()=>'',begin:()=>new AbortController(),end(){},
    panel:async()=>Object.assign(()=>{},{progress:value=>updates.push(value)})},{
    start:async options=>{
      params=options
      return {signal:options.signal,close:async()=>{},async run(input){
        calls.push(input)
        if(input.action==='list')return [{app:'notepad.exe',index:0,title:'临时文档',pid:90,handle:'1'}]
        const special=hook?.(input,options)
        if(special)return special
        if(input.action==='window')return {items:[],layout:{verified:true,minimized:input.operation==='minimize'}}
        if(input.action==='displays')return {displays:[{display:1,primary:true},{display:2,work:{x:-1600,y:-120}}]}
        if(input.action==='screenshot')return {image:'png',ref:'shot',width:60,height:40}
        return {activeTitle:'临时文档',items:[{...edit,ref:'r'+calls.length}]}
      }}
    },
    pick:async(_,__,data)=>data.windows[0],show:async()=>()=>{}
  })
  return {calls,updates,params:()=>params,stop:session.stop,raw:session.run,run:async input=>JSON.parse(await session.run(input))}
}
test('批量动作预检整批以及剩余步数，拒绝嵌套、旧引用、快捷键绕行和非法条件',()=>{
  for(const invalid of [{action:'batch',steps:[select]},{action:'click',ref:'old'},{action:'click_at',x:2,y:3},
    {action:'hotkey',keys:'Ctrl+S'},{action:'hotkey',keys:'Alt+Tab'},{action:'window',operation:'close'},
    {action:'wait',condition:'text'},{action:'wait',timeoutMs:60001},{action:'type_text',text:'a\nb'}]){
    assert.throws(()=>validateBatch([select,invalid],10))
  }
  assert.throws(()=>validateBatch([select,focus],1))
  assert.throws(()=>validateBatch(Array(13).fill(select),40))
  const one={...edit,ref:'fresh'}
  assert.equal(resolveControl({items:[one]},focus),'fresh')
  assert.equal(resolveControl({items:[one,one]},focus),undefined)
  assert.equal(resolveControl({items:[one],truncated:true},focus),undefined)
})
test('批量步骤携带无关窗口参数时，明确整批未派发并提示逐步调用',async()=>{
  const s=fixture()
  try{
    const result=await s.run(batch([select,{action:'hotkey',keys:'Ctrl+A',x:0}]))
    assert.equal(result.dispatched,false)
    assert.match(result.error,/第 2 步/)
    assert.match(result.hint,/单个动作/)
    assert.equal(s.calls.length,0)
  }finally{s.stop()}
})
test('每步复核控件，只回传最后一次观察，按实际步数计数并单独显示进度',async()=>{
  const s=fixture({duration:'extended'})
  try{
    const out=await s.run(batch([select,focus,{action:'hotkey',keys:'Ctrl+A'},{action:'type_text',text:'hello'},
      {action:'wait',condition:'control',query:'正文'}]))
    assert.equal(out.stoppedAt,undefined)
    assert.equal(out.completed.length,5)
    assert.equal(out.last.matched,true)
    assert.equal(out.budget.remaining,115)
    assert.equal(out.budget.imagesRemaining,24)
    assert.equal(s.params().scenario.minutes,15)
    assert.equal(s.calls.find(c=>c.action==='focus_control').ref,'r3')
    assert.ok(s.updates.some(u=>u.batchStep==='5/5'))
    assert.equal((await s.run({action:'task_status'})).remaining,115)
    assert.ok(!JSON.stringify(out.completed).includes('hello'))
  }finally{s.stop()}
})
test('弹窗、接管、过期引用和结果不确定时不执行后续输入',async()=>{
  for(const state of [{popup:true},{uncertain:true},{transition:'refreshed',dispatched:false},{takeover:true}]){
    const s=fixture({hook:(input,options)=>{
      if(input.action!=='hotkey')return
      if(state.takeover){options.onPause(true,'接管');options.onPause(false,'继续')}
      return {items:[],...state}
    }})
    try{
      const out=await s.run(batch([select,{action:'hotkey',keys:'Ctrl+A'},{action:'type_text',text:'never'}]))
      assert.equal(out.stoppedAt,2)
      assert.equal(out.completed.length,1)
      assert.ok(!s.calls.some(i=>i.action==='type_text'))
    }finally{s.stop()}
  }
})
test('等待比较界面内容，过滤变化的引用，超时、截断和取消不能放行',async()=>{
  const controller=new AbortController()
  let now=0,n=0
  const clock={now:()=>now,sleep:async ms=>{now+=ms}}
  const read=async()=>({items:[{...edit,ref:String(++n)}]})
  const stable=await waitFor({},read,controller.signal,clock)
  assert.ok(stable.matched&&stable.elapsedMs>=450&&n>=3)
  const gone={condition:'gone',query:'加载中',timeoutMs:1000}
  assert.equal((await waitFor(gone,async()=>({items:[],truncated:true}),controller.signal,clock)).matched,false)
  assert.equal((await waitFor(gone,async()=>({items:[]}),controller.signal,clock)).matched,true)
  const late=await waitFor({condition:'title',query:'完成',timeoutMs:500},async()=>{
    now+=700
    return {items:[],activeTitle:'完成'}
  },controller.signal,clock)
  assert.equal(late.matched,false)
  controller.abort()
  await assert.rejects(waitFor({},read,controller.signal,clock),{name:'AbortError'})
})
test('非完全访问不能批处理、管理窗口或枚举显示器，只读等待不返回引用',async()=>{
  for(const level of ['read','ask','turn']){
    const s=fixture({level})
    try{
      assert.ok((await s.run(batch([select]))).error)
      assert.ok((await s.run({action:'displays'})).error)
      await s.run(select)
      assert.ok((await s.run({action:'window',operation:'maximize'})).error)
      if(level==='read'){
        const state=await s.run({action:'wait',condition:'text',query:'正文'})
        assert.equal(state.items[0].ref,null)
        assert.deepEqual(state.items[0].actions,[])
      }
      assert.ok(!s.calls.some(c=>['displays','window'].includes(c.action)))
    }finally{s.stop()}
  }
})
test('跨屏排列使用工作区相对坐标，窗口变更废弃旧截图，最小化后需还原',async()=>{
  const s=fixture({duration:'long'})
  try{
    const screens=await s.run({action:'displays'})
    assert.equal(screens.displays[1].work.x,-1600)
    assert.equal(s.params().scenario.minutes,30)
    await s.run(select)
    await s.raw({action:'screenshot'})
    const layout=await s.run({action:'window',operation:'place',display:2,x:0,y:20,width:700,height:400})
    assert.equal(layout.layout.verified,true)
    assert.ok((await s.run({action:'click_at',ref:'shot',x:1,y:1})).error)
    await s.run({action:'window',operation:'minimize'})
    assert.ok((await s.run({action:'type_text',text:'never'})).error)
    await s.run({action:'window',operation:'restore'})
    assert.ok((await s.run({action:'observe'})).items.length)
    for(const step of [{operation:'place',x:-10,y:20,width:500,height:400},{operation:'move',display:0},
      {operation:'resize',width:100,height:0},{operation:'focus',display:2},{operation:'move',x:40}])
      assert.throws(()=>validateLayout(step))
  }finally{s.stop()}
})
