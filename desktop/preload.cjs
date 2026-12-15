const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('pi',{
  call:(type,arg)=>ipcRenderer.invoke('pi',type,arg),
  listen:fn=>ipcRenderer.on('pi-event',(_,e)=>fn(e))
})
