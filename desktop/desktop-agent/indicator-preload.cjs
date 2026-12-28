const {ipcRenderer,contextBridge}=require('electron')
window.addEventListener('DOMContentLoaded',()=>{
  const action=document.getElementById('action')
  const running=action.textContent
  const labels={observe:'正在观察',background:'正在后台操作',thinking:'正在思考',
    foreground:'正在操控鼠标和键盘',waiting:'正在等待你操作完成',assist:'需要人工协助',paused:'已暂停'}
  let state,paused=false,target=''
  function render(){
    const label=paused&&state!=='assist'?'已暂停':labels[state]||running
    action.textContent=target?label+' · '+target:label
    document.body.dataset.activity=paused?'paused':state||''
  }
  ipcRenderer.on('cu-target',(_,value)=>{target=value;render()})
  ipcRenderer.on('cu-activity',(_,value)=>{
    if(Object.hasOwn(labels,value)){state=value;render()}
  })
  ipcRenderer.on('cu-paused',(_,value)=>{paused=value;render()})
})
contextBridge.exposeInMainWorld('listenPointer',fn=>{
  ipcRenderer.on('cu-pointer',(_event,point)=>fn(point))
})
