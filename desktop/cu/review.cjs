const path=require('node:path')
function review(owner,signal,data){
  signal.throwIfAborted()
  const {BrowserWindow}=require('electron')
  const modal=new BrowserWindow({parent:owner,modal:true,show:false,width:860,height:650,minWidth:480,minHeight:360,
    autoHideMenuBar:true,title:'确认发送截图',webPreferences:{preload:path.join(__dirname,'review-preload.cjs'),
      contextIsolation:true,sandbox:true,nodeIntegration:false,devTools:false,partition:'pi-cu-review'}})
  const page=modal.webContents
  page.setWindowOpenHandler(()=>({action:'deny'}))
  page.on('will-navigate',e=>e.preventDefault())
  return new Promise(resolve=>{
    let result
    const close=()=>{if(!modal.isDestroyed())modal.destroy()}
    signal.addEventListener('abort',close,{once:true})
    modal.once('closed',()=>{signal.removeEventListener('abort',close);resolve(result)})
    page.once('render-process-gone',close)
    page.ipc.once('review-result',(event,value)=>{
      if(event.senderFrame===page.mainFrame&&value&&typeof value.image==='string'&&value.image.length<=24*1024*1024&&
        /^iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(value.image))result=value
      close()
    })
    modal.loadFile(path.join(__dirname,'review.html')).then(()=>{
      if(!modal.isDestroyed()){page.send('review-image',data);modal.show()}
    }).catch(close)
  })
}
module.exports={review}
