const {test}=require('node:test')
const assert=require('node:assert/strict')
const {requested,start}=require('./cu/launch.cjs')
const {createSession}=require('./cu/chat.cjs')
const {vision,point}=require('./cu/vision.cjs')
const {nativeRequest}=require('./cu/window-request.cjs')
const w={app:'WordPad.exe',title:'文档 - 写字板',index:0,pid:7,handle:'54',windowId:54}
test('启动要求当轮原文和模型查询一致，排除重复、否定、文档和任意命令',async()=>{
  assert.equal(requested('打开写字板','WordPad',[]),'wordpad')
  assert.equal(requested('启动 VS Code','vscode',[]),'code')
  for(const [text,hint] of [['不要启动写字板','写字板'],['操作已打开的写字板','写字板'],['打开记事本 a.txt','记事本'],
    ['控制电脑','写字板'],['打开写字板','chrome'],['打开记事本和写字板',''],['启动终端','cmd.exe']]){
    assert.equal(requested(text,hint,[]),undefined)
  }
  assert.equal(requested('打开写字板','写字板',[w]),undefined)
  assert.equal(requested('打开计算器','calc',[{app:'CalculatorApp.exe'}]),undefined)
  await assert.rejects(start('wordpad.exe /other',new AbortController().signal),/启动列表/)
})

function session(level,windows,image=true){
  const calls=[]
  const chat=createSession({level,instruction:'打开写字板',model:{id:'demo',input:image?['text','image']:['text']},
    valid:()=>true,open:async()=>'',begin:()=>new AbortController(),end(){}},{
    start:async({signal,scenario})=>{
      assert.equal(scenario.full,level==='full')
      return {signal,close:async()=>{},run:async input=>{
        calls.push(input)
        if(input.action==='list')return windows
        if(['screenshot','click_at'].includes(input.action))return {width:201,height:101,image:'PNG',region:'window',ref:'pic'+calls.length}
        return {items:[]}
      }}
    },
    show:async()=>()=>{},pick:async()=>windows[0],recognize:async()=>[{text:'正文',x:4,y:8,width:20,height:10}],
    locate:async key=>{calls.push({action:'launch',key});return w}
  })
  return {...chat,calls}
}
const select={action:'select',query:'写字板'}
test('仅完全访问在没有窗口时启动一次，有最小化窗口时优先还原',async()=>{
  const s=session('full',[])
  try{
    assert.equal(JSON.parse(await s.run(select)).launched,true)
    assert.match(JSON.parse(await s.run(select)).error,/本轮已尝试/)
    assert.deepEqual(s.calls.map(c=>c.action),['list','launch','bind','list'])
  }finally{s.stop()}
  const restored=session('full',[{...w,minimized:true}])
  try{
    assert.equal(JSON.parse(await restored.run(select)).restored,true)
    assert.deepEqual(restored.calls.map(c=>c.action),['list','restore'])
  }finally{restored.stop()}
  for(const level of ['read','ask','turn']){
    const missing=session(level,[])
    await assert.rejects(missing.run(select),/没有可用窗口/)
    assert.deepEqual(missing.calls.map(c=>c.action),['list'])
    const other=session(level,[w])
    await other.run(select)
    await assert.rejects(other.run({action:'screenshot'}),/仅限完全访问/)
    assert.deepEqual(other.calls.map(c=>c.action),['list','bind'])
  }
})
test('视觉能力按模型启用，归一坐标映射到当前帧，过期和越界不派发',async()=>{
  const plain=session('full',[w],false)
  try{
    await plain.run(select)
    const result=JSON.parse(await plain.run({action:'screenshot'}))
    assert.equal(result.via,'ocr')
    assert.equal(result.image,undefined)
    assert.equal(result.words[0].cx,14)
    const next=JSON.parse(await plain.run({action:'click_at',ref:result.ref,x:14,y:13}))
    assert.equal(next.via,'ocr')
    assert.equal(next.image,undefined)
    assert.equal(plain.calls.length,4)
  }finally{plain.stop()}
  const s=session('full',[w])
  try{
    await s.run(select)
    const shot=await s.run({action:'screenshot'})
    assert.equal(shot.image,'PNG')
    assert.ok(!shot.text.includes('PNG'))
    const click={action:'click_at',ref:JSON.parse(shot.text).ref,x:500,y:1000,space:'1000'}
    assert.match(await s.run({...click,space:'pixel'}),/超出/)
    assert.match(await s.run({...click,x:-2}),/坐标/)
    assert.equal((await s.run(click)).image,'PNG')
    assert.equal(s.calls.at(-1).x,100)
    assert.equal(s.calls.at(-1).y,100)
    assert.match(await s.run(click),/最新截图/)
    assert.equal(s.calls.length,4)
    s.recover()
    assert.match(await s.run({...click,ref:'pic4'}),/resumed/)
    const fresh=await s.run({action:'screenshot'})
    await assert.rejects(s.run({...click,ref:JSON.parse(fresh.text).ref}),/重复点击/)
  }finally{s.stop()}
})
test('裁剪坐标加回偏移，禁止负数、小数和溢出',()=>{
  const frame={width:60,height:30,left:59,top:29}
  assert.deepEqual(point(frame,59,29),{x:118,y:58})
  for(const [x,y] of [[60,0],[0,30],[-1,2],[2,1.1]])assert.throws(()=>point(frame,x,y),/整数/)
})

function fixture(config={}){
  const identity={new:v=>v},state={moved:0,shade:0,clicks:[],bad:false}
  const c={GetWindowStateInput:identity,ClickInput:identity,ActionTarget:{Window:identity},
    ClickPosition:{Coordinates:identity},InputDeliveryMode:{Background:'background'},ClickButton:{Right:'right',Left:'left'}}
  const PNG=class{
    static sync={read:()=>({width:120,height:80,data:Buffer.alloc(120*80*4,state.shade)}),write:()=>Buffer.from('png')}
    static bitblt(...args){state.crop=args.slice(2)}
  }
  const driver={
    getWindowState:async()=>({pid:w.pid,windowId:w.windowId,windowBounds:{x:state.moved,y:0,width:240,height:160},
      screenshotFrameValid:!state.bad,screenshotWidth:120,screenshotHeight:80,images:[{mimeType:'image/png',dataBase64:'AAAA'}]}),
    click:async input=>{state.clicks.push(input);return {}}
  }
  if(config.scroll){
    Object.assign(c,{ScrollInput:identity,ScrollBy:{Line:'line'},ScrollDirection:{Down:'down'}})
    driver.scroll=config.scroll
  }
  if(config.click)driver.click=config.click
  if(config.scroll||config.click)c.ActionEffect={Confirmed:0,Partial:1,Unverifiable:2,SuspectedNoop:3,Refused:4}
  state.inputs=[]
  return {...vision(c,driver,PNG,()=>{},async()=>{},async(target,input)=>{
    const args=nativeRequest(target,input,false)
    state.inputs.push([args.action,args.text])
    state.lastRequest=args
    return config.interact?.(args)||{dispatched:true}
  },undefined,config.prepare),state}
}
test('滚动走后台窗口通道，使用原窗口图像中的位置',async()=>{
  const calls=[]
  const f=fixture({scroll:async input=>{calls.push(input);return {isError:false,action:{effect:0}}}})
  const {ref}=await f.screenshot(w,'bottom_right')
  const shot=await f.act(w,{action:'scroll_at',x:3,y:4,amount:6,direction:'down',ref})
  assert.ok(shot.dispatched&&!shot.uncertain)
  assert.equal(calls[0].deliveryMode,'background')
  assert.equal(calls[0].amount,6n)
  assert.equal(calls[0].x,63)
  assert.equal(calls[0].y,44)
  assert.deepEqual(f.state.inputs,[])
})
test('仅明确拒绝后台时切到前台，遮挡时复核一次且不重复激活',async()=>{
  let attempts=0
  const states=[]
  const f=fixture({click:async()=>({effect:4,error:{code:'background_unavailable'}}),
    prepare:async state=>{states.push(state)},
    interact:({action})=>action==='pointerInput'&&++attempts===1?{dispatched:false,obstructed:true}:undefined})
  const {ref}=await f.screenshot(w)
  const shot=await f.act(w,{action:'click_at',ref,x:3,y:4})
  assert.equal(shot.dispatched,true)
  assert.deepEqual(states,['background','foreground','obstructed'])
  assert.deepEqual(f.state.inputs.map(([action])=>action),['focus','pointerInput','pointerInput'])
})
test('后台部分执行、结果待核对或抛出超时都不能重发前台点击',async()=>{
  for(const effect of [1,2,3,'timeout']){
    let clicks=0
    const f=fixture({click:async()=>{
      clicks++
      if(effect==='timeout')throw Error('timeout')
      return {effect}
    }})
    const {ref}=await f.screenshot(w)
    const action=f.act(w,{action:'click_at',ref,x:4,y:4})
    if(effect==='timeout')await assert.rejects(action,/不要重放/)
    else assert.equal((await action).uncertain,true)
    assert.equal(clicks,1)
    assert.deepEqual(f.state.inputs,[])
  }
})
test('坐标和控件拖放都在原生请求中保留源文件引用与各自的目标',async()=>{
  const f=fixture()
  const {ref}=await f.screenshot(w,'bottom_right')
  const drop={action:'drop_file',sourceRef:'picked-file'}
  const result=await f.act(w,{...drop,ref,x:11,y:9})
  assert.equal(result.dispatched,true)
  assert.equal(f.state.lastRequest.query,drop.sourceRef)
  assert.equal(f.state.lastRequest.text,'142,98')
  assert.equal(f.state.lastRequest.ref,undefined)
  const control=nativeRequest(w,{...drop,ref:'target'},false)
  assert.equal(control.query,drop.sourceRef)
  assert.equal(control.ref,'target')
  assert.throws(()=>nativeRequest(w,{action:'drop_file',query:'stale'},false),/源文件引用/)
})
test('相同画面仅更新引用，换区、窗口移动和强制刷新均返回完整区域',async()=>{
  const f=fixture()
  const first=await f.screenshot(w)
  const second=await f.screenshot(w,'window',true)
  assert.deepEqual(second.delta,{baseRef:first.ref,unchanged:true})
  assert.notEqual(second.ref,first.ref)
  assert.equal(second.image,undefined)
  assert.ok((await f.screenshot(w,'window',false)).image)
  assert.ok((await f.screenshot(w,'bottom_right',true)).image)
  f.state.moved=30
  assert.ok((await f.screenshot(w,'bottom_right',true)).image)
})
test('变化框使用原区域相对坐标，不包含区域外像素，禁止跨进程或窗口复用',()=>{
  const {changes}=require('./cu/vision.cjs')
  const create=()=>({ref:'base',windowId:7n,pid:4,region:'bottom_right',left:100,top:60,width:100,height:60,
    bounds:{x:0,y:0,width:200,height:120},pixels:{width:200,height:120,data:Buffer.alloc(200*120*4)}})
  const a=create(),b=create()
  b.pixels.data[0]=81
  assert.equal(changes(a,b).unchanged,true)
  b.pixels.data[(90*200+150)*4]=12
  assert.deepEqual(changes(a,b),{baseRef:'base',x:26,y:6,width:49,height:49})
  assert.equal(changes(a,{...b,pid:8}),undefined)
  assert.equal(changes(a,{...b,windowId:3n}),undefined)
  b.pixels.data.fill(255)
  assert.equal(changes(a,b),undefined)
})
test('局部图拖拽换算两个端点与滚动方向，移动后不向新位置发送输入',async()=>{
  const f=fixture()
  const shot=await f.screenshot(w,'bottom_right')
  const drag=await f.act(w,{action:'drag',x:1,y:1,x2:55,y2:32,ref:shot.ref})
  assert.deepEqual(f.state.inputs,[['focus',undefined],['pointerInput','122,82,230,144,0,1']])
  const wheel=await f.act(w,{action:'scroll_at',ref:drag.ref,x:3,y:4,amount:6,direction:'down'})
  assert.deepEqual(f.state.inputs.at(-1),['pointerInput','126,88,126,88,1,-6'])
  f.state.moved=200
  const retry=await f.act(w,{action:'drag',x:0,y:1,x2:55,y2:32,ref:wheel.ref})
  assert.equal(retry.retry,true)
  assert.equal(retry.region,'bottom_right')
  assert.equal(f.state.inputs.filter(([op])=>op==='pointerInput').length,2)
})
test('窗口移动或点击处画面改变，拒绝点击并使旧图失效',async()=>{
  for(const change of ['shade','moved']){
    const f=fixture()
    const {ref}=await f.screenshot(w)
    const input={action:'click_at',ref,x:31,y:18}
    f.state[change]=70
    assert.equal((await f.act(w,input)).retry,true)
    f.state[change]=0
    assert.equal((await f.act(w,input)).retry,true)
    assert.equal(f.state.clicks.length,0)
    f.state.bad=true
    await assert.rejects(f.screenshot(w),/无法核实/)
  }
})
test('局部截图的双击只发给绑定窗口，操作返回全新截图',async()=>{
  const f=fixture()
  const {ref}=await f.screenshot(w,'bottom_right')
  assert.deepEqual(f.state.crop,[60,40,60,40,0,0])
  const result=await f.act(w,{action:'double_click_at',ref,x:11,y:9})
  assert.ok(result.dispatched&&result.image&&result.ref!==ref)
  const [click]=f.state.clicks
  assert.deepEqual(click.position,{x:71,y:49})
  assert.deepEqual(click.target,{pid:7,windowId:54})
  assert.equal(click.deliveryMode,'background')
  assert.equal(click.count,2)
})
