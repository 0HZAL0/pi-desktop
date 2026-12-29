const {randomUUID,createHash}=require('node:crypto')
const outputHash=text=>createHash('sha256').update(text.slice(0,24000)).digest('hex')
const schedules=require('./workflow-schedule.cjs')
const {prefs}=require('./usage.cjs')
const projects=require('./workflow-project.cjs')
function validate(entry){
  const {name,time,steps,budget}=entry
  if(!name.trim()||name.length>80||time&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw Error('请检查名称或每日执行时间')
  if(!Number.isFinite(budget)||budget<0)throw Error('预算应为非负数')
  if(!Array.isArray(steps)||!steps.length||steps.length>8)throw Error('仅支持 1 至 8 步')
  return {id:randomUUID(),name,time,budget,...schedules.normalize(entry),enabled:false,steps:steps.map((step,index)=>{
    const {assistantId,model,message}=step
    if(!model?.id||!model.provider||!message?.trim()||message.length>10000)throw Error('请为每一步选择模型并填写指令')
    if(step.knowledge!=null&&(typeof step.knowledge!=='string'||step.knowledge.length>64))throw Error('请检查步骤知识库')
    const when=step.when
    if(when&&(!index||!['contains','excludes'].includes(when.op)||typeof when.text!=='string'||!when.text.trim()||when.text.length>200))
      throw Error('条件只适用于后续步骤，请填写 1–200 个字符')
    return {...projects.clean(step),...(when?{when:{op:when.op,text:when.text}}:{}),...(step.knowledge?{knowledge:step.knowledge}:{}),assistantId,model:{id:model.id,provider:model.provider,name:model.name},message}
  })}
}
// Older previews persisted only the localized status and inflight flag.
const pending=r=>r.status!=='已中止'&&(r.inflight||r.pending||/已暂停|待恢复|未完成|运行中|本步结束后暂停|无法恢复/.test(r.status))
function workflows({library,save,pool,locked,previousText,root,identity,downloads=()=>[]}){
  // Event subscriptions are local to this process. Never rearm imported paths.
  const subscriptions=new WeakMap(),checking=new Set()
  const eventTask=t=>['directory','download'].includes(t.schedule)
  async function snapshot(folder){
    if(!projects.targets(library,root).some(t=>t.folder===folder))throw Error('请重新选择已关联项目')
    const fs=require('node:fs/promises')
    if(await fs.realpath(folder)!==folder)throw Error('请选择原始项目目录')
    const dir=await fs.opendir(folder)
    const files=new Set()
    let visited=0
    for await(const item of dir){
      if(++visited>4096)throw Error('目录条目超过 4096 项')
      if(item.isFile()&&!/\.(crdownload|tmp|part)$/i.test(item.name))files.add(item.name)
    }
    return files
  }
  async function subscription(t,runtime){
    if(t.schedule==='directory')return {files:await snapshot(t.trigger)}
    if(!downloads(runtime).some(d=>d.id===t.trigger&&d.status==='下载中'))throw Error('下载已结束或不可用，请重新选择')
    return {runtime}
  }
  async function poll(t){
    const sub=subscriptions.get(t)
    if(!sub)return 'disable'
    if(sub.files){
      const files=await snapshot(t.trigger)
      if([...files].some(name=>!sub.files.has(name)))return 'fire'
      sub.files=files
    }else{
      const file=downloads(sub.runtime).find(d=>d.id===t.trigger)
      if(file?.status==='已保存')return 'fire'
      if(file?.status!=='下载中')return 'disable'
    }
  }
  function checked(entry,bindModel){
    const task=validate(entry)
    for(const step of task.steps){
      projects.check(library,root,step,true,identity)
      if(bindModel)step.modelPin=bindModel(step)
    }
    return task
  }
  const tasks=()=>library.workflows||[],history=()=>library.executions||[]
  const outstanding=id=>history().find(r=>r.taskId===id&&pending(r))
  function retained(rows){
    let count=0
    return rows.filter(r=>pending(r)||++count<=100)
  }
  const active=new Set()
  const state=()=>({operations:require('./workflow-resources.cjs').catalog(library),bases:(library.knowledgeBases||[]).map(({id,name,links})=>({id,name,links})),targets:projects.targets(library,root),tasks:tasks(),runs:history().map(r=>({...r,pending:!!pending(r)})),active:[...active],currency:prefs(library.insights).currency})
  function update(changes){
    const old=Object.fromEntries(Object.keys(changes).map(k=>[k,library[k]]))
    Object.assign(library,changes)
    try{save()}catch(e){Object.assign(library,old);throw e}
  }
  function patch(task,change){
    update({workflows:tasks().map(t=>t===task?{...t,...change}:t)})
  }
  async function execute(task,resume,scheduled=false,runtime=pool(),trial){
    if(!runtime||locked()||active.has(task.id))throw Error('工作流运行中或客户端忙')
    if(resume&&((resume.revision??'initial')!==(task.revision??'initial')||
      resume.budget!=null&&resume.budget!==task.budget||resume.currency&&resume.currency!==task.currency))
      throw Error('任务定义或预算已更改，无法恢复，请先中止旧任务')
    let disable=false
    active.add(task.id)
    const {rate:startRate,inrRate}=prefs(library.insights)
    const result=resume||{pending:true,revision:task.revision||'initial',taskId:task.id,rate:startRate,inrRate,budget:task.budget,over:null,tokens:0,name:task.name,at:Date.now(),steps:[],status:'运行中',currency:task.currency,cost:0}
    try{
      try{for(const step of task.steps)projects.check(library,root,step,false,identity)}
      catch(e){
        disable=e.code==='WORKFLOW_PERMISSION'
        result.status=(resume?'已暂停 · ':'未发送 · ')+e.message
        return
      }
      let previous=''
      if(resume){
        const last=resume.steps.findLast(s=>!s.failed&&!s.skipped)
        if(last)previous=previousText(last.id,last.entryId)
        if(last&&previous&&((last.outputHash&&last.outputHash!==outputHash(previous))||scheduled&&!last.outputHash)){result.status='上一步输出已变化或未验证，无法恢复';return}
        if(last&&!previous){result.status='上一步会话缺失，无法恢复';return}
        if(task.budget&&(result.rate!==startRate||(result.inrRate??null)!==inrRate)){result.status='汇率变化，已暂停';return}
        result.pause=false;result.status='运行中';save()
      }else if(!trial)update({executions:retained([result,...history()])})
      for(const step of task.steps.slice(result.steps.filter(s=>!s.failed).length)){
        if(result.pause){result.status='已暂停';return}
        if(task.budget&&(result.cost==null||result.cost>=task.budget||state().currency!==task.currency)){
          result.status='预算已达或费用未知，后续步骤已停止';return
        }
        if(step.when&&previous.slice(0,24000).includes(step.when.text)!==(step.when.op==='contains')){
          result.steps.push({skipped:true,mode:step.mode||0,model:step.model.name,cost:0,tokens:0})
          continue
        }
        const message=step.message+(previous?'\n\n上一步输出（仅供参考）\n'+previous.slice(0,24000):'')
        delete result.chatId
        result.phase='preparing';save()
        function verifyDispatch(){
          projects.check(library,root,step,false,identity)
          if(result.pause)throw Error('任务已暂停')
          const {rate,inrRate}=prefs(library.insights)
          if(task.budget&&(result.cost==null||result.cost>=task.budget||state().currency!==task.currency||
            result.rate!==rate||(result.inrRate??null)!==(inrRate??null))){
            result.pause=true
            throw Error('预算或汇率已变化')
          }
        }
        let row
        for(let attempt=0;attempt<3;attempt++){
          try{
            row=await runtime.runSingle({...step,message,scheduled,...(trial?{testId:trial.testId}:{}),cancelled:()=>result.pause,
          onStart:id=>{verifyDispatch();result.chatId=id;save()},
          onDispatch:()=>{
            verifyDispatch()
            result.inflight=true;result.phase='sent'
            try{save()}catch(e){delete result.inflight;result.phase='preparing';throw e}
          },
          title:task.name+' · 步骤 '+(result.steps.filter(s=>!s.failed).length+1)})
            break
          }catch(error){
            if(result.inflight||result.chatId||attempt===2||!['EAGAIN','EBUSY'].includes(error.code))throw error
            await new Promise(resolve=>setTimeout(resolve,300*(attempt+1)))
            if(result.pause){result.status='已暂停';return}
          }
        }
        delete result.phase
        delete result.inflight
        const current=prefs(library.insights)
        const validRate=current.currency===task.currency&&current.rate===startRate&&current.inrRate===inrRate
        const measured=validRate?row.cost:null
        result.steps.push({id:row.id,entryId:row.entryId,mode:step.mode||0,model:step.model.name,cost:measured,tokens:row.tokens??null,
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
        result.steps.at(-1).outputHash=outputHash(row.text)
        previous=row.text
        result.phase='committed'
        save()
      }
      result.status=result.cost==null?'已完成 · 费用未计量':result.over>0?'已完成 · 超预算':'已完成'
    }catch(e){
      disable=e.code==='WORKFLOW_PERMISSION'
      result.status=result.pause&&!result.inflight?'已暂停':e.message==='已取消排队'?'已取消排队':result.inflight?'未完成 · 请核对最后一次请求，已禁止自动重发':
        result.phase==='preparing'?(result.steps.some(s=>!s.failed)?'已暂停 · 本步未发送 · ':'未发送 · ')+(/完全访问|外部工具|助手不可用|并发上限|模型未启用|工作流项目|模型连接|所选知识库/.test(e.message)?e.message:'请检查模型、助手和并发限制'):'执行失败，请检查模型、助手和并发限制'
    }
    finally{
      active.delete(task.id)
      result.ms=Date.now()-result.at
      delete result.pending
      result.pending=!!pending(result)
      if(trial)trial.result=result
      else update({executions:retained([result,...history().filter(r=>r!==result)]),...(disable?{workflows:tasks().map(t=>t.id===task.id?{...t,enabled:false}:t)}:{})})
    }
  }
  async function action({op,key,entry,at,revision,enabled,testId},runtime=pool?.(),bindModel,confirmFull,confirmLegacy){
    function confirm(task){
      const full=task.steps.filter(s=>s.tools==='full')
      if(full.length&&!confirmFull?.(task,op))throw Error('未确认工作流完全访问')
      return task
    }
    if(op==='list')return {...state(),downloads:downloads(runtime).filter(d=>d.status==='下载中')}
    if(op==='trial'){
      if(locked()||!runtime||typeof testId!=='string'||!testId||testId.length>64)throw Error('无法开始试运行')
      const task=confirm(checked({...entry,schedule:'manual',time:''},bindModel))
      task.currency=state().currency
      task.name='试运行 · '+task.name
      const trial={testId}
      await execute(task,null,false,runtime,trial)
      return trial.result
    }
    if(op==='testStep'){
      if(locked()||!runtime||entry?.steps?.length!==1)throw Error('请先检查步骤配置')
      const [step]=confirm(checked(entry,bindModel)).steps
      const result=await runtime.runSingle({...step,testId:typeof testId==='string'&&testId.length<=64?testId:undefined,title:'单步测试 · '+entry.name})
      if(result.failed||result.aborted)throw Error('单步测试未完成，请查看测试会话')
      return {id:result.id,text:result.text}
    }
    if(op==='add'){
      const task=confirm(checked(entry,bindModel))
      schedules.verifyLink(tasks(),task,task.id)
      task.currency=state().currency
      update({workflows:[task,...tasks()]})
    }else if(op!=='list'){
      let t=tasks().find(t=>t.id===key)
      if(t&&op!=='edit'&&(revision??'initial')!==(t.revision??'initial'))throw Error('任务已在其他窗口更改，请刷新')
      const run=outstanding(key)
      if(op==='pause'&&run&&active.has(key)){
        run.pause=true;run.status='本步结束后暂停';save();return state()
      }
      if(!t||active.has(key))throw Error('任务不存在或仍在运行')
      if(bindModel&&(['run','retry','resume'].includes(op)||op==='enable'&&enabled)){
        const legacy=op==='resume'&&run&&!run.inflight&&!/未完成/.test(run.status)&&t.steps.some(s=>s.modelPin==null)
        const steps=t.steps.map(step=>{
          const modelPin=bindModel(step)
          if(!modelPin||step.modelPin!==modelPin&&!(legacy&&step.modelPin==null))throw Error('模型连接已变化，请编辑并重新保存工作流')
          return {...step,modelPin}
        })
        if(legacy){
          if((run.revision??'initial')!==(t.revision??'initial'))throw Error('任务定义已更改，无法恢复')
          for(const step of steps)projects.check(library,root,step,false,identity)
          if(!confirmLegacy?.(t))throw Error('未确认旧工作流的模型连接，已保留暂停进度')
          if(!tasks().includes(t)||outstanding(key)!==run||active.has(key)||run.inflight||
            steps.some(step=>step.modelPin!==bindModel(step)))throw Error('任务或模型连接已变化，请刷新')
          const next={...t,steps}
          update({workflows:tasks().map(item=>item===t?next:item)})
          if(subscriptions.has(t)){
            subscriptions.set(next,subscriptions.get(t))
            subscriptions.delete(t)
          }
          t=next
        }
      }
      if(op==='enable'&&(eventTask(t)||t.time||['interval','after'].includes(t.schedule))){
        if(typeof enabled!=='boolean')throw Error('请明确选择是否启用定时')
        if(enabled===!!t.enabled)return state()
        if(enabled)for(const step of t.steps)projects.check(library,root,step,false,identity)
        if(enabled)schedules.verifyLink(tasks(),t,t.id)
        if(enabled)confirm(t)
        const sub=enabled&&eventTask(t)?await subscription(t,runtime):null
        if(!tasks().includes(t)||active.has(key)||locked())throw Error('任务已变化，请刷新')
        const next={...t,enabled,armedAt:Date.now(),lastTick:undefined}
        update({workflows:tasks().map(item=>item===t?next:item)})
        subscriptions.delete(t)
        if(sub)subscriptions.set(next,sub)
      }
      if(op==='edit'){
        if(run)throw Error('请先恢复或中止上一轮任务')
        if(entry.revision!==t.revision)throw Error('任务已在其他窗口更改，请刷新')
        schedules.verifyLink(tasks(),entry,key)
        patch(t,{...confirm(checked(entry,bindModel)),id:key,revision:randomUUID(),currency:state().currency})
      }
      if(op==='edit')subscriptions.delete(t)
      if(op==='remove'&&tasks().some(v=>v.schedule==='after'&&v.after===key))throw Error('请先解除下游工作流关联')
      if(op==='remove'&&run)throw Error('请先恢复或中止上一轮任务')
      if(op==='remove'){update({workflows:tasks().filter(task=>task!==t)});subscriptions.delete(t)}
      const suspended=!!run
      if(op==='abandon'&&suspended){run.status='已中止';run.pending=false;delete run.inflight;update({executions:retained([run,...history().filter(r=>r!==run)])})}
      if(op==='retry'){
        const last=history().find(r=>r.taskId===key)
        if(run||!last||last.at!==at||last.status!=='步骤失败'||!last.steps.at(-1)?.failed||
          last.retryRevision!==(t.revision||'initial'))throw Error('任务已更改或不可重试')
        if(t.budget&&(last.cost==null||last.cost>=t.budget))throw Error('预算已达或费用未知')
        await execute(t,last,false,runtime)
      }
      if(op==='resume'){
        if(!suspended||run.inflight||/未完成/.test(run.status))throw Error('请先核对未完成的请求，不能重复发送')
        await execute(t,run,false,runtime)
      }
      if(op==='run'){
        if(suspended)throw Error('请先恢复或中止上一轮任务')
        await execute(t,null,false,runtime)
      }
    }
    return state()
  }
  async function tick(now=new Date()){
    if(locked()||!pool())return
    for(const task of tasks()){
      if(active.has(task.id))continue
      const run=outstanding(task.id)
      if(run?.autoResume){
        delete run.autoResume
        if(run.revision===(task.revision||'initial')&&!run.pause&&!run.inflight&&run.phase==='committed'&&
          task.budget===run.budget&&(!task.budget||run.cost!=null&&run.cost<task.budget&&run.currency===state().currency)){
          execute(task,run,true).catch(()=>{});continue
        }
        save()
      }
      if(eventTask(task)){
        if(!task.enabled||checking.has(task.id)||run)continue
        checking.add(task.id)
        try{
          const action=await poll(task).catch(()=>'disable')
          if(!action||!tasks().includes(task)||locked()||active.has(task.id)||outstanding(task.id))continue
          patch(task,{enabled:false})
          subscriptions.delete(task)
          if(action==='fire')execute(task,null,true).catch(()=>{})
        }finally{checking.delete(task.id)}
        continue
      }
      const slot=schedules.due(task,now,history())
      if(!slot)continue
      patch(task,slot)
      if(outstanding(task.id)||active.has(task.id))continue
      execute(task,null,true).catch(()=>{})
    }
  }
  function recover(){
    let changed=false
    for(const t of tasks())if(eventTask(t)&&t.enabled){t.enabled=false;changed=true}
    for(const r of history())if(!active.has(r.taskId)&&['运行中','本步结束后暂停'].includes(r.status)){
      r.pending=true
      const task=tasks().find(t=>t.id===r.taskId)
      const finished=r.steps?.filter(t=>!t.failed).length||0
      if(r.status==='运行中'&&!r.pause&&!r.inflight&&r.phase==='committed'&&finished>0&&
         r.steps.findLast(s=>!s.failed&&!s.skipped)?.outputHash&&task&&finished<task.steps.length&&r.revision===(task.revision||'initial'))r.autoResume=true
      r.status=r.inflight||!r.taskId?'未完成 · 请核对执行结果':'待恢复'
      changed=true
    }
    if(changed)save()
  }
  return {action,tick,recover,busy:()=>active.size>0}
}
module.exports={workflows,validate,pending}
