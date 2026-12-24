const test=require('node:test')
const assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const {setImmediate:tick}=require('node:timers/promises')
const {showIndicator,modelLabel,locate}=require('./cu/indicator.cjs')

function setup(load=async()=>{}){
  const screen=new EventEmitter(),owner=new EventEmitter()
  const job=new AbortController(),created=[]
  screen.getPrimaryDisplay=()=>screen.displays[0]
  screen.screenToDipPoint=({x,y})=>({x:x/1.5,y:y/1.5})
  screen.getDisplayNearestPoint=({x})=>x<0?screen.displays.at(-1):screen.displays[0]
  owner.webContents=new EventEmitter()
  owner.isDestroyed=()=>false
  screen.displays=[{id:1,bounds:{x:0,y:0,width:1920,height:1080}}]
  screen.getAllDisplays=()=>screen.displays
  class BrowserWindow extends EventEmitter{
    constructor(opts){
      super()
      this.opts=opts
      this.webContents=new EventEmitter()
      this.webContents.setWindowOpenHandler=()=>{}
      this.webContents.send=(key,value)=>{
        if(key==='cu-activity')this.activity=value
        if(key==='cu-paused')this.paused=value
        if(key==='cu-pointer')this.point=value
      }
      created.push(this)
    }
    setBounds(rect){this.bounds=rect}
    setAlwaysOnTop(on){this.top=on}
    setIgnoreMouseEvents(on){this.passive=on}
    loadFile(file,options){this.query=options.query;return load()}
    showInactive(){this.shown=true}
    isVisible(){return this.shown&&!this.destroyed}
    isDestroyed(){return !!this.destroyed}
    destroy(){this.destroyed=true;this.emit('closed')}
  }
  return {owner,job,screen,created,start:()=>showIndicator({owner,job,model:' Pi \n 测试\u202e  ',observe:true},{BrowserWindow,screen})}
}
test('CU 提示层随显示器热插拔、负坐标和缩放变化更新，释放监听',async()=>{
  const {owner,job,screen,created,start}=setup()
  const close=await start()
  const first=created[0]
  assert.equal(first.passive,true)
  assert.equal(first.opts.focusable,false)
  assert.equal(first.opts.skipTaskbar,true)
  assert.deepEqual(first.query,{model:'Pi 测试',observe:'1'})
  const other={id:5,bounds:{x:-1600,y:-120,width:1600,height:900}}
  close.activity('waiting')
  assert.equal(first.activity,'waiting')
  close.activity('assist')
  close.paused(true)
  assert.equal(first.paused,true)
  screen.displays.push(other)
  screen.emit('display-added')
  await tick()
  assert.equal(created[1].isVisible(),true)
  assert.equal(created[1].paused,true)
  assert.equal(created[1].activity,'assist')
  close.paused(false)
  assert.ok(created.every(w=>w.paused===false))
  close.pointer({x:-150,y:150,phase:'move'})
  assert.equal(first.point,null)
  assert.deepEqual(created[1].point,{x:1500,y:220,phase:'move'})
  for(const x of [-30000,Infinity,NaN,null])assert.equal(locate(screen,{x,y:30,phase:'move'}),null)
  close.pointer(null)
  assert.deepEqual(first.point,{phase:'dock'})
  assert.deepEqual(created[1].bounds,other.bounds)
  other.bounds={x:-1280,y:-96,width:1280,height:720}
  screen.emit('display-metrics-changed')
  assert.deepEqual(created[1].bounds,other.bounds)
  screen.displays.shift()
  screen.emit('display-removed')
  assert.equal(first.isDestroyed(),true)
  assert.equal(job.signal.aborted,false)
  close()
  assert.ok(created.every(w=>w.isDestroyed()))
  assert.deepEqual(screen.eventNames(),[])
  assert.deepEqual(owner.eventNames(),[])
  assert.deepEqual(owner.webContents.eventNames(),[])
})
test('聊天任务转发 Esc 来源，区分键盘急停与手动停止',async()=>{
  const {createPool}=require('./runs.cjs')
  const sources=[]
  const pool=createPool(()=>({actions:{abort:source=>sources.push(source)}}),{})
  await pool.actions.abort('escape')
  await pool.actions.abort()
  assert.deepEqual(sources,['escape',undefined])
})
test('CU 提示层未就绪时取消或加载失败，销毁窗口且不闪现',async()=>{
  const {promise,resolve}=Promise.withResolvers()
  const pending=setup(()=>promise)
  const opening=pending.start()
  pending.job.abort()
  resolve()
  await assert.rejects(opening,/aborted/i)
  assert.equal(pending.created[0].isDestroyed(),true)
  assert.equal(pending.created[0].shown,undefined)
  const broken=setup(async()=>{throw Error('failed')})
  await assert.rejects(broken.start(),/任务未启动/)
  assert.ok(broken.created[0].isDestroyed())
  const cancelled=setup()
  cancelled.job.abort()
  await assert.rejects(cancelled.start())
  assert.equal(cancelled.created.length,0)
})
test('CU 主窗口崩溃或提示层崩溃时停止任务，旧窗口不能终止新任务',async()=>{
  for(const host of [true,false]){
    const {owner,job,created,start}=setup()
    await start()
    const source=host?owner:created[0]
    source.webContents.emit('render-process-gone')
    assert.ok(job.signal.aborted&&created[0].isDestroyed())
  }
  assert.equal(modelLabel('\n '),'Pi')
  assert.ok(modelLabel('A'.repeat(500)).length<=180)
})
