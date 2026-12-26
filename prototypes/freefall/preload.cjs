const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('freefall',{
  catalog:()=>ipcRenderer.invoke('catalog'),
  windows:()=>ipcRenderer.invoke('windows'),
  bind:id=>ipcRenderer.invoke('bind',id),
  unbind:()=>ipcRenderer.send('unbind'),
  selected:(id,action,text,model,index)=>ipcRenderer.invoke('selected',id,action,text,model,index),
  run:(id,model)=>ipcRenderer.invoke('run',id,model),
  stop:()=>ipcRenderer.send('stop'),
  progress:fn=>ipcRenderer.on('progress',(_,status)=>fn(status))
})
