const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('unlock',password=>ipcRenderer.invoke('portable:unlock',password))
