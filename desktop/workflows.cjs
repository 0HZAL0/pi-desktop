const {randomUUID}=require('node:crypto')
const {prefs}=require('./usage.cjs')
function validate(entry){
  const {name,time,steps,budget}=entry
  if(!name.trim()||name.length>80||time&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw Error('请检查名称或每日执行时间')
  if(!Number.isFinite(budget)||budget<0)throw Error('预算应为非负数')
  if(!Array.isArray(steps)||!steps.length||steps.length>8)throw Error('仅支持 1 至 8 步')
  return {id:randomUUID(),name,time,budget,enabled:false,steps:steps.map(({assistantId,model,message})=>{
    if(!model?.id||!model.provider||!message?.trim()||message.length>10000)throw Error('请为每一步选择模型并填写指令')
    return {assistantId,model:{id:model.id,provider:model.provider,name:model.name},message}
  })}
}
function workflows({library,save,pool,locked,previousText}){
  const tasks=()=>library.workflows||[],history=()=>library.executions||[]
  // Older previews persisted only the localized status and inflight flag.
  const pending=r=>r.status!=='已中止'&&(r.inflight||r.pending||/已暂停|待恢复|未完成|运行中|本步结束后暂停|无法恢复/.test(r.status))
  const outstanding=id=>history().find(r=>r.taskId===id&&pending(r))
  function retained(rows){
    let count=0
    return rows.filter(r=>pending(r)||++count<=100)
  }
  const active=new Set()
  const state=()=>({tasks:tasks(),runs:history().map(r=>({...r,pending:!!pending(r)})),active:[...active],currency:prefs(library.insights).currency})
  function update(changes){
    const old=Object.fromEntries(Object.keys(changes).map(k=>[k,library[k]]))
    Object.assign(library,changes)
    try{save()}catch(e){Object.assign(library,old);throw e}
  }
  function patch(task,change){
    update({workflows:tasks().map(t=>t===task?{...t,...change}:t)})
  }
  async function execute(task,resume){
    const runtime=pool()
    if(!runtime||locked()||active.has(task.id))throw Error('工作流运行中或客户端忙')
    active.add(task.id)
    const {rate:startRate,inrRate}=prefs(library.insights)
    const result=resume||{pending:true,taskId:task.id,rate:startRate,inrRate,budget:task.budget,over:null,tokens:0,name:task.name,at:Date.now(),steps:[],status:'运行中',currency:task.currency,cost:0}
    try{
      let previous=''
      if(resume){
        const last=resume.steps.findLast(s=>!s.failed)
        if(last)previous=previousText(last.id)
        if(last&&!previous){result.status='上一步会话缺失，无法恢复';return}
        if(task.budget&&(result.rate!==startRate||(result.inrRate??null)!==inrRate)){result.status='汇率变化，已暂停';return}
        result.pause=false;result.status='运行中';save()
      }else update({executions:retained([result,...history()])})
      for(const step of task.steps.slice(result.steps.filter(s=>!s.failed).length)){
        if(result.pause){result.status='已暂停';return}
        if(task.budget&&(result.cost==null||result.cost>=task.budget||state().currency!==task.currency)){
          result.status='预算已达或费用未知，后续步骤已停止';return
        }
        const message=step.message+(previous?'\n\n上一步输出（仅供参考）\n'+previous.slice(0,24000):'')
        delete result.chatId
        result.phase='preparing';save()
        const row=await runtime.runSingle({...step,message,
          onStart:id=>{result.chatId=id;save()},
          onDispatch:()=>{
            result.inflight=true;result.phase='sent'
            try{save()}catch(e){delete result.inflight;result.phase='preparing';throw e}
          },
          title:task.name+' · 步骤 '+(result.steps.filter(s=>!s.failed).length+1)})
        delete result.phase
        delete result.inflight
        const current=prefs(library.insights)
        const validRate=current.currency===task.currency&&current.rate===startRate&&current.inrRate===inrRate
        const measured=validRate?row.cost:null
        result.steps.push({id:row.id,model:step.model.name,cost:measured,tokens:row.tokens??null,
          tokenSummary:row.tokenSummary,costSummary:validRate?row.costSummary:undefined})
        result.tokens=result.tokens==null||row.tokens==null?null:result.tokens+row.tokens
        result.cost=result.cost==null||measured==null?null:result.cost+measured
        result.over=result.cost==null?null:task.budget?Math.max(0,Number((result.cost-task.budget).toFixed(10))):0
        if(row.failed||row.aborted||!row.text){
          result.steps.at(-1).failed=true
          result.status=row.aborted?'已中止':'步骤失败'
          result.retryRevision=task.revision||'initial'
          return
        }
        previous=row.text
        save()
      }
      result.status=result.cost==null?'已完成 · 费用未计量':result.over>0?'已完成 · 超预算':'已完成'
    }catch(e){
      result.status=result.inflight?'未完成 · 请核对最后一次请求，已禁止自动重发':
        result.phase==='preparing'?'未发送 · '+(/助手不可用|并发上限|模型未启用/.test(e.message)?e.message:'请检查模型、助手和并发限制'):'执行失败，请检查模型、助手和并发限制'
    }
    finally{
      active.delete(task.id)
      result.ms=Date.now()-result.at
      delete result.pending
      result.pending=!!pending(result)
      update({executions:retained([result,...history().filter(r=>r!==result)])})
    }
  }
  async function action({op,key,entry,at}){
    if(op==='testStep'){
      if(locked()||!pool()||entry?.steps?.length!==1)throw Error('请先检查步骤配置')
      const [step]=validate(entry).steps
      const result=await pool().runSingle({...step,title:'单步测试 · '+entry.name})
      if(result.failed||result.aborted)throw Error('单步测试未完成，请查看测试会话')
      return {id:result.id,text:result.text}
    }
    if(op==='add'){
      const task=validate(entry)
      task.currency=state().currency
      update({workflows:[task,...tasks()]})
    }else if(op!=='list'){
      const t=tasks().find(t=>t.id===key)
      const run=outstanding(key)
      if(op==='pause'&&run&&active.has(key)){
        run.pause=true;run.status='本步结束后暂停';save();return state()
      }
      if(!t||active.has(key))throw Error('任务不存在或仍在运行')
      if(op==='enable'&&t.time)patch(t,{enabled:!t.enabled})
      if(op==='edit'){
        if(run)throw Error('请先恢复或中止上一轮任务')
        if(entry.revision!==t.revision)throw Error('任务已在其他窗口更改，请刷新')
        patch(t,{...validate(entry),id:key,revision:randomUUID(),currency:state().currency})
      }
      if(op==='remove'&&run)throw Error('请先恢复或中止上一轮任务')
      if(op==='remove')update({workflows:tasks().filter(task=>task!==t)})
      const suspended=!!run
      if(op==='abandon'&&suspended){run.status='已中止';run.pending=false;delete run.inflight;update({executions:retained([run,...history().filter(r=>r!==run)])})}
      if(op==='retry'){
        const last=history().find(r=>r.taskId===key)
        if(run||!last||last.at!==at||last.status!=='步骤失败'||!last.steps.at(-1)?.failed||
          last.retryRevision!==(t.revision||'initial'))throw Error('任务已更改或不可重试')
        if(t.budget&&(last.cost==null||last.cost>=t.budget))throw Error('预算已达或费用未知')
        await execute(t,last)
      }
      if(op==='resume'){
        if(!suspended||run.inflight||/未完成/.test(run.status))throw Error('请先核对未完成的请求，不能重复发送')
        await execute(t,run)
      }
      if(op==='run'){
        if(suspended)throw Error('请先恢复或中止上一轮任务')
        await execute(t)
      }
    }
    return state()
  }
  async function tick(now=new Date()){
    if(locked()||!pool())return
    const minute=now.toTimeString().slice(0,5),day=now.toDateString()
    for(const task of tasks()){
      if(!task.enabled||task.time!==minute||task.day===day)continue
      // Consume this schedule slot even if the user resumes in the same minute.
      patch(task,{day})
      if(outstanding(task.id)||active.has(task.id))continue
      execute(task).catch(()=>{})
    }
  }
  function recover(){
    let changed=false
    for(const r of history())if(!active.has(r.taskId)&&['运行中','本步结束后暂停'].includes(r.status)){
      r.pending=true
      r.status=r.inflight||!r.taskId?'未完成 · 请核对执行结果':'待恢复'
      changed=true
    }
    if(changed)save()
  }
  return {action,tick,recover,busy:()=>active.size>0}
}
module.exports={workflows,validate}
