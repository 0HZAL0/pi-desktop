// One foreground Pi runtime per window. Keep only runtimes that still have work.
function createPool(create,config){
  const {emit,library,save,scheduler}=config
  const pool=Symbol('pool')
  const running=new Set(),unread=new Map()
  let switchingFrom
  const limit=()=>library.concurrency||3
  const info=()=>[...running].filter(r=>r.busy()).map(r=>({...r.describe(),automated:jobs.has(r)})).concat(scheduler?.list(pool)||[])
  const publish=()=>emit({type:'tasks',tasks:info(),paused:(library.chats||[]).filter(c=>c.paused).map(c=>c.id),unread:Object.fromEntries(unread),limit:limit()})
  const jobs=new Map(),checks=new Map(),askOnOpen=new Set(),compactErrors=new Map()
  // Reuse the owning Pi process for a threshold check before releasing it.
  // Never let an automated job create an additional, unbudgeted model call.
  async function checkBackground(r,id){
    const original=library.insights
    let prefs=original
    const mode=library.chats?.find(c=>c.id===id)?.mode??0
    const profile=library.modeSettings?.[mode]
    if(profile?.compression==='needed'||profile?.compression==='remind')return
    if(['threshold','smart'].includes(profile?.compression))prefs={...original,enabled:true,policy:'custom',
      threshold:profile.compression==='smart'?80:profile.threshold||80}
    if(!prefs?.enabled)return
    if(prefs.policy==='ask'){askOnOpen.add(id);return}
    const stats=await r.actions.contextStats(id)
    const u=stats?.contextUsage
    if(!running.has(r)||library.insights!==original||profile!==library.modeSettings?.[mode]||!require('./context-window.js').due(u,prefs))return
    await r.actions.compress({id,focus:''})
  }
  // Pi can send the final event before acknowledging clear_queue and abort.
  // Keep its transport alive until the recovery journal has consumed both replies.
  const stopping=new Map(),pausing=new WeakSet()
  function interrupt(r,source){
    if(!r)return
    if(!stopping.has(r)){
      const done=Promise.resolve(r.actions.abort(source)).finally(()=>stopping.delete(r))
      stopping.set(r,done)
    }
    return stopping.get(r)
  }
  function finishBackground(r,event,job){
    const id=r.id()
    const check=async()=>{
      try{
        if(!job&&event.type==='done'&&!event.failed&&!event.aborted&&!event.skipThreshold)await checkBackground(r,id)
      }catch(e){compactErrors.set(id,e.message)}
      finally{
        if(stopping.has(r))await stopping.get(r).catch(()=>{})
        checks.delete(id)
        if(r!==current&&r!==switchingFrom&&running.has(r)&&!r.busy())release(r)
        publish()
      }
    }
    checks.set(id,Promise.resolve().then(check))
  }
  function release(r){
    jobs.get(r)?.finish({aborted:true,failed:true})
    running.delete(r)
    r.stop()
  }
  function spawn(id){
    const r=create(id,event=>{
      const chatId=r.id()
      const job=jobs.get(r)
      if(event.type==='context-deferred'){
        if(event.hard)compactErrors.set(chatId,'等待确认时已切至后台，窗口不足时请手动压缩。')
        else askOnOpen.add(chatId)
        return
      }
      if(r!==current&&event.type==='done'&&event.budgetError)compactErrors.set(chatId,event.budgetError)
      if(job){
        if(job.testId&&event.type==='approval')emit({type:'workflow-test-approval',testId:job.testId,chatId,request:event})
        // Pi may start another stream after a transport error. Keep the
        // partial answer until a replacement actually arrives, and retain
        // the ledger rows for every attempt.
        if(event.type==='run-phase'&&event.phase==='auto_retry_start'){
          job.replacePartial=true
          job.retries=(job.retries||0)+1
        }
        if(event.type==='text'&&event.delta){
          job.text=(job.replacePartial?'':job.text)+event.delta
          job.replacePartial=false
        }
        if(event.type==='done'||event.type==='failure')job.finish({...event,failed:event.failed||event.type==='failure'})
      }
      if(['done','failure','approval','session-created','approval-closed'].includes(event.type)){
        if(event.type==='done'||event.type==='failure'){
          if(pausing.delete(r)&&event.aborted&&event.paused!==false){
            const c=library.chats.find(t=>t.id===chatId)
            if(c&&!c.paused){c.paused=true;save()}
          }
          if(event.type==='done'&&event.aborted)unread.delete(chatId)
          else if(r!==current||event.failed||event.type==='failure')unread.set(chatId,event.failed||event.type==='failure'?'failed':'unread')
          if(r!==current)finishBackground(r,event,job)
        }
        publish()
      }
      if(current===r)emit({...event,chatId})
      else if(['done','failure','session-created'].includes(event.type)){
        if(event.type!=='session-created')emit({type:'attachment-settled',id:chatId,aborted:event.aborted,failed:event.type==='failure'||(!event.aborted&&!!(event.failed||event.budgetError))})
        emit({type:'library-changed'})
      }
    })
    running.add(r)
    return r
  }
  let current=spawn(config.initialId)
  async function open(arg){
    if(switchingFrom)throw Error('正在切换会话，请稍候')
    const previous=current
    switchingFrom=previous
    try{return await switchRuntime(arg,previous)}
    finally{
      switchingFrom=null
      if(current!==previous&&running.has(previous)&&!previous.busy()&&!scheduler?.has(previous)&&
        !checks.has(previous.id())&&!jobs.has(previous))release(previous)
    }
  }
  async function switchRuntime(arg,previous){
    const target=arg.id||arg.resume
    if(checks.has(target))await checks.get(target)
    if(target&&[...running].some(r=>r.id()===target&&scheduler?.has(r)))throw Error('会话正在排队，请在运行中心管理')
    const existing=target&&[...running].find(r=>r.id()===target&&r.busy())
    if(existing){
      if(previous!==existing)previous.onBackground?.()
      current=existing
      unread.delete(target)
      publish()
      try{return await current.resume()}catch(e){if(running.has(previous))current=previous;throw e}
    }
    if(previous.busy()||scheduler?.has(previous)){
      if(!previous.id()||previous.compacting())throw Error('请等待当前操作完成')
      previous.onBackground?.()
      current=spawn()
    }
    let result
    try{result=await current.actions.open(arg)}
    catch(error){
      if(current!==previous&&running.has(previous)){
        const failed=current
        current=previous
        if(!failed.busy())release(failed)
      }
      throw error
    }
    result.checkThreshold=askOnOpen.delete(result.chat.id)
    result.compactError=compactErrors.get(result.chat.id)
    compactErrors.delete(result.chat.id)
    unread.delete(result.chat.id)
    publish()
    return result
  }
  const writesProject=args=>['edit','command','full'].includes(args.tools)||args.operations?.some(op=>op.startsWith('mcp/'))
  let closed=false
  function runSingle(args){
    if(closed)return Promise.reject(Object.assign(Error('窗口已关闭'),{code:'TASK_CANCELLED'}))
    if(!scheduler)return startSingle(args)
    const target=require('./workflow-project.cjs').check(library,config.root,args,false,config.identity)
    const folder=writesProject(args)?target:null
    return scheduler.schedule({pool,folder,scheduled:args.scheduled,cancelled:args.cancelled,
      info:{title:args.title||'后台任务',mode:args.mode||0,automated:true}},()=>startSingle(args))
  }
  async function startSingle(args){
    const {model,message,assistantId='',title,onStart,onDispatch,mode=0,folder=config.root,tools='none'}=args
    const project=require('./workflow-project.cjs').check(library,config.root,args,false,config.identity)
    if(!running.size)throw Error('窗口已关闭')
    if(config.count()>=limit())throw Error('已达到并发上限')
    if(assistantId&&!library.assistants?.some(a=>!a.deleted&&a.id===assistantId))throw Error('助手不可用')
    const r=spawn(),job={text:'',testId:args.testId,folder:writesProject(args)?project:null}
    const completion=new Promise(resolve=>{job.finish=resolve})
    jobs.set(r,job)
    try{
      const opened=await r.actions.open({mode,folder,remember:false,assistantId},false,tools)
      if(args.onDispatch||args.modelPin){
        const target=opened.models?.find(m=>m.id===model.id&&m.provider===model.provider)
        const prefs=require('./mode-settings.js')
        if(!target||!args.modelPin||require('./parameters.cjs').pin(target)!==args.modelPin||
          !prefs.visible(opened.models,prefs.read(library.modeSettings,mode)).includes(target))
          throw Error('模型连接已变化，请重新保存工作流')
      }
      await r.actions.model(model,false)
      if(!running.has(r))throw Error('任务已取消')
      require('./workflow-project.cjs').check(library,config.root,args,false,config.identity)
      onStart?.(r.id())
      const access={operations:args.operations,operationStamp:args.operationStamp,mode,assistantId,folder,
        interactive:args.interactive,fullEpoch:args.fullEpoch,projectStamp:args.projectStamp}
      const response=await r.actions.prompt({message,title,images:[],retrieval:args.knowledge?{ids:[args.knowledge]}:undefined},true,()=>{
        require('./workflow-project.cjs').check(library,config.root,args,false,config.identity)
        onDispatch?.()
      },tools,access)
      if(response?.disposition==='handled')job.finish({failed:true,aborted:true})
      publish()
      const {failed,aborted,budgetError}=await completion
      const answer=!failed&&!aborted&&args.modelPin&&config.workflowAnswer?.(r.id())
      const rows=config.ledger.read(r.id())
      const totals=require('./totals.js')
      const tokens=totals.tokens(rows),costSummary=totals.aggregate(rows,'cost')
      const timed=rows.filter(t=>Number.isFinite(t.speed))
      return {error:budgetError,first:rows.find(t=>Number.isFinite(t.first))?.first,duration:rows.filter(t=>Number.isFinite(t.duration)).reduce((n,r)=>n+r.duration,0)||null,tokenSummary:tokens,costSummary,tokens:tokens.missing?null:tokens.value,speed:timed.at(-1)?.speed,id:r.id(),text:args.modelPin&&config.workflowAnswer?answer?.text||'':job.text,entryId:answer?.entryId,retries:job.retries||0,failed:!!failed,aborted,model,
        cost:rows.length&&rows.every(t=>t.cost!=null)?rows.reduce((n,t)=>n+t.cost,0):null}
    }finally{
      if(stopping.has(r))await stopping.get(r).catch(()=>{})
      jobs.delete(r)
      if(current!==r&&r!==switchingFrom&&running.has(r))release(r)
      publish()
    }
  }
  const actions={}
  for(const key of Object.keys(current.actions))actions[key]=arg=>current.actions[key](arg)
  Object.assign(actions,{
    open,
    approveTest({id,choice,feedback,testId,chatId}){
      const r=testId&&[...jobs.keys()].find(r=>r.id()===chatId&&jobs.get(r)?.testId===testId)
      if(!r||!['once','deny'].includes(choice))throw Error('单步测试审批已失效')
      return r.actions.approve({id,choice,feedback})
    },
    async compare({id,message,models,fallback}){
      if(id!==current.id()||!message.trim()||message.length>50000||models.length!==2)throw Error('请输入要对比的内容')
      if(!scheduler&&config.count()+2>limit())throw Error('并发额度不足，需要两个空闲位置')
      const assistantId=current.describe().assistantId
      const compared=await Promise.all(models.map(async model=>{
        const args={message,model,title:'对比 · '+model.id+' · '+message,assistantId}
        const run=async args=>{
          try{return await runSingle(args)}
          catch(e){return {failed:true,aborted:closed||e.code==='TASK_CANCELLED',text:'',error:e.message,model:args.model}}
        }
        const result=await run(args)
        if(!fallback||!result.failed||result.aborted||result.text||/窗口|上下文|输出上限/.test(result.error))return result
        const next=await run({...args,model:fallback,title:'备用 · '+fallback.id})
        const {combine}=require('./totals.js')
        const summary=key=>combine([result,next].map(r=>r[key]??{value:null}))
        return {...next,retried:true,tokenSummary:summary('tokenSummary'),costSummary:summary('costSummary')}
      }))
      if(compared.every(t=>t.id&&library.chats?.some(c=>c.id===t.id))){
        const previous=library.comparisons
        const entry={key:require('node:crypto').randomUUID(),at:Date.now(),ids:compared.map(t=>t.id),
          models:compared.map(({model:{id,provider,name}})=>({id,provider,name}))}
        library.comparisons=[entry,...(previous||[])].slice(0,50)
        try{save()}catch{library.comparisons=previous;compared[0].historyError=true}
      }
      return compared
    },
    taskState:()=>({tasks:info(),unread:Object.fromEntries(unread),limit:limit()}),
    setConcurrency(value){
      if(!Number.isInteger(value)||value<1||value>6)throw Error('并发数必须在 1–6 之间')
      const before=library.concurrency
      library.concurrency=value
      try{save()}catch(error){library.concurrency=before;throw error}
      if(config.concurrencyChanged)config.concurrencyChanged()
      else publish()
    },
    async pauseTask(id){
      const r=[...running].find(r=>r.id()===id&&r.busy()&&!jobs.has(r))
      if(!r)throw Error('请在任务页暂停工作流')
      pausing.add(r)
      try{await interrupt(r)}catch(e){pausing.delete(r);throw e}
      emit({type:'library-changed'})
    },
    stopTask(id){return interrupt([...running].find(r=>r.id()===id&&r.busy()))},
    adjustTask(arg){scheduler?.adjust(arg)},
    abort(source){
      if(scheduler?.has(current))return scheduler.cancel(current)
      return interrupt(current,source)
    },
    async prompt(arg){
      const owner=current
      if(stopping.has(owner))await stopping.get(owner)
      if(current!==owner||arg.owner!==owner.id())throw Error('会话已切换，未发送')
      const launch=()=>{
        if(arg.owner!==owner.id()||!running.has(owner))throw Error('会话已切换，未发送')
        unread.delete(owner.id())
        return owner.actions.prompt(arg)
      }
      try{
        if(scheduler){
          if(scheduler.hasChat(owner.id())||owner.busy()||config.writing?.(owner.id()))throw Error('会话已有任务')
          return await scheduler.schedule({pool,owner,resolveFolder:()=>owner.writeFolder(arg),info:{...owner.describe(),title:owner.describe().title||arg.title}},launch)
        }
        if(config.count()>=limit())throw Error('已达到并发上限，请等待其他会话完成或调整并发数')
        return await launch()
      }finally{
        if(owner!==current&&owner!==switchingFrom&&running.has(owner)&&!owner.busy()&&!checks.has(owner.id()))release(owner)
        publish()
      }
    }
  })
  const any=(fn,...args)=>[...running].some(r=>r[fn](...args))
  return {actions,runSingle,syncTick:()=>current.syncTick(),mode:()=>current.mode(),publish,occupies:dir=>[...running].some(r=>jobs.has(r)?jobs.get(r).folder===dir:r.busy()&&r.writeFolder()===dir),
    stop:()=>{closed=true;scheduler?.cancel(pool);[...running].forEach(release)},
    busy:()=>!!scheduler?.has(pool)||checks.size>0||jobs.size>0||any('busy'),writing:id=>any('writing',id)||[...running].some(r=>r.id()===id&&scheduler?.has(r)),count:()=>[...running].filter(r=>r.busy()||jobs.has(r)).length,
    foreground:id=>current.id()===id,uses:(...args)=>any('uses',...args),
    disableComputer:id=>running.forEach(r=>r.disableComputer?.(id)),
    cancelPrediction:id=>running.forEach(r=>r.cancelPrediction?.(id)),
    invalidate:id=>running.forEach(r=>r.invalidate(id)),
    reset(){for(const r of running)if(r===current)r.reset();else release(r)}}
}
module.exports={createPool}
