const path=require('node:path')

// Only this isolated renderer can resume the worker. No tool action or page
// in the target app can acknowledge a takeover.
async function show({signal,pause,resume,stop}){
  const {BrowserWindow,screen}=require('electron')
  signal.throwIfAborted()
  const area=screen.getPrimaryDisplay().workArea
  const width=366,height=58
  const bar=new BrowserWindow({width,height,x:area.x+area.width-width-14,y:area.y+area.height-height-14,
    title:'Pi · 电脑操作',show:false,frame:false,resizable:false,focusable:false,skipTaskbar:true,
    minimizable:false,maximizable:false,fullscreenable:false,backgroundColor:'#20232a',
    webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,devTools:false,disableDialogs:true,
      partition:'pi-cu-controls',preload:path.join(__dirname,'controls-preload.cjs')}})
  const page=bar.webContents
  const close=()=>{if(!bar.isDestroyed())bar.destroy()}
  signal.addEventListener('abort',close,{once:true})
  bar.once('closed',()=>{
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
    return (paused,reason)=>{if(!bar.isDestroyed())page.send('cu-state',{paused,reason})}
  }catch(e){close();throw e}
}
module.exports={show}
