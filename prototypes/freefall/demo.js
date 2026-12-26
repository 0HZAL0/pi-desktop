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
  const field=el('field')
  let seq=0
  const hint='请先在 Excel 选中空白单元格或矩形区域，或打开单标签记事本、Edge / Chrome 的 HTTPS 网页、写字板。'
  const refresh=async()=>{
    const n=++seq
    run.disabled=true
    el('fieldLabel').hidden=true
    el('origin').textContent=hint
    browser=false
    target.replaceChildren(new Option('请点选目标',''))
    action.value='inspect'
    value.value=''
    action.onchange()
    try{
      const list=await window.freefall.windows()
      if(n!==seq)return
      for(const item of list)target.add(new Option(item.label,item.id))
      if(!list.length)log('未发现可用窗口，请保持目标可见后刷新')
    }catch{log('无法获取窗口，请检查原生助手')}
  }
  el('refresh').onclick=refresh
  let browser=false
  action.onchange=()=>{
    value.hidden=!['background','type'].includes(action.value)
    el('fieldLabel').hidden=!browser||action.value==='preview'
    if(target.value)run.disabled=browser&&action.value!=='preview'&&!field.value
  }
  target.onchange=async()=>{
    const n=++seq
    action.value='inspect'
    value.value=''
    action.onchange()
    el('fieldLabel').hidden=true
    run.disabled=true
    if(!target.value){window.freefall.unbind();el('origin').textContent=hint;return}
    el('origin').textContent='正在核对选定的窗口…'
    try{
      const info=await window.freefall.bind(target.value)
      if(n!==seq)return
      const pad=info.kind==='wordpad'
      browser=!!info.browser
      action.options[1].hidden=action.options[1].disabled=pad
      for(const option of [...action.options].slice(3))option.hidden=option.disabled=!pad
      el('fieldLabel').hidden=!info.browser
      field.replaceChildren(new Option('选择输入框',''))
      if(info.browser)info.fields.forEach((label,i)=>field.add(new Option(label,String(i))))
      const tip=info.browser?(info.fields.length?'仅填写空白输入框，网站可能即时处理输入。':'没有可用的具名输入框，可选择本机预览。'):
        info.kind==='excel'?info.rows+' 行 × '+info.cols+' 列。用 | 分列，英文分号分行，如 北京|25;杭州|28。':
        pad?'前台操作期间按键或移动鼠标可接管。':'仅允许填写空白记事本，保留原窗口。'
      el('origin').textContent=info.label+' · '+tip
      run.disabled=!!info.browser
      field.onchange=()=>{run.disabled=field.value===''}
    }catch(e){if(n===seq)el('origin').textContent='无法绑定，请检查窗口、选区或网页后刷新。'+e.message.slice(-80)}
  }
  task.onchange=()=>{
    ++seq
    window.freefall.unbind()
    const selected=task.value==='existing'
    run.disabled=selected
    el('selection').style.display=selected?'flex':'none'
    el('selection').hidden=el('permissions').hidden=!selected
    el('notice').hidden=selected
    if(selected){
      el('log').textContent=''
      el('prompt').textContent='仅操作点选的窗口，保留文档并保持打开。已有正文不会发送给模型。'
      el('origin').textContent=hint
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
    for(const item of [el('refresh'),action,target,value,field])item.disabled=true
    try{
      if(chosen){
        if(!target.value)return log('请先点选目标')
        log(await window.freefall.selected(target.value,action.value,value.hidden?'':value.value,model.value,Number(field.value)))
        await refresh()
      }else log(await window.freefall.run(task.value,model.value))
    }
    catch{log('无法运行此任务')}
    finally{
      for(const item of [el('refresh'),action,target,value,field])item.disabled=false
      stop.disabled=true;run.disabled=chosen;model.disabled=task.disabled=false
    }
  }
})
