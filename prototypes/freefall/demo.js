const el=id=>document.getElementById(id)
const log=text=>{
  el('log').textContent+=text+'\n'
  el('log').scrollTop=el('log').scrollHeight
}
window.ready=window.freefall.catalog().then(({examples,models})=>{
  const task=el('task'),model=el('model'),run=el('run'),stop=el('stop')
  for(const [id,example] of Object.entries(examples))task.add(new Option(example.title,id))
  task.add(new Option('选择已有窗口','existing'))
  for(const name of models)model.add(new Option(name,name))
  const action=el('action'),target=el('window'),value=el('value')
  const refresh=async()=>{
    target.replaceChildren(new Option('请点选目标',''))
    action.value='inspect'
    value.value=''
    action.onchange()
    try{
      const list=await window.freefall.windows()
      for(const item of list)target.add(new Option(item.label,item.id))
      if(!list.length)log('请先打开一个写字板窗口，然后刷新')
    }catch{log('无法获取窗口，请检查原生助手')}
  }
  el('refresh').onclick=refresh
  action.onchange=()=>{value.hidden=!['background','type'].includes(action.value)}
  target.onchange=()=>{action.value='inspect';value.value='';action.onchange()}
  task.onchange=()=>{
    const selected=task.value==='existing'
    el('selection').style.display=selected?'flex':'none'
    el('selection').hidden=el('permissions').hidden=!selected
    el('notice').hidden=selected
    if(selected){
      el('log').textContent=''
      el('prompt').textContent='仅操作点选的窗口，保留文档并保持打开。已有正文不会发送给模型。'
      el('origin').textContent='前台授权后请切换到目标正文。移动鼠标、按键或失焦会停止操作。'
      void refresh()
      return
    }
    const {prompt,scope}=examples[task.value]
    el('prompt').textContent=prompt
    el('origin').textContent=scope.url
    el('log').textContent='等待授权'
  }
  task.onchange()
  run.disabled=false
  window.freefall.progress(log)
  stop.onclick=()=>{stop.disabled=true;window.freefall.stop()}
  run.onclick=async()=>{
    run.disabled=model.disabled=task.disabled=true
    stop.disabled=false
    el('log').textContent=''
    const chosen=task.value==='existing'
    for(const item of [el('refresh'),action,target,value])item.disabled=true
    try{
      if(chosen){
        if(!target.value)return log('请先点选目标')
        log(await window.freefall.selected(target.value,action.value,value.hidden?'':value.value,model.value))
        await refresh()
      }else log(await window.freefall.run(task.value,model.value))
    }
    catch{log('无法运行此任务')}
    finally{
      for(const item of [el('refresh'),action,target,value])item.disabled=false
      stop.disabled=true;run.disabled=model.disabled=task.disabled=false
    }
  }
})
