const {ipcRenderer,contextBridge}=require('electron')
window.addEventListener('DOMContentLoaded',()=>{
  const action=document.getElementById('action')
  const running=action.textContent
  ipcRenderer.on('cu-paused',(_,paused)=>{action.textContent=paused?'已暂停':running})
})
contextBridge.exposeInMainWorld('listenPointer',fn=>{
  ipcRenderer.on('cu-pointer',(_event,point)=>fn(point))
})
