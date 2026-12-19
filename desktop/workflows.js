studio.register('tasks','任务',async({panel,area,api,btn,hint,toggle,draw,d})=>{
  const {field,row,select}=studio
  const req=(op,arg)=>api('workflows',{op,...arg})
  const state=await req('list')
  const top=row(hint('仅使用无工具聊天模式。工作流依次执行，每一步新建会话并接收上一步输出。'),btn('refresh-cw','刷新',()=>draw()))
  panel.append(top)
  const create=btn('plus','新建工作流',()=>{
    create.hidden=true
    const name=field('任务名称'),time=field('每日时间'),budget=field('不限制','','number')
    const clock=el('label','studio-time')
    clock.append(icon('clock'),time)
    time.placeholder='HH:mm'
    time.maxLength=5
    time.inputMode='numeric'
    const normalize=()=>{
      time.value=time.value.trim().replace('：',':').replace(/^(\d{1,2}):?(\d{2})$/,
        (_,h,m)=>h.padStart(2,'0')+':'+m)
    }
    time.onblur=normalize
    time.onkeydown=e=>{
      if(!['ArrowUp','ArrowDown'].includes(e.key))return
      e.preventDefault()
      const minutes=time.selectionStart>2
      normalize()
      if(time.value&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(time.value))return
      const parts=(time.value||'00:00').split(':')
      const index=minutes?1:0,max=minutes?60:24
      parts[index]=String((Number(parts[index])+max+(e.key==='ArrowUp'?1:-1))%max).padStart(2,'0')
      time.value=parts.join(':')
      time.setSelectionRange(index*3,index*3+2)
    }
    budget.min=0
    const list=el('div','studio-stack')
    const add=()=>{
      if(list.childElementCount>=8)throw Error('最多 8 步')
      const assistant=select('执行助手',[['','默认助手'],...info.assistants.filter(a=>!a.deleted).map(a=>[a.id,a.name])])
      const model=select('使用模型',models.map((m,i)=>[String(i),m.name+' · '+m.group]))
      const prompt=field('这一步要完成什么？','','area')
      prompt.rows=2
      const step=el('section','studio-stack studio-step')
      step.read=()=>({assistantId:assistant.value,model:models[model.value],message:prompt.value})
      step.append(row(assistant,model,btn('trash-2','',()=>step.remove())),prompt)
      list.append(step)
    }
    add()
    const submit=btn('check','保存工作流',async()=>{
      normalize()
      if(time.value&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(time.value)){
        time.focus();throw Error('请按 24 小时制输入时间，例如 09:30，或留空')
      }
      const entry={name:name.value,time:time.value,budget:Number(budget.value),steps:[...list.children].map(n=>n.read())}
      await req('add',{entry});await draw()
    },'primary')
    const editor=area('新建工作流',name,row(hint('每天 · 留空仅手动'),clock,hint('每次预算 · '+state.currency),budget),
      hint('定时默认关闭。预算按步骤结算，达到上限或费用未知将停止下一步，单步可能超支。'),list,
      row(btn('plus','增加步骤',add),btn('x','取消',()=>draw()),submit))
    top.after(editor)
  })
  top.append(create)
  for(const task of state.tasks){
    const key=task.id
    const run=state.runs.find(r=>r.taskId===key&&r.pending)
    const summary=task.steps.map((s,i)=>(i+1)+'. '+assistantTitle(s.assistantId)+' · '+s.model.name+'　'+s.message).join('\n')
    const change=async op=>{await req(op,{key});await draw()}
    const go=btn('play','运行一次',async()=>{
      if(await ask('runWorkflow',task.name+' · '+task.steps.length+' 步')){
        go.lastChild.textContent='运行中…'
        const promise=change('run')
        await new Promise(r=>setTimeout(r,220))
        if(d.open)await draw()
        await promise
      }
    })
    go.disabled=state.active.includes(key)
    const line=row(hint(task.budget?'每次预算 '+task.budget+' '+task.currency:'未设预算'),go,
      btn('trash-2','移除',async()=>{if(await ask('deleteWorkflow',task.name))await change('remove')}))
    if(run){
      line.lastChild.disabled=true
      line.lastChild.dataset.tip='请先结束当前任务'
    }
    const block=area(task.name,el('pre','',summary),line)
    if(state.active.includes(key))block.append(row(hint(run?.status||'运行中'),btn('pause','本步结束后暂停',()=>change('pause'))))
    else if(run){
      go.disabled=true
      const controls=row(hint(run.status+' · 已完成 '+run.steps.length+' 步'))
      if(!run.inflight&&!/未完成/.test(run.status))controls.append(btn('play','恢复',async()=>{if(await ask('runWorkflow',task.name))await change('resume')}))
      controls.append(btn('square','中止',()=>change('abandon')))
      block.append(controls)
    }
    if(task.time)block.append(toggle('每日 '+task.time,task.enabled,async on=>{
      if(!on||await ask('schedule',task.name+' · '+task.time))await change('enable')
    }))
  }
  const log=area('最近运行',hint('保留最近 100 条结束记录，未完成的任务单独保留。各步骤完整输出可在对应助手的最近会话查看。'))
  if(!state.runs.length)log.append(hint('尚未运行'))
  for(const r of [...state.runs].sort((a,b)=>Number(b.pending)-Number(a.pending))){
    const amount=n=>n==null?'未计量':n.toFixed(4)+' '+r.currency
    const usage=(key,summary,format)=>{
      if(!r.steps.length||r[key]!=null)return r[key]==null?'未知':format(r[key])
      return usageTotals.format(usageTotals.combine(r.steps.map(step=>step[summary]??{value:step[key]})),format)
    }
    const cost=usage('cost','costSummary',amount)
    const timestamp=hint(new Date(r.at).toLocaleString()+' · '+(cost==='未知'?'费用未知':cost))
    const totals=row(hint('预算 '+(r.budget?amount(r.budget):'未设置')+' · '+usage('tokens','tokenSummary',String)+' Token'+(r.over?' · 超出 '+amount(r.over):'')))
    const steps=r.steps.map(step=>row(hint(step.model+' · '+amount(step.cost)),btn('messages-square','查看会话',()=>{d.close();openChat(step.id)})))
    log.append(settingsDetails(r.name+' · '+r.status,timestamp,totals,...steps))
  }
})
studio.register('sync','同步',async({area,hint,btn,panel,api})=>{
  const {row}=studio
  const status=hint('')
  async function sync(op){
    if(!await ask('syncPrefs',op==='push'?'更新目录内的共享配置文件':'用目录内的配置覆盖当前设备偏好'))return
    const result=await api('exchange',{op,ui:backupUI()})
    if(!result)return
    if(result.ui){applyBackupUI(result.ui);info=await call('info')}
    status.textContent='已完成 · '+result.file
  }
  area('跨设备配置',hint('在两台设备上选择同一个同步目录。先在当前设备写入，再到另一台设备读取。目录由你自己的同步软件传输。'),
    hint('包含主题、功能偏好、上下文策略、附件上限和并发数。不会同步密钥、聊天、记忆、任务、项目权限或外部服务授权。'),
    row(btn('folder-up','写入同步目录',()=>sync('push')),btn('folder-down','从目录读取',()=>sync('pull'))),status)
})
