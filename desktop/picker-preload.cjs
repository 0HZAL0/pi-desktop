const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('pick',(op,value)=>ipcRenderer.invoke('picker',op,value))
