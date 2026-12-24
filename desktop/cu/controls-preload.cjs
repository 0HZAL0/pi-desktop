const {ipcRenderer}=require('electron')
window.addEventListener('DOMContentLoaded',()=>{
  const button=document.getElementById('resume')
  const hint=document.getElementById('hint')
  ipcRenderer.on('cu-state',(_,{reason,revision})=>{
    hint.textContent=reason||'处理完成后点击继续'
    button.disabled=false
    button.onclick=()=>{
      button.disabled=true
      ipcRenderer.send('cu-resume',revision)
    }
  })
})
