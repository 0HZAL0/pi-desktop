const {ipcRenderer,contextBridge}=require('electron')
contextBridge.exposeInMainWorld('listenPointer',fn=>{
  ipcRenderer.on('cu-pointer',(_event,point)=>fn(point))
})
