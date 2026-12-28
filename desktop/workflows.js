window.pi.listen(async e=>{
  if(e.type!=='work-sync-tick'||busy||!ready||document.querySelector('dialog[open]'))return
  const raw=localStorage.getItem('slash.custom')
  try{
    const result=await call('workExchange',{op:'auto',raw})
    if(!result?.templates)return
    if(localStorage.getItem('slash.custom')!==raw)throw Error('本机模板有更新，请重新核对同步内容')
    localStorage.setItem('slash.custom',JSON.stringify(result.templates))
    slashMenu.refreshPins()
    await call('workExchange',{op:'ack',token:result.token,raw:localStorage.getItem('slash.custom')})
  }catch(e){fail(e)}
})
const testApprovals=new Map()
window.pi.listen(e=>{
  if(e.type!=='workflow-test-approval')return
  const node=testApprovals.get(e.testId)
  if(!node?.isConnected)return
  changeUI.event(e.request,{node,approve:(id,choice,feedback)=>call('approveTest',{id,choice,feedback,testId:e.testId,chatId:e.chatId})})
})
studio.register('tasks','工作流',async({panel,area,api,btn,hint,toggle,draw,d,protect})=>{
  const {field,row,select}=studio
  const req=(op,arg)=>api('workflows',{op,...arg})
  const state=await req('list')
  const operationsFor=(mode,assistant,folder)=>state.operations?.[Number(mode)?(folder?'project:'+mode+':'+folder:'mode:'+mode):'assistant:'+(assistant||'default')]||[]
  const top=row(hint('每一步新建会话并接收上一步输出。查阅只读，外部工具需逐次审批。编程步骤仅在确认完全访问后免除本地操作审批。'),btn('refresh-cw','刷新',()=>draw()))
  panel.append(top)
  const create=btn('plus','新建工作流',()=>editorFor())
  const cadence={manual:'仅手动',once:'一次性',daily:'每日',weekdays:'工作日',weekly:'每周',interval:'自定义间隔（分钟）',after:'工作流完成后',directory:'目录新增文件',download:'下载完成'}
  const days=['周日','周一','周二','周三','周四','周五','周六']
  function describe(task){
    const type=task.schedule||(task.time?'daily':'manual')
    if(type==='manual')return ''
    if(type==='after')return (state.tasks.find(t=>t.id===task.after)?.name||'上游不存在')+' 完成后'
    if(type==='directory')return '下次新增文件 · '+task.trigger
    if(type==='download')return '下载完成 · '+(state.downloads?.find(d=>d.id===task.trigger)?.name||'原任务不可用')
    if(type==='interval')return '每 '+task.minutes+' 分钟'
    return [cadence[type],type==='weekly'?days[task.weekday]:type==='once'?task.date:'',task.time].filter(Boolean).join(' ')
  }
  function draft(fromChat){
    const dialog=insights.dialog('生成工作流草稿','large-draft')
    const text=field('描述任务，按行或用「然后」「接着」「最后」分步','','area')
    if(fromChat)text.value=[...article.querySelectorAll('[data-message-key]')].map(n=>n.authored?.trim()).filter(Boolean).slice(-8).join('\n')
    const bar=el('footer','')
    bar.append(btn('x','取消',()=>dialog.close()),button('check','生成可编辑草稿',()=>{
      const messages=text.value.split(/(?:\r?\n+|[，,。；;]\s*(?:然后|接着|最后|再))/).map(v=>v.trim()).filter(Boolean)
      if(!messages.length||messages.length>8||messages.some(m=>m.length>10000))return note('请保留 1–8 步，每步最多一万字')
      if(!models.length)return note('请先设置可用模型')
      const target=models.find(m=>m.id===model?.id&&m.provider===model.provider)||models[0]
      editorFor({name:messages[0].slice(0,40),steps:messages.map(message=>({message,mode:0,model:target}))},true,true)
      dialog.close()
    }))
    dialog.append(hint('仅在本机分步，不调用模型。默认使用聊天步骤，不携带附件、工具授权或定时设置。'),text,bar)
    dialog.showModal()
  }
  function editorFor(original,copy=false,drafted=false){
    if(create.hidden)throw Error('请先保存或取消当前编辑')
    const editing=original&&!copy
    create.hidden=true
    fromText.hidden=fromChat.hidden=true
    const name=field('任务名称'),time=field('每日时间'),budget=field('不限制','','number')
    if(original){
      name.value=original.name+(copy&&!drafted?' · 副本':'')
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
    const schedule=select('运行计划',Object.entries(cadence),original?.schedule||(time.value?'daily':'manual'))
    const weekday=select('星期',days.map((d,i)=>[i,d]),original?.weekday??1)
    const date=field('计划日期',original?.date||'','date')
    const interval=field('分钟',original?.minutes||60,'number');interval.min=1
    const directory=select('触发目录',[['','选择已关联项目'],...[...new Set(state.targets.map(t=>t.folder))].map(f=>[f,f])],original?.trigger||'')
    const download=select('下载任务',[['','选择正在下载的任务'],...(state.downloads||[]).map(d=>[d.id,d.name+' · '+d.id.slice(0,8)])],original?.trigger||'')
    const warning=hint('仅本次启动有效，触发一次后关闭。目录每 15 秒检查顶层新增文件，不发送文件或文件名。')
    const after=select('上游工作流',state.tasks.filter(t=>!editing||t.id!==original.id).map(t=>[t.id,t.name]),original?.after)
    const updatePlan=()=>{
      const type=schedule.value
      directory.hidden=type!=='directory';download.hidden=type!=='download';warning.hidden=directory.hidden&&download.hidden
      clock.hidden=!['daily','weekdays','weekly','once'].includes(type)
      if(!clock.hidden&&!time.value)time.value='09:00'
      weekday.hidden=type!=='weekly';date.hidden=type!=='once';interval.hidden=type!=='interval';after.hidden=type!=='after'
    }
    schedule.onchange=updatePlan;updatePlan()
    budget.min=0
    let dragging
    const list=el('div','studio-stack')
    const add=source=>{
      if(list.childElementCount>=8)throw Error('最多 8 步')
      const assistant=select('执行助手',[['','默认助手'],...info.assistants.filter(a=>!a.deleted).map(a=>[a.id,a.name])])
      const model=select('使用模型',models.map((m,i)=>[String(i),m.name+' · '+m.group]))
      const mode=select('步骤模式',[['0','聊天'],['1','查阅'],['2','编程']],String(source?.mode||0))
      const project=select('目标项目',[])
      const tools=select('步骤工具',[])
      const knowledge=select('检索知识库',[])
      const updateLibrary=(id='')=>{
        const i=Number(mode.value)
        const owner=i?'project:'+i+':'+project.value:'assistant:'+assistant.value
        const bases=state.bases.filter(t=>t.links.includes('mode:'+i)||t.links.includes(owner))
        const options=[['','不使用知识库'],...bases.map(b=>[b.id,b.name])]
        if(id&&!bases.some(b=>b.id===id))options.push([id,'知识库已失效，请重新选择'])
        knowledge.setItems(options,id)
      }
      const external=el('div','studio-stack')
      const selected=new Set()
      function refreshTools(ids=[]){
        selected.clear()
        for(const id of ids)selected.add(id)
        const options=[...operationsFor(mode.value,assistant.value,project.value)]
        if(mode.value!=='1')options.push({id:'browser_use',label:'内置浏览器 · 每次确认'},{id:'computer_use',label:'电脑操作 · 需切到步骤会话逐次确认'})
        function choice(id,label){
          const b=providerSwitch(label,selected.has(id),on=>{
            if(on)selected.add(id)
            else selected.delete(id)
            b.ariaChecked=String(on)
          })
          b.dataset.operation=id
          return b
        }
        const rows=options.map(({id,label})=>choice(id,label))
        for(const id of ids)if(!options.some(t=>t.id===id))rows.push(choice(id,'已失效，请移除 · '+id))
        external.replaceChildren(settingsDetails('外部工具 · 逐次审批',hint(options.length?'仅向本步提供勾选的工具。切换模式或助手会清空选择。':'请先在对应助手或模式的扩展中心启用工具和模型调用。'),...rows))
      }
      assistant.onchange=()=>{updateLibrary();refreshTools()}
      project.onchange=()=>{updateLibrary();refreshTools()}
      const updateTarget=(initial=false)=>{
        const i=Number(mode.value)
        assistant.hidden=!!i
        project.hidden=tools.hidden=!i
        const rows=state.targets.filter(p=>p.mode===i)
        const choices=[['',rows.length?'请选择项目':'请先打开项目'],...rows.map(p=>[p.folder,p.name+' · '+p.folder])]
        project.setItems(choices,initial?source?.folder||'':'')
        const levels=[['none','不用工具'],['read','只读项目文件']]
        if(i===2)levels.push(['edit','读写文件 · 逐次审批'],['command','读写和命令 · 逐次审批'],['full','继承项目完全访问 · 无需逐次审批'])
        tools.setItems(levels,initial?source?.tools||'read':'read')
        updateLibrary(initial?source?.knowledge:'')
        refreshTools(initial?source?.operations:[])
      }
      mode.onchange=()=>updateTarget()
      updateTarget(true)
      const prompt=field('这一步要完成什么？','','area')
      prompt.rows=2
      if(source){
        assistant.value=source.assistantId||''
        updateLibrary(source.knowledge)
        refreshTools([...(source.operations||[]),...(source.interactive||[])])
        model.value=String(models.findIndex(m=>m.id===source.model.id&&m.provider===source.model.provider))
        prompt.value=source.message
      }
      const step=el('section','studio-stack studio-step')
      const handle=el('span','queue-handle')
      handle.append(icon('grip-vertical'));handle.draggable=true;handle.title='拖动调整步骤顺序'
      handle.ondragstart=e=>{dragging=step;e.dataTransfer.setData('application/x-pi-step','step')}
      handle.ondragend=()=>dragging=null
      step.ondragover=e=>{if(dragging)e.preventDefault()}
      step.ondrop=e=>{
        if(!dragging||dragging===step)return
        e.preventDefault()
        if(e.clientY<step.getBoundingClientRect().top+step.offsetHeight/2)step.before(dragging)
        else step.after(dragging)
      }
      const condition=select('执行条件',[['','总是执行'],['contains','上次输出包含'],['excludes','上次输出不含']],source?.when?.op||'')
      const phrase=field('匹配文本',source?.when?.text||'')
      phrase.maxLength=200
      phrase.hidden=!condition.value
      condition.onchange=()=>{phrase.hidden=!condition.value}
      step.read=()=>{
        if(mode.value!=='0'&&!project.value)throw Error('请先为步骤选择有效项目')
        if((mode.value==='0'&&assistant.selectedIndex<0)||!models[model.value])throw Error('请重新选择失效的助手或模型')
        return {...(condition.value?{when:{op:condition.value,text:phrase.value}}:{}),operations:[...selected].filter(k=>!['browser_use','computer_use'].includes(k)),interactive:[...selected].filter(k=>['browser_use','computer_use'].includes(k)),mode:Number(mode.value),knowledge:knowledge.value,...(mode.value==='0'?{assistantId:assistant.value}:{folder:project.value,tools:tools.value}),model:models[model.value],message:prompt.value}
      }
      step.append(row(handle,mode,assistant,model,btn('arrow-up','上移',()=>step.previousElementSibling?.before(step)),btn('arrow-down','下移',()=>step.nextElementSibling?.after(step)),btn('trash-2','',()=>step.remove())),row(project,tools,knowledge),external,prompt,row(condition,phrase))
      const testResult=hint(''),approvals=el('div','studio-stack')
      step.append(approvals)
      step.append(row(btn('play','单步测试',async()=>{
        const current=step.read()
        delete current.when
        if(!await ask('runWorkflow',current.model.name+' · 单步测试忽略条件，仅发送本步指令，不计入工作流预算'))return
        const testId=crypto.randomUUID()
        testApprovals.set(testId,approvals)
        testResult.textContent='测试中…'
        try{
          const result=await req('testStep',{testId,entry:{name:name.value.trim()||'测试',budget:0,steps:[current]}})
          testResult.textContent=result.text?.slice(0,500)||'已完成，请查看测试会话'
        }catch(e){testResult.textContent='测试未完成';throw e}
        finally{testApprovals.delete(testId);approvals.replaceChildren()}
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
      const entry={name:name.value,schedule:schedule.value,weekday:+weekday.value,minutes:+interval.value,date:date.value,after:after.value,trigger:schedule.value==='directory'?directory.value:download.value,time:clock.hidden?'':time.value,budget:Number(budget.value),steps:[...list.children].map(n=>n.read())}
      if(editing)entry.revision=original.revision
      await req(editing?'edit':'add',{entry,key:original?.id});await draw()
    },'primary')
    const graph=el('div','studio-stack workflow-graph')
    const refreshGraph=()=>{
      graph.replaceChildren()
      for(const [i,step] of [...list.children].entries()){
        if(i)graph.append(icon('arrow-down'))
        let data
        try{data=step.read()}catch(e){graph.append(hint((i+1)+' · '+e.message));continue}
        graph.append(btn('workflow',(i+1)+' · '+['聊天','查阅','编程'][data.mode]+' · '+data.model.name+' · '+
          (data.when?(data.when.op==='contains'?'包含':'不含')+'「'+data.when.text+'」时 · ':'')+
          (data.message.slice(0,64)||'未填写'),()=>step.querySelector('textarea').focus()))
      }
    }
    const graphView=settingsDetails('流程图',graph)
    graphView.addEventListener('toggle',()=>{if(graphView.open)refreshGraph()})
    const report=hint(''),approvals=el('div','studio-stack')
    const trial=btn('play','完整试运行',async()=>{
      const steps=[...list.children].map(n=>n.read())
      const entry={name:name.value.trim()||'草稿',steps,budget:Number(budget.value)}
      if(!await ask('runWorkflow','完整试运行会实际请求模型、使用所选工具并保留测试会话，不保存或定时运行草稿。\n'+steps.map((s,i)=>(i+1)+' · '+s.model.name+' · '+(s.folder||'聊天')+' · '+s.message.slice(0,80)).join('\n')))return
      const testId=crypto.randomUUID()
      testApprovals.set(testId,approvals)
      report.textContent='试运行中…'
      try{
        const result=await req('trial',{entry,testId})
        report.textContent=result.status+' · 执行 '+result.steps.filter(s=>!s.skipped).length+' 步，跳过 '+result.steps.filter(s=>s.skipped).length+' 步'
      }catch(e){report.textContent='试运行未完成';throw e}
      finally{testApprovals.delete(testId);approvals.replaceChildren()}
    })
    const editor=area(editing?'编辑工作流 · 保存后需重新启用定时':'新建工作流',name,row(schedule,date,weekday,clock,interval,after,directory,download),warning,row(hint('每次预算 · '+state.currency),budget),
      hint('定时默认关闭。预算按步骤结算，达到上限或费用未知将停止下一步，单步可能超支。'),graphView,list,approvals,report,
      row(btn('plus','增加步骤',add),trial,btn('x','取消',()=>draw()),submit))
    const updateGraph=()=>{if(graphView.open)refreshGraph()}
    list.addEventListener('input',updateGraph)
    list.addEventListener('change',updateGraph)
    new MutationObserver(updateGraph).observe(list,{childList:true})
    top.after(editor)
    const snapshot=()=>JSON.stringify([name.value,schedule.value,date.value,weekday.value,interval.value,after.value,directory.value,download.value,time.value,budget.value,...[...list.querySelectorAll('select,textarea,input,[data-operation]')].map(n=>n.dataset.operation?[n.dataset.operation,n.ariaChecked]:n.value)])
    const initial=snapshot()
    protect(()=>editor.isConnected&&(drafted||snapshot()!==initial))
    name.focus()
  }
  const fromText=btn('wand-sparkles','描述任务',()=>draft(false)),fromChat=btn('messages-square','从当前对话提取',()=>draft(true))
  top.append(create,fromText,fromChat)
  for(const task of state.tasks){
    const key=task.id
    const run=state.runs.find(r=>r.taskId===key&&r.pending)
    const pendingStep=task.steps[run?.steps.filter(s=>!s.failed).length||0]
    const summary=task.steps.map((s,i)=>(i+1)+'. '+(s.mode?['聊天','查阅','编程'][s.mode]+' · '+s.folder+' · '+({none:'不用工具',read:'只读',edit:'读写',command:'读写和命令',full:'完全访问 · 跨目录读写和命令无需逐次审批'})[s.tools]:assistantTitle(s.assistantId))+' · '+s.model.name+(s.knowledge?' · 知识库 '+(state.bases.find(b=>b.id===s.knowledge)?.name||'已失效'):'')+(s.operations?.length?' · '+s.operations.map(id=>operationsFor(s.mode,s.assistantId,s.folder).find(o=>o.id===id)?.label||'失效工具').join('、'):'')+(s.interactive?.length?' · '+s.interactive.map(n=>n==='browser_use'?'内置浏览器':'电脑操作').join('、'):'')+(s.when?' · 上次输出'+(s.when.op==='contains'?'包含':'不含')+'「'+s.when.text+'」':'')+'　'+s.message).join('\n')
    const change=async (op,enabled)=>{await req(op,{key,revision:task.revision??'initial',enabled});await draw()}
    const go=btn('play','运行一次',async()=>{
      if(await ask('runWorkflow',task.name+' · '+task.steps.length+' 步\n'+summary)){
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
          await req('retry',{key,at:last.at,revision:task.revision??'initial'});await draw()
        }
      }))
    }
    if(state.active.includes(key)){
      const current=row(hint(run?.status||'运行中'),btn('pause','本步结束后暂停',()=>change('pause')))
      if(run?.chatId&&run.inflight)current.append(btn('messages-square','查看步骤与审批',()=>{
        d.close()
        openChat(run.chatId,pendingStep?.mode||0,pendingStep?.folder||info.root,false,true,{navigate:true})
      }))
      block.append(current)
    }
    else if(run){
      go.disabled=true
      const controls=row(hint(run.status+' · 已完成 '+run.steps.filter(s=>!s.failed).length+' 步'))
      if(run.inflight&&run.chatId)controls.append(btn('messages-square','核对会话',()=>{d.close();openChat(run.chatId,pendingStep?.mode||0,pendingStep?.folder||info.root,false,true,{navigate:true})}))
      if(!run.inflight&&!/未完成/.test(run.status))controls.append(btn('play','恢复',async()=>{if(await ask('runWorkflow',task.name))await change('resume')}))
      controls.append(btn('square','中止',()=>change('abandon')))
      block.append(controls)
    }
    if(describe(task))block.append(toggle(describe(task),task.enabled,async on=>{
      if(!on||await ask('schedule',task.name+' · '+describe(task)+'\n'+summary))await change('enable',on)
    }))
  }
  const log=area('最近运行',hint('保留最近 100 条结束记录，未完成的任务单独保留。每一步均可打开对应的会话。'))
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
    const steps=r.steps.map(step=>step.skipped?hint('条件不满足 · 已跳过'):row(hint(['聊天','查阅','编程'][step.mode||0]+' · '+step.model+' · '+amount(step.cost)+(step.failed?' · 未完成':'')),btn('messages-square','查看会话',()=>{d.close();openChat(step.id,0,info.root,false,true,{navigate:true})})))
    log.append(settingsDetails(r.name+' · '+r.status,timestamp,totals,...steps))
  }
})
studio.register('sync','同步',async({area,hint,btn,panel,api,toggle,draw})=>{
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
  const cfg=await api('profileExchange',{op:'status'})
  const scopes=new Set(cfg?.scopes||[-1,0,1,2])
  const names={appearance:'通用外观与快捷键',model:'模型显示与参数',input:'输入与发送',reading:'阅读',code:'代码',tools:'快捷入口'}
  const categories=new Set(cfg?.categories||Object.keys(names))
  let auto=!!cfg?.auto
  const pick=(set,k,label)=>{
    const b=providerSwitch(label,set.has(k),on=>{
      if(on)set.add(k)
      else set.delete(k)
      b.ariaChecked=String(on)
    })
    return b
  }
  const pretty=v=>v===undefined?'尚未设置':typeof v==='boolean'?(v?'开启':'关闭'):typeof v==='object'?JSON.stringify(v):preferencesUI.titles[v]||String(v)
  const preview=async reuse=>{
    const result=await api('profileExchange',{op:'preview',reuse,auto,scopes:[...scopes],categories:[...categories]})
    if(!result)return
    const d=insights.dialog('核对双向同步','pref-transfer'),choices={}
    d.append(el('p','',result.file),hint(auto?'应用后将在空闲时每 30 秒同步。遇到冲突等待选择。':'本次仅同步一次。'))
    if(!result.diff.length)d.append(el('p','','所选设置已经一致。'))
    for(const t of result.diff){
      const label=(t.i===-1?'通用':modes[t.i][0])+' · '+(preferencesUI.labels[t.k]||t.k)
      const group=el('div','sync-change')
      group.append(el('strong','',label),el('p','','本机 '+(t.local===undefined?'恢复默认':pretty(t.local))+'　目录 '+(t.remote===undefined?'恢复默认':pretty(t.remote))))
      if(t.direction==='conflict'){
        const s=formSelect(label,[['','请选择保留值'],['push','保留本机'],['pull','保留目录']],'')
        s.onchange=()=>{choices[t.key]=s.value;update()}
        group.append(s)
      }else group.append(hint(t.direction==='push'?'写入目录':'读取到本机'))
      d.append(group)
    }
    const footer=el('footer',''),error=hint('')
    const apply=button('check','应用同步',async()=>{
      apply.disabled=true
      try{
        const r=await api('profileExchange',{op:'apply',token:result.token,choices})
        d.close();await draw();note('同步完成 · 写入 '+r.pushed+' 项，读取 '+r.pulled+' 项')
      }catch(e){error.textContent=providerError(e);update()}
    })
    function update(){apply.disabled=result.diff.some(t=>t.direction==='conflict'&&!choices[t.key])}
    apply.className='primary';update()
    footer.append(button(null,'取消',()=>d.close()),apply)
    d.append(error,footer);d.showModal()
  }
  const buttons=row(btn('folder-sync','选择目录并预览',()=>preview(false)))
  if(cfg)buttons.prepend(btn('refresh-cw','预览当前目录',()=>preview(true)))
  if(cfg?.auto)buttons.append(btn('pause','停止自动同步',async()=>{await api('profileExchange',{op:'stop'});await draw()}))
  const autoSwitch=providerSwitch('应用后自动双向同步',auto,on=>{auto=on;autoSwitch.ariaChecked=String(on)})
  area('双向同步偏好',hint(cfg?.dir||'选择双方设备可访问的目录。'),hint('仅同步已保存的所选偏好。模型连接、自动记忆、密钥、授权及内容留在本机。'),
    ...[-1,0,1,2].map(i=>pick(scopes,i,i===-1?'通用':modes[i][0])),
    ...Object.keys(names).map(k=>pick(categories,k,names[k])),
    autoSwitch,buttons)
  const secure=await api('workExchange',{op:'status'})
  const selected=new Set(secure?.selection||[])
  let autoWork=!!secure?.auto
  const workToggle=providerSwitch('应用后在本次启动期间自动同步',autoWork,async on=>{
    if(!on)await api('workExchange',{op:'stop'})
    autoWork=on;workToggle.ariaChecked=String(on)
  })
  const labels={assistants:'聊天助手',templates:'提示词模板',workflows:'工作流定义'}
  const password=studio.field('同步密码，至少 8 位')
  password.type='password';password.autocomplete='off'
  async function workPreview(reuse){
    const raw=localStorage.getItem('slash.custom')
    const result=await api('workExchange',{op:'preview',reuse,raw,selection:[...selected],password:password.value,auto:autoWork})
    if(!result)return
    password.value=''
    const d=insights.dialog('核对加密资料','pref-transfer'),choices={}
    d.append(el('p','',result.file),hint('同一项有两种版本时请逐项核对。不会自动删除缺少的一端。接收的工作流需检查项目、模型和工具后重新保存。'))
    if(!result.diff.length)d.append(hint('所选资料已经一致。'))
    for(const item of result.diff){
      const row=el('div','sync-change')
      const options=[['skip','本次跳过']]
      if(item.local)options.push(['push',item.remote?'以本机为准':'写入目录'])
      if(item.remote)options.push(['pull',item.collision?'保留两份，目录助手自动改名':item.local?'以目录为准':'读取到本机'])
      if(!item.missing)options.push(['both','保留两份'])
      if(item.direction==='conflict')options.unshift(['','请选择处理方式'])
      const title=labels[item.type]+' · '+(item.local||item.remote)+(item.collision?'（同名助手）':'')
      const choice=formSelect(title,options,item.direction==='conflict'?'':item.direction)
      choice.onchange=()=>{choices[item.key]=choice.value;update()}
      row.append(el('strong','',title),hint('本机 '+(item.local||'无')+' · 目录 '+(item.remote||'无')),choice)
      if(item.left!==undefined)row.append(settingsDetails('查看内容',el('strong','','本机'),el('pre','',item.left),el('strong','','目录'),el('pre','',item.right)))
      d.append(row)
    }
    const error=hint(''),footer=el('footer','')
    const apply=button('check','应用同步',async()=>{
      apply.disabled=true
      try{
        const current=localStorage.getItem('slash.custom')
        const resultData=await api('workExchange',{op:'apply',token:result.token,raw:current,choices})
        let warning=''
        if(resultData.templates){
          if(localStorage.getItem('slash.custom')!==current)warning='另一窗口修改了模板，请重新预览。'
          else try{
            localStorage.setItem('slash.custom',JSON.stringify(resultData.templates))
            slashMenu.refreshPins()
            await api('workExchange',{op:'ack',token:result.token,raw:localStorage.getItem('slash.custom')})
          }catch{warning='本机模板未完成同步，请检查存储后重新预览。'}
        }
        d.close();await draw()
        note(warning||'加密同步完成 · 写入 '+resultData.pushed+' 项，读取 '+resultData.pulled+' 项')
      }catch(e){error.textContent=providerError(e)+'。请关闭后重新预览。'}
    })
    function update(){apply.disabled=result.diff.some(item=>item.direction==='conflict'&&!choices[item.key])}
    apply.className='primary';update()
    footer.append(button(null,'取消',()=>d.close()),apply)
    d.append(error,footer)
    d.addEventListener('close',()=>api('workExchange',{op:'discard',token:result.token}).catch(()=>{}),{once:true})
    d.showModal()
  }
  const secureButtons=row(btn('folder-sync','选择目录并预览',()=>workPreview(false)))
  if(secure)secureButtons.prepend(btn('refresh-cw','预览当前目录',()=>workPreview(true)))
  area('加密同步工作资料',hint(secure?.dir||'选择双方设备可访问的目录。'),
    hint('仅同步勾选项。自动同步每 30 秒在空闲时检查，遇到冲突暂停，退出后需重新输入密码。密码不写入磁盘。接收的工作流关闭定时，完全访问改为逐次审批。引用接收助手的计划也会关闭。'),
    ...Object.keys(labels).map(k=>pick(selected,k,labels[k])),workToggle,password,secureButtons)
  area('手动读写完整偏好',hint('在两台设备上选择同一个同步目录。先在当前设备写入，再到另一台设备读取。目录由你自己的同步软件传输。'),
    hint('包含主题、功能偏好、上下文策略、附件上限和并发数。不会同步密钥、聊天、记忆、任务、项目权限或外部服务授权。'),
    row(btn('folder-up','写入同步目录',()=>sync('push')),btn('folder-down','从目录读取',()=>sync('pull'))),status)
})
