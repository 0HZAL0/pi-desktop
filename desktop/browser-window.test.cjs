const {test}=require('node:test')
const assert=require('node:assert/strict')
const {EventEmitter}=require('node:events')
const workspace=require('./browser/window.cjs')

function surface(){
  const w=new EventEmitter()
  w.webContents=new EventEmitter()
  w.webContents.setWindowOpenHandler=handler=>{w.open=handler}
  w.webContents.send=(type,event)=>w.emit(type,event)
  w.getBackgroundColor=()=>'#191919'
  w.isDestroyed=()=>!!w.destroyed
  w.destroy=()=>{w.destroyed=true;w.emit('closed')}
  w.setMenu=value=>{w.menu=value}
  return w
}
const guard=wc=>{wc.guarded=true}

test('工作面板只允许当前窗口一次性打开空白页，拒绝其他导航和过期请求',t=>{
  t.mock.timers.enable({apis:['Date'],now:100})
  const a=surface(),b=surface()
  for(const win of [a,b])workspace.install(win,{guard})
  const blank={url:'about:blank',frameName:'pi-workspace'}
  assert.equal(a.open(blank).action,'deny')
  const pending={...blank,frameName:workspace.prepare(a)}
  assert.equal(b.open(pending).action,'deny')
  assert.equal(a.open({...pending,url:'https://example.invalid/'}).action,'deny')
  assert.equal(a.open({...pending,postBody:{}}).action,'deny')
  t.mock.timers.tick(6000)
  assert.equal(a.open(pending).action,'deny')
  const request={...blank,frameName:workspace.prepare(a)}
  const {action,overrideBrowserWindowOptions:options}=a.open(request)
  assert.equal(action,'allow')
  assert.equal(a.open(request).action,'deny')
  const prefs=options.webPreferences
  assert.ok(prefs.sandbox&&prefs.contextIsolation&&prefs.webSecurity&&!prefs.nodeIntegration&&!prefs.webviewTag)
  assert.equal(options.show,false)
})

test('独立窗口保留导航限制，关闭时只归还一次，主窗口退出时不遗留子窗口',()=>{
  const win=surface(),events=[]
  workspace.install(win,{guard})
  win.on('pi-event',e=>events.push(e))
  let released=0
  const open=()=>{
    const frameName=workspace.prepare(win,()=>released++)
    assert.equal(win.open({url:'about:blank',frameName}).action,'allow')
    const child=surface()
    win.webContents.emit('did-create-window',child,{frameName})
    assert.equal(workspace.current(win),child)
    assert.equal(child.open({url:'about:blank',frameName}).action,'deny')
    assert.equal(child.webContents.guarded,true)
    assert.throws(()=>workspace.prepare(win),/已打开/)
    return child
  }
  const first=open()
  first.emit('close');first.destroy()
  assert.equal(released,1)
  assert.equal(events.length,1)
  assert.equal(events[0].type,'workspace-window-closed')
  assert.equal(workspace.current(win),null)
  const second=open()
  win.destroy()
  assert.equal(released,2)
  assert.ok(second.destroyed)
  assert.equal(events.length,1)
})
