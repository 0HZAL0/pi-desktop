const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('freefall',{
  catalog:()=>ipcRenderer.invoke('catalog'),
  windows:()=>ipcRenderer.invoke('windows'),
  selected:(id,action,text,model)=>ipcRenderer.invoke('selected',id,action,text,model),
  run:(id,model)=>ipcRenderer.invoke('run',id,model),
  stop:()=>ipcRenderer.send('stop'),
  progress:fn=>ipcRenderer.on('progress',(_,status)=>fn(status))
})
