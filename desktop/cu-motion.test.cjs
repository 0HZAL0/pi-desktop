const {test}=require('node:test')
const assert=require('node:assert/strict')
const motion=require('./cu/motion.cjs')
const {vision}=require('./cu/vision.cjs')
const {createSession}=require('./cu/chat.cjs')
const {validateBatch}=require('./cu/sequence.cjs')

test('接管监听只监测持续操作的前台窗口，手动暂停仍可恢复',()=>{
  const {watch}=require('./cu/takeover.cjs')
  const changes=[]
  let foreground=42
  const functions={
    GetForegroundWindow:()=>foreground,
    CreateEventW:()=>1,SetEvent:()=>1,ResetEvent:()=>1,CloseHandle:()=>1
  }
  const ffi={load:()=>({func(signature){
    const name=signature.match(/__stdcall (\w+)\(/)[1]
    assert.ok(Object.hasOwn(functions,name),'意外的输入监听接口 '+name)
    return functions[name]
  }})}
  const watcher=watch((paused,reason)=>changes.push({paused,reason}),ffi)
  try{
    watcher.pump()
    watcher.pin(42)
    watcher.pump()
    assert.deepEqual(changes,[])
    watcher.pause('已手动暂停')
    watcher.resume()
    foreground=43
    watcher.pump()
    assert.equal(watcher.paused,false)
    watcher.pin(43)
    foreground=44
    watcher.pump()
    assert.match(changes.at(-1).reason,/失焦/)
    watcher.resume()
    assert.deepEqual(changes.map(c=>c.paused),[true,false,true,false])
  }finally{watcher.dispose()}
})

const hold={action:'hold_keys',keys:'Shift+W',durationMs:2000}
const drag={action:'hold_pointer',button:'middle',durationMs:450,x:0,y:0,x2:1000,y2:1000,space:'1000'}
const relative={action:'move_relative',durationMs:150,dx:-40,dy:10}
const sampleWindow={pid:12,windowId:12n,title:'Canvas'}
const shape={width:80,height:60,left:80,top:60,bounds:{x:-400,y:50,width:320,height:240},pixels:{width:160,height:120}}
test('持续操作只接受有限时长和受支持的按键，不允许作为批量步骤',()=>{
  assert.deepEqual(motion.chord('W + Shift + D'),[16,68,87])
  assert.deepEqual(motion.chord('左+Space'),[32,37])
  for(const keys of ['Ctrl+S','Alt+Tab','Win','Shift+F4','A+A','W+A+S+D+E','37','W+','ArrowLeft+Left'])
    assert.throws(()=>motion.chord(keys))
  for(const step of [hold,drag,relative]){
    assert.throws(()=>validateBatch([step],10))
    for(const durationMs of [0,39,100.5,5001,Infinity,undefined])
      assert.throws(()=>motion.gesture({...step,durationMs},shape))
  }
  for(const step of [{...relative,dy:1001},{...relative,dx:0,dy:0},{...hold,button:'left'},
    {...hold,keys:undefined},{...drag,x2:1001},{...drag,y2:undefined},{...drag,button:'extra'}])
    assert.throws(()=>motion.gesture(step,shape))
  assert.equal(motion.encode(motion.gesture(hold,shape),shape),'0,2000,0,0,0,0,0,16,87')
  assert.equal(motion.encode(motion.gesture(relative,shape),shape),'1,150,0,0,0,-40,10')
  assert.equal(motion.encode(motion.gesture(drag,shape),shape),'2,450,3,-240,170,-82,288')
  assert.equal(motion.encode(motion.gesture({...drag,action:'move_pointer',button:undefined},shape),shape),'3,450,0,-240,170,-82,288')
  assert.throws(()=>motion.gesture({...drag,action:'move_pointer'},shape))
  const stationary=motion.gesture({action:'hold_pointer',durationMs:300,x:10,y:20},shape)
  assert.equal(stationary.x2,10)
  assert.equal(stationary.y2,20)
  assert.equal(stationary.button,1)
})
function pixels(invert=false,blank=false){
  const data=Buffer.alloc(80*60*4)
  for(let i=0;i<data.length;i+=4){
    data[i]=blank?0:((i/4%80<40)!==invert?220:20)
    data[i+3]=255
  }
  return {data,width:80,height:60}
}
function sample(invert=false,blank=false){
  return {pixels:pixels(invert,blank),width:80,height:60,left:0,top:0,bounds:{x:0,y:0,width:80,height:60}}
}
function clock(){
  let time=0
  return {sleep:async ms=>{time+=ms},now:()=>time}
}
test('连续采样可检测变化与稳定，超时及连续空白不误报成功',async()=>{
  const watch={action:'watch_screen',intervalMs:150,timeoutMs:1000}
  let n=0
  const changed=await motion.monitor(watch,async()=>sample(++n>=3),clock())
  assert.equal(changed.observation.matched,true)
  assert.equal(changed.observation.frames,3)
  assert.equal(changed.observation.samples.at(-1).fromStart,100)
  const stable=await motion.monitor({...watch,condition:'stable'},async()=>sample(),clock())
  assert.equal(stable.observation.frames,4)
  assert.equal(stable.observation.matched,true)
  const timeout=await motion.monitor(watch,async()=>sample(),clock())
  assert.equal(timeout.observation.matched,false)
  assert.equal(timeout.observation.frames,7)
  const slow=clock()
  const slowProbe=await motion.monitor({action:'screen_probe'},async()=>{
    await slow.sleep(1600)
    return sample()
  },slow)
  assert.equal(slowProbe.observation.frames,2)
  const probe=await motion.monitor({action:'screen_probe'},async()=>sample(false,true),clock())
  assert.equal(probe.observation.capture,'blank')
  assert.equal(probe.observation.matched,false)
  const cap=await motion.monitor({...watch,condition:'sample',timeoutMs:12000},async()=>sample(),clock())
  assert.equal(cap.observation.frames,32)
  assert.throws(()=>motion.sampling({...watch,intervalMs:20}))
  assert.throws(()=>motion.sampling({...watch,threshold:0}))
  let x=0
  const moved=await motion.monitor(watch,async()=>({...sample(),bounds:{x:x++}}),clock())
  assert.equal(moved.dispatched,false)
  let checks=0
  await assert.rejects(motion.monitor(watch,async()=>sample(),{...clock(),check(){if(++checks===3)throw Error('接管')}}),/接管/)
})
function driverFixture(){
  const state={calls:[],invert:false,bad:false,focused:true}
  const driver={getWindowState:async()=>state.missing?null:({...sampleWindow,windowBounds:{x:0,y:0,width:80,height:60},
    screenshotFrameValid:!state.bad,screenshotWidth:80,screenshotHeight:60,images:[{mimeType:'image/png',dataBase64:'AAAA'}]})}
  class PNG{
    static sync={read:()=>pixels(state.invert),write:()=>Buffer.from('png')}
    static bitblt(){}
  }
  const api=vision({GetWindowStateInput:{new:v=>v}},driver,PNG,()=>{},async()=>{},async(_,{action,text})=>{
    state.calls.push([action,text])
    return {dispatched:true,released:true}
  },()=>{if(!state.focused)throw Error('失焦')})
  return {...api,state}
}
test('持续动作必须复核截图，过期、画面变化及失焦时不发按键或按钮',async()=>{
  const f=driverFixture()
  const first=await f.screenshot(sampleWindow)
  assert.equal(first.region,'window')
  f.state.invert=true
  assert.equal((await f.gesture(sampleWindow,{...drag,ref:first.ref})).dispatched,false)
  assert.equal((await f.gesture(sampleWindow,{...hold,ref:first.ref})).dispatched,false)
  const second=await f.screenshot(sampleWindow)
  f.state.focused=false
  await assert.rejects(f.gesture(sampleWindow,{...hold,ref:second.ref}),/失焦/)
  assert.equal(f.state.calls.length,0)
  f.state.focused=true
  const third=await f.screenshot(sampleWindow)
  const result=await f.gesture(sampleWindow,{...hold,ref:third.ref})
  assert.deepEqual(f.state.calls,[['motion','0,2000,0,0,0,0,0,16,87']])
  assert.equal(result.released,true)
  assert.notEqual(result.ref,third.ref)
  f.state.bad=true
  const failed=await f.watch(sampleWindow,{action:'screen_probe'})
  assert.equal(failed.capture,'unavailable')
  f.state.missing=true
  assert.equal((await f.watch(sampleWindow,{action:'watch_screen'})).capture,'unavailable')
  assert.equal(f.state.calls.length,1)
})
function mock(level='full',mode='auto'){
  const calls=[]
  const w={app:'Canvas.exe',pid:5,title:'Canvas',index:0,handle:'12'}
  const s=createSession({level,vision:{mode},instruction:'在 Canvas 里按住 Shift+W 两秒',model:{id:'fixture',input:['text','image']},
    begin:()=>new AbortController(),end(){},open:async()=>'',valid:()=>true},{
    pick:async()=>w,show:async()=>()=>{},start:async({signal})=>({signal,close:async()=>{},async run(input){
      calls.push(input)
      if(input.action==='list')return [w]
      if(input.action==='bind')return {items:[]}
      return {ref:'shot'+calls.length,width:100,height:80,image:'fixture',region:'window',
        ...input.action==='hold_keys'?{dispatched:true,released:true}:{observation:{frames:4}}}
    }})
  })
  return {...s,calls}
}
test('只允许完全访问及视觉授权，每次返回新引用，禁止恢复时重复派发',async()=>{
  for(const [level,mode] of [['read','auto'],['ask','auto'],['turn','auto'],['full','controls'],['full','auto']]){
    const s=mock(level,mode)
    try{
      await s.run({action:'select',query:'Canvas'})
      const result=await s.run({action:'screen_probe'})
      if(level!=='full'||mode==='controls'){
        assert.ok(JSON.parse(result).error)
        assert.ok(JSON.parse(await s.run({...hold,ref:'bad'})).error)
        assert.equal(s.calls.length,2)
        continue
      }
      assert.ok(JSON.parse(await s.run({...hold,ref:'old'})).error)
      const sent=await s.run({...hold,ref:JSON.parse(result.text).ref})
      assert.equal(JSON.parse(sent.text).released,true)
      s.recover()
      assert.match(await s.run({...hold,ref:JSON.parse(sent.text).ref}),/重复/)
      assert.equal(s.calls.filter(c=>c.action==='hold_keys').length,1)
      const watch=await s.run({action:'watch_screen',condition:'stable'})
      assert.equal(JSON.parse(watch.text).observation.frames,4)
      assert.equal(JSON.parse(await s.run({action:'task_status'})).imagesRemaining,5)
    }finally{s.stop()}
  }
})
