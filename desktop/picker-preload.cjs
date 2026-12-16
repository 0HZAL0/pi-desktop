const {contextBridge,ipcRenderer,webUtils}=require('electron')
contextBridge.exposeInMainWorld('pick',(op,value)=>{
  if(op==='drop')value=value.map(file=>webUtils.getPathForFile(file))
  return ipcRenderer.invoke('picker',op,value)
})
