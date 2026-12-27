const path=require('node:path')

// Leave the full-screen indicator click-through. Only this small window
// accepts a resume click, and only for the currently displayed pause.
async function show({signal,resume,stop,notify}){
  const {BrowserWindow,screen}=require('electron')
  signal.throwIfAborted()
  function bounds(){
    const area=(target?screen.getDisplayNearestPoint(screen.screenToDipPoint(target)):screen.getPrimaryDisplay()).bounds
    const width=Math.min(344,area.width),height=68
    // Match the top offset and height of desktop-agent/indicator.html.
    const top=Math.max(12,Math.min(38,area.height*.038))
    const bottom=top+(area.width<=540?34:40)
    return {width,height,x:area.x+Math.round((area.width-width)/2),y:area.y+Math.round(bottom)+6}
  }
  let target
  const bar=new BrowserWindow({...bounds(),title:'Pi · 电脑操作',show:false,frame:false,resizable:false,
    focusable:false,skipTaskbar:true,minimizable:false,maximizable:false,fullscreenable:false,
    transparent:true,hasShadow:false,backgroundColor:'#00000000',roundedCorners:false,
    webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,devTools:false,disableDialogs:true,
      partition:'pi-cu-controls',preload:path.join(__dirname,'controls-preload.cjs')}})
  const page=bar.webContents
  const events=['display-added','display-removed','display-metrics-changed']
  let paused=false,requested=false,revision=0
  function reposition(){
    if(!bar.isDestroyed())bar.setBounds(bounds())
  }
  for(const event of events)screen.on(event,reposition)
  const close=()=>{if(!bar.isDestroyed())bar.destroy()}
  signal.addEventListener('abort',close,{once:true})
  bar.once('closed',()=>{
    for(const event of events)screen.removeListener(event,reposition)
    signal.removeEventListener('abort',close)
    if(!signal.aborted)stop()
  })
  page.once('render-process-gone',close)
  bar.on('hide',()=>{if(paused&&!signal.aborted)stop()})
  page.on('will-navigate',e=>e.preventDefault())
  page.setWindowOpenHandler(()=>({action:'deny'}))
  page.ipc.on('cu-resume',(event,id)=>{
    if(signal.aborted||event.senderFrame!==page.mainFrame||!paused||requested||id!==revision)return
    requested=true
    resume()
  })
  page.ipc.on('cu-stop',(event,id)=>{
    if(!signal.aborted&&event.senderFrame===page.mainFrame&&paused&&id===revision)stop()
  })
  try{
    bar.setAlwaysOnTop(true,'screen-saver')
    await bar.loadFile(path.join(__dirname,'controls.html'))
    signal.throwIfAborted()
    const update=(next,reason,manual=false)=>{
      if(bar.isDestroyed()||signal.aborted||paused===next)return
      paused=next
      if(!paused){bar.hide();return}
      requested=false
      page.send('cu-state',{reason,revision:++revision})
      reposition()
      bar.showInactive()
      if(!bar.isVisible())return stop()
      if(!manual)notify?.()
    }
    update.target=point=>{
      if(Number.isFinite(point?.x)&&Number.isFinite(point?.y))target={x:Math.round(point.x),y:Math.round(point.y)}
    }
    return update
  }catch(e){close();throw e}
}
module.exports={show}
