const path=require('node:path')

// Only this isolated renderer can resume the worker. No tool action or page
// in the target app can acknowledge a takeover.
async function show({signal,pause,resume,stop}){
  const {BrowserWindow,screen}=require('electron')
  signal.throwIfAborted()
  const area=screen.getPrimaryDisplay().workArea
  const width=392,height=78
  const bar=new BrowserWindow({width,height,x:area.x+area.width-width-14,y:area.y+area.height-height-14,
    title:'Pi · 电脑操作',show:false,frame:false,resizable:false,focusable:false,skipTaskbar:true,
    minimizable:false,maximizable:false,fullscreenable:false,backgroundColor:'#20232a',
    webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,devTools:false,disableDialogs:true,
      partition:'pi-cu-controls',preload:path.join(__dirname,'controls-preload.cjs')}})
  const page=bar.webContents
  const events=['display-added','display-removed','display-metrics-changed']
  function keepVisible(){
    if(bar.isDestroyed())return
    const bounds=bar.getBounds()
    if(screen.getAllDisplays().some(({workArea:a})=>bounds.x>=a.x&&bounds.y>=a.y&&
      bounds.x+bounds.width<=a.x+a.width&&bounds.y+bounds.height<=a.y+a.height))return
    const a=screen.getPrimaryDisplay().workArea
    bar.setPosition(a.x+Math.max(0,a.width-width-14),a.y+Math.max(0,a.height-height-14))
  }
  for(const event of events)screen.on(event,keepVisible)
  const close=()=>{if(!bar.isDestroyed())bar.destroy()}
  signal.addEventListener('abort',close,{once:true})
  bar.once('closed',()=>{
    for(const event of events)screen.removeListener(event,keepVisible)
    signal.removeEventListener('abort',close)
    if(!signal.aborted)stop()
  })
  page.once('render-process-gone',close)
  bar.once('hide',()=>{if(!signal.aborted)stop()})
  page.on('will-navigate',e=>e.preventDefault())
  page.setWindowOpenHandler(()=>({action:'deny'}))
  page.ipc.on('cu-command',(event,command)=>{
    if(signal.aborted||event.senderFrame!==page.mainFrame)return
    if(command==='pause')pause()
    if(command==='resume')resume()
    if(command==='stop')stop()
  })
  try{
    bar.setAlwaysOnTop(true,'screen-saver')
    await bar.loadFile(path.join(__dirname,'controls.html'))
    signal.throwIfAborted()
    bar.showInactive()
    if(!bar.isVisible())throw Error('接管控制条不可见')
    const state=(paused,reason)=>{if(!bar.isDestroyed())page.send('cu-state',{paused,reason})}
    state.progress=budget=>{if(!bar.isDestroyed())page.send('cu-budget',budget)}
    return state
  }catch(e){close();throw e}
}
module.exports={show}
