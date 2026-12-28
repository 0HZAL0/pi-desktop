const path=require('node:path')
const events=['display-added','display-removed','display-metrics-changed']

function modelLabel(model){
  return String(model||'').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ')
    .replace(/\s+/g,' ').trim().slice(0,180)||'Pi'
}

// Worker coordinates are physical pixels. Electron display bounds are in DIPs.
function locate(screen,point){
  const {x,y,phase}=point||{}
  if(!['move','click','fill','drag','down','up'].includes(phase)||
    ![x,y].every(n=>Number.isFinite(n)&&Math.abs(n)<1000000))return null
  const p=screen.screenToDipPoint({x:Math.round(x),y:Math.round(y)})
  const {id,bounds}=screen.getDisplayNearestPoint(p)
  const local={x:p.x-bounds.x,y:p.y-bounds.y,phase}
  if(local.x<0||local.y<0||local.x>=bounds.width||local.y>=bounds.height)return null
  return {id,local}
}

// One passive surface per display. No main app preload, tool access or task data.
async function showIndicator({owner,job,model,observe,front=false,border=true,pointerEnabled=true,animations=true},electron=require('electron')){
  const {screen,BrowserWindow}=electron
  const {signal}=job
  signal.throwIfAborted()
  if(owner.isDestroyed())throw Error('任务窗口已关闭')
  const contents=owner.webContents
  const surfaces=new Map()
  let closed=false,paused=false,activity,dockTimer
  let target=''
  close.target=value=>{
    const next=value?modelLabel(value).slice(0,32):''
    if(closed||target===next)return
    target=next
    for(const {win} of surfaces.values())if(!win.isDestroyed())win.webContents.send('cu-target',target)
  }
  close.activity=state=>{
    if(closed||activity===state)return
    const wasBackground=activity==='background'
    activity=state
    for(const {win} of surfaces.values()){
      if(!win.isDestroyed())win.webContents.send('cu-activity',state)
    }
    // The background cursor annotates a target. Return it to the banner
    // when waiting, thinking, or handing control back to the user.
    if(wasBackground&&state==='observe')dockTimer=setTimeout(()=>pointer(null),460)
    else if(!dockTimer||!['observe','thinking'].includes(state))pointer(null)
  }
  close.paused=value=>{
    if(closed||value===paused)return
    paused=value
    for(const {win} of surfaces.values()){
      if(!win.isDestroyed())win.webContents.send('cu-paused',paused)
    }
  }
  function pointer(point){
    clearTimeout(dockTimer)
    dockTimer=undefined
    if(closed)return
    try{
      const found=locate(screen,point)
      const id=found?.id??screen.getPrimaryDisplay().id
      for(const [key,{win}] of surfaces){
        if(!win.isDestroyed()&&win.isVisible())
          win.webContents.send('cu-pointer',key===id?(found?.local||{phase:'dock'}):null)
      }
    }catch{stop()}
  }
  close.pointer=pointer
  function close(){
    if(closed)return
    closed=true
    clearTimeout(dockTimer)
    signal.removeEventListener('abort',close)
    owner.removeListener('closed',stop)
    contents.removeListener('render-process-gone',stop)
    contents.removeListener('did-start-loading',stop)
    for(const event of events)screen.removeListener(event,changed)
    for(const {win} of surfaces.values())if(!win.isDestroyed())win.destroy()
    surfaces.clear()
  }
  function stop(){
    if(!closed)job.abort()
  }
  function create({id,bounds}){
    const win=new BrowserWindow({...bounds,show:false,frame:false,transparent:true,
      backgroundColor:'#00000000',hasShadow:false,focusable:false,skipTaskbar:true,
      resizable:false,movable:false,minimizable:false,maximizable:false,fullscreenable:false,
      enableLargerThanScreen:true,roundedCorners:false,
      webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,devTools:false,
        preload:path.join(__dirname,'indicator-preload.cjs'),disableDialogs:true,partition:'pi-cu-indicator'}})
    const entry={win}
    surfaces.set(id,entry)
    const current=()=>!closed&&surfaces.get(id)===entry
    const lost=()=>{if(current())stop()}
    win.once('closed',lost)
    win.once('hide',lost)
    win.webContents.once('render-process-gone',lost)
    win.webContents.on('will-navigate',e=>e.preventDefault())
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    win.setIgnoreMouseEvents(true)
    win.setAlwaysOnTop(true,'screen-saver')
    win.setBounds(bounds)
    const query={...(!animations?{motion:'0'}:{}),...(!border?{border:'0'}:{}),...(!pointerEnabled?{pointer:'0'}:{}),model:modelLabel(model),observe:observe?'1':'0',...(front?{front:'1'}:{})}
    entry.ready=win.loadFile(path.join(__dirname,'indicator.html'),{query}).then(()=>{
      if(!current())return
      if(target)win.webContents.send('cu-target',target)
      if(activity)win.webContents.send('cu-activity',activity)
      if(paused)win.webContents.send('cu-paused',true)
      win.showInactive()
      if(!win.isVisible())throw Error('提示层不可见')
    }).catch(error=>{if(current())throw error})
    return entry
  }
  async function sync(){
    const displays=screen.getAllDisplays()
    if(!displays.length)throw Error('未检测到显示器')
    for(const [id,{win}] of surfaces){
      if(displays.some(d=>d.id===id))continue
      surfaces.delete(id)
      if(!win.isDestroyed())win.destroy()
    }
    const pending=[]
    for(const display of displays){
      const entry=surfaces.get(display.id)
      if(entry)entry.win.setBounds(display.bounds)
      pending.push((entry||create(display)).ready)
    }
    await Promise.all(pending)
    pointer(null)
  }
  function changed(){if(!closed)sync().catch(stop)}
  signal.addEventListener('abort',close,{once:true})
  owner.once('closed',stop)
  contents.once('render-process-gone',stop)
  contents.once('did-start-loading',stop)
  for(const event of events)screen.on(event,changed)
  try{
    await sync()
    signal.throwIfAborted()
    return close
  }catch{
    close()
    signal.throwIfAborted()
    throw Error('无法显示电脑操控提示，任务未启动')
  }
}
module.exports={showIndicator,modelLabel,locate}
