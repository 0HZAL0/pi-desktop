const path=require('node:path')
function choose(owner,signal,data){
  const {BrowserWindow}=require('electron')
  signal.throwIfAborted()
  const picker=new BrowserWindow({parent:owner,modal:true,show:false,width:570,height:600,
    minWidth:440,minHeight:420,autoHideMenuBar:true,title:'Computer Use · 选择窗口',
    webPreferences:{preload:path.join(__dirname,'choose-preload.cjs'),contextIsolation:true,
      sandbox:true,nodeIntegration:false,devTools:false,partition:'pi-cu-choice'}})
  const page=picker.webContents
  page.setWindowOpenHandler(()=>({action:'deny'}))
  page.on('will-navigate',e=>e.preventDefault())
  return new Promise(resolve=>{
    let choice
    const close=()=>{if(!picker.isDestroyed())picker.destroy()}
    signal.addEventListener('abort',close,{once:true})
    picker.once('closed',()=>{
      signal.removeEventListener('abort',close)
      resolve(choice)
    })
    page.once('render-process-gone',close)
    page.ipc.once('choose-window',(_,index)=>{
      if(Number.isSafeInteger(index))choice=data.windows[index]
      close()
    })
    picker.loadFile(path.join(__dirname,'choose.html')).then(()=>{
      if(picker.isDestroyed())return
      page.send('windows',data)
      picker.show()
    }).catch(close)
  })
}
module.exports={choose}
