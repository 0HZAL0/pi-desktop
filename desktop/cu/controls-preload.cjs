const {ipcRenderer}=require('electron')
window.addEventListener('DOMContentLoaded',()=>{
  const by=id=>document.getElementById(id)
  for(const id of ['pause','resume','stop'])by(id).onclick=()=>ipcRenderer.send('cu-command',id)
  ipcRenderer.on('cu-state',(_,state)=>{
    by('label').textContent=state.paused?'已暂停 · 请接管':'Pi 正在操作电脑'
    by('hint').textContent=state.reason||'动鼠标或按键可暂停'
    by('pause').disabled=state.paused
    by('resume').disabled=!state.paused
  })
})
