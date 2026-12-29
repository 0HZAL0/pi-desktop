const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('pick',op=>ipcRenderer.invoke('picker',op))
