studio.register('tasks','工作流',async({panel,area,api,btn,hint,toggle,draw,d,protect})=>{
  const {field,row,select}=studio
  const req=(op,arg)=>api('workflows',{op,...arg})
  const state=await req('list')
  const top=row(hint('仅使用无工具聊天模式。工作流依次执行，每一步新建会话并接收上一步输出。'),btn('refresh-cw','刷新',()=>draw()))
  panel.append(top)
  const create=btn('plus','新建工作流',()=>editorFor())
  function editorFor(original,copy=false){
    if(create.hidden)throw Error('请先保存或取消当前编辑')
    const editing=original&&!copy
    create.hidden=true
    const name=field('任务名称'),time=field('每日时间'),budget=field('不限制','','number')
    if(original){
      name.value=original.name+(copy?' · 副本':'')
      time.value=original.time||''
      budget.value=original.budget||''
    }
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
    const add=source=>{
      if(list.childElementCount>=8)throw Error('最多 8 步')
      const assistant=select('执行助手',[['','默认助手'],...info.assistants.filter(a=>!a.deleted).map(a=>[a.id,a.name])])
      const model=select('使用模型',models.map((m,i)=>[String(i),m.name+' · '+m.group]))
      const prompt=field('这一步要完成什么？','','area')
      prompt.rows=2
      if(source){
        assistant.value=source.assistantId||''
        model.value=String(models.findIndex(m=>m.id===source.model.id&&m.provider===source.model.provider))
        prompt.value=source.message
      }
      const step=el('section','studio-stack studio-step')
      step.read=()=>{
        if(assistant.selectedIndex<0||!models[model.value])throw Error('请重新选择失效的助手或模型')
        return {assistantId:assistant.value,model:models[model.value],message:prompt.value}
      }
      step.append(row(assistant,model,btn('arrow-up','上移',()=>step.previousElementSibling?.before(step)),btn('arrow-down','下移',()=>step.nextElementSibling?.after(step)),btn('trash-2','',()=>step.remove())),prompt)
      const testResult=hint('')
      step.append(row(btn('play','单步测试',async()=>{
        const current=step.read()
        if(!await ask('runWorkflow',current.model.name+' · 单步测试仅发送本步指令，不计入工作流预算'))return
        const result=await req('testStep',{entry:{name:name.value.trim()||'测试',budget:0,steps:[current]}})
        testResult.textContent=result.text?.slice(0,500)||'已完成，请查看测试会话'
      }),testResult))
      list.append(step)
    }
    if(original)original.steps.forEach(add)
    else add()
    const submit=btn('check','保存工作流',async()=>{
      normalize()
      if(time.value&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(time.value)){
        time.focus();throw Error('请按 24 小时制输入时间，例如 09:30，或留空')
      }
      const entry={name:name.value,time:time.value,budget:Number(budget.value),steps:[...list.children].map(n=>n.read())}
      if(editing)entry.revision=original.revision
      await req(editing?'edit':'add',{entry,key:original?.id});await draw()
    },'primary')
    const editor=area(editing?'编辑工作流 · 保存后需重新启用定时':'新建工作流',name,row(hint('每天 · 留空仅手动'),clock,hint('每次预算 · '+state.currency),budget),
      hint('定时默认关闭。预算按步骤结算，达到上限或费用未知将停止下一步，单步可能超支。'),list,
      row(btn('plus','增加步骤',add),btn('x','取消',()=>draw()),submit))
    top.after(editor)
    const snapshot=()=>JSON.stringify([name.value,time.value,budget.value,...[...list.querySelectorAll('select,textarea')].map(n=>n.value)])
    const initial=snapshot()
    protect(()=>editor.isConnected&&snapshot()!==initial)
    name.focus()
  }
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
    const edit=btn('pencil','编辑',()=>editorFor(task))
    edit.disabled=!!run||state.active.includes(key)
    line.prepend(edit,btn('copy','复制',()=>editorFor(task,true)))
    const block=area(task.name,el('pre','',summary),line)
    const last=state.runs.find(r=>r.taskId===key)
    if(!run&&last?.status==='步骤失败'&&last.retryRevision===(task.revision||'initial')){
      block.append(btn('refresh-cw','从失败步骤重试',async()=>{
        if(await ask('runWorkflow',task.name+' · 保留此前费用，重试将产生新请求')){
          await req('retry',{key,at:last.at});await draw()
        }
      }))
    }
    if(state.active.includes(key))block.append(row(hint(run?.status||'运行中'),btn('pause','本步结束后暂停',()=>change('pause'))))
    else if(run){
      go.disabled=true
      const controls=row(hint(run.status+' · 已完成 '+run.steps.filter(s=>!s.failed).length+' 步'))
      if(run.inflight&&run.chatId)controls.append(btn('messages-square','核对会话',()=>{d.close();openChat(run.chatId,0,info.root,false,true,{navigate:true})}))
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
    const steps=r.steps.map(step=>row(hint(step.model+' · '+amount(step.cost)+(step.failed?' · 未完成':'')),btn('messages-square','查看会话',()=>{d.close();openChat(step.id,0,info.root,false,true,{navigate:true})})))
    log.append(settingsDetails(r.name+' · '+r.status,timestamp,totals,...steps))
  }
})
studio.register('sync','同步',async({area,hint,btn,panel,api})=>{
  const {row}=studio
  const status=hint('')
  async function sync(op){
    const plan=await api('exchange',{op,preview:true,ui:backupUI()})
    if(!plan)return
    const describe=s=>s?'附件 '+s.attachmentMB+' MB · 并发 '+s.concurrency+' · '+s.insights.currency:'无文件'
    const details=[op==='push'?'写入共享目录':'覆盖本地偏好',plan.file,plan.time?'修改于 '+new Date(plan.time).toLocaleString():'新建文件',
      '本地 · '+describe(plan.local),'共享 · '+describe(plan.remote),'差异 · '+(plan.fields.join('、')||'无')].join('\n')
    if(!await ask('syncPrefs',details))return
    const result=await api('exchange',{op,token:plan.token,ui:backupUI()})
    if(!result)return
    if(result.ui)info=await call('info')
    status.textContent='已完成 · '+new Date().toLocaleString()+' · '+result.file
  }
  area('跨设备配置',hint('在两台设备上选择同一个同步目录。先在当前设备写入，再到另一台设备读取。目录由你自己的同步软件传输。'),
    hint('包含主题、功能偏好、上下文策略、附件上限和并发数。不会同步密钥、聊天、记忆、任务、项目权限或外部服务授权。'),
    row(btn('folder-up','写入同步目录',()=>sync('push')),btn('folder-down','从目录读取',()=>sync('pull'))),status)
})
