const {contextBridge,ipcRenderer,webUtils}=require('electron')
contextBridge.exposeInMainWorld('pi',{
  filePath:file=>webUtils.getPathForFile(file),
  call:(type,arg)=>ipcRenderer.invoke('pi',type,arg),
  listen:fn=>ipcRenderer.on('pi-event',(_,e)=>fn(e))
})
