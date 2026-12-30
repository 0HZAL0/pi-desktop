// A detached workspace is a second surface for the same trusted renderer.
// Only the owner's top frame can request a single, short-lived blank window.
// External pages and preview frames keep their existing navigation restrictions.
const {randomUUID}=require('node:crypto')
const states=new WeakMap()
function install(win,{icon,guard}){
  const state={child:null,token:null}
  states.set(win,state)
  win.webContents.setWindowOpenHandler(({url,frameName,postBody})=>{
    if(url!=='about:blank'||postBody||state.child||!state.token||frameName!==state.token||Date.now()>state.until)return {action:'deny'}
    state.token=null
    return {action:'allow',overrideBrowserWindowOptions:{
      icon,show:false,width:920,height:740,minWidth:400,minHeight:340,title:'Pi Desktop · 工作面板',
      titleBarStyle:'default',titleBarOverlay:false,backgroundColor:win.getBackgroundColor(),
      webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,
        webviewTag:false,navigateOnDragDrop:false,disableDialogs:true}
    }}
  })
  win.webContents.on('did-create-window',(child,{frameName})=>{
    state.child=child
    child.setMenu(null)
    child.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    guard(child.webContents)
    const release=()=>{
      if(state.child!==child)return
      state.child=null
      state.release?.()
      if(!win.isDestroyed())win.webContents.send('pi-event',{type:'workspace-window-closed',token:frameName})
    }
    child.once('close',release)
    child.once('closed',release)
  })
  win.once('closed',()=>{
    if(state.child&&!state.child.isDestroyed())state.child.destroy()
    states.delete(win)
  })
}
function prepare(win,release){
  const state=states.get(win)
  if(!state||state.child)throw Error('工作面板窗口已打开')
  state.token='pi-workspace-'+randomUUID()
  state.until=Date.now()+5000
  state.release=release
  return state.token
}
function current(win){
  const child=states.get(win)?.child
  return child&&!child.isDestroyed()?child:null
}
module.exports={install,prepare,current}
