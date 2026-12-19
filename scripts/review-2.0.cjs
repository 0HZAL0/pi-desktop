module.exports=async({wc,library,js,act,wait,snap,close})=>{
  library.assistants=[{id:'a4f0f6b3-4001-4ac7-a8ce-40547a1a7a2d',name:'校对助手',enabled:true,text:'检查语句是否通顺。'}]
  library.workflows=[];library.executions=[]
  await js("call('info').then(x=>{info=x})")
  await act("studio.open('tasks')")
  const click=text=>"Array.from(document.querySelectorAll('.studio-body button')).find(b=>b.textContent==="+JSON.stringify(text)+").click()"
  await wait("$('.studio-body').textContent.includes('新建工作流')")
  await snap('任务列表空状态')
  await act(click('新建工作流')+';'+click('增加步骤'))
  await act("$('.studio input').value='每日简报';$('.studio-time input').value='09:30';$('.studio input[type=number]').value='1';$('.studio textarea').value='整理今日安排，给出简要清单。';document.querySelectorAll('.studio textarea')[1].value='校对清单并精简文字。';document.querySelectorAll('.studio select')[2].selectedIndex=1")
  await snap('配置多助手工作流')
  await wc.executeJavaScript("$('.studio select').focus();$('.studio select').showPicker()",true)
  await wait("!!$('.studio select:open')")
  await snap('工作流助手选择')
  for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode:'Escape'})
  await wait("!$('.studio select:open')")
  await act("$('.studio-time input').value='25:11';"+click('保存工作流'))
  await wait("$('.studio-error').textContent.includes('24')")
  await snap('工作流时间校验')
  await act("$('.studio-time input').value='930'")
  await act(click('保存工作流'))
  await wait("!!$('.studio [role=switch]')")
  await snap('任务与预算')
  await snap('启用定时确认',"$('.studio [role=switch]').click()")
  await act("by('confirm-enter').click()")
  await wait("$('.studio [role=switch]')?.ariaChecked==='true'")
  await snap('运行确认',click('运行一次'))
  await act("by('confirm-enter').click()")
  await wait("$('.studio-body').textContent.includes('本步结束后暂停')")
  await act(click('本步结束后暂停'))
  await wait("!!$('.studio-body')&&Array.from(document.querySelectorAll('.studio-body button')).some(b=>b.textContent==='恢复')")
  if(process.env.PI_QA){
    const paused=library.executions[0],first=paused.steps[0].id
    const copy=structuredClone(library)
    // Exercise the real history pruning with an isolated, local single-step task.
    const engine=require('../desktop/workflows.cjs').workflows({library:copy,save(){},locked:()=>false,pool:()=>({runSingle:async()=>({id:'local',cost:0,text:'ok'})})})
    const key=(await engine.action({op:'add',entry:{name:'本地测试任务',budget:0,steps:[copy.workflows[0].steps[0]]}})).tasks[0].id
    for(let i=0;i<101;i++)await engine.action({op:'run',key})
    if(copy.executions.length!==101||copy.executions.at(-1).steps[0].id!==first)throw Error('pause evicted')
    library.executions=copy.executions
    await act(click('刷新'))
    await wait("document.querySelectorAll('.studio details').length>=101&&$('.studio-body').innerText.includes('恢复')")
  }
  if(!await js("Array.from(document.querySelectorAll('.studio-body button')).find(b=>b.textContent==='移除')?.disabled"))throw Error('paused workflow can be removed')
  console.log('PASS removal disabled while paused')
  await snap('工作流已暂停')
  await act(click('恢复'))
  await wait("by('confirmation').open")
  await act("by('confirm-enter').click()")
  await wait("!!$('.studio-body')&&Array.from(document.querySelectorAll('.studio-body summary')).some(s=>s.textContent.startsWith('每日简报 · 已完成'))")
  if(process.env.PI_QA){
    library.executions=library.executions.filter(r=>r.taskId===library.workflows[0].id)
    await act(click('刷新'));await wait("document.querySelectorAll('.studio-body summary').length===1")
  }
  if(library.executions[0].steps.length!==2)throw Error('workflow did not finish')
  await snap('运行记录收起',"$('.studio details').scrollIntoView({block:'end'})")
  await snap('运行记录', "$('.studio summary').click()")
  const over=structuredClone(library.executions[0])
  over.steps.forEach((step,i)=>{
    step.cost=i===0 ? 0.6 : 0.8
    step.costSummary={value:step.cost,missing:0}
  })
  library.executions.unshift({...over,status:'已完成 · 超预算',cost:1.4,over:.4})
  await act(click('刷新'))
  await wait("$('.studio-body').textContent.includes('超预算')")
  await act("$('.studio details').open=true")
  await new Promise(resolve=>setTimeout(resolve,310))
  await snap('超预算提示',"$('.studio-body').scrollTop=9999")
  await snap('跨设备配置', "$('.studio .segments').selectOption('sync')")
  await snap('同步范围确认',click('写入同步目录'))
  await close()
}
