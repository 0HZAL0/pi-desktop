const {ipcRenderer}=require('electron')
window.addEventListener('DOMContentLoaded',()=>{
  const by=id=>document.getElementById(id)
  let deadline,budget
  function refresh(){
    if(!budget)return
    const left=Math.max(0,Math.ceil((deadline-Date.now())/1000))
    const clock=Math.floor(left/60)+':'+String(left%60).padStart(2,'0')
    by('budget').textContent=(budget.batchStep?'批量 '+budget.batchStep+' · ':'')+'剩余 '+budget.remaining+' 步 · '+clock
  }
  ipcRenderer.on('cu-budget',(_,next)=>{
    budget=next
    deadline=Date.now()+next.secondsRemaining*1000
    refresh()
  })
  setInterval(refresh,1000)
  for(const id of ['pause','resume','stop'])by(id).onclick=()=>ipcRenderer.send('cu-command',id)
  ipcRenderer.on('cu-state',(_,state)=>{
    by('label').textContent=state.paused?'已暂停 · 请接管':'Pi 正在操作电脑'
    by('hint').textContent=state.reason||'动鼠标或按键可暂停'
    by('pause').disabled=state.paused
    by('resume').disabled=!state.paused
  })
})
