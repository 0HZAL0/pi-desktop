const {randomUUID}=require('node:crypto')
const {setTimeout:delay}=require('node:timers/promises')
const {clean}=require('./page.cjs')
const {maxWaitMs,checkSiteOrigin}=require('./tool.cjs')
const {address,safe}=require('./actions.cjs')
const {seal,unseal,locator,redact}=require('./state.cjs')
const {mutations,budget,classify,digest,decide,completionIssue,allowed}=require('./scheduler.cjs')
const terminal=j=>['已完成','已取消'].includes(j.status)
function reviewedClick(pending){
  if(!pending?.dispatched)return
  if(pending.action==='click')return 'click'
  if(pending.action!=='double_click')return
  // Old checkpoints have no count and cannot establish a double click.
  if(pending.clicks===2)return 'double_click'
  if(pending.clicks===1)return 'click'
}
// This state lives only until the same action is dispatched or abandoned.
function sameTarget(d,t){
  return d&&d.tab===t.id&&d.version===t.version&&d.epoch===t.epoch&&d.url===t.view.webContents.getURL()
}
// These handlers revalidate their own document-bound references before dispatch.
const preflightActions=new Set(['invoke','body','responsive','thumbnail','export_asset','export_assets','manifest'])
function jobs({execute,create,emit,policy,tabs,enabled,people,win,take,files}){
  const all=new Map(),d=policy.data,pending=new Set(),waiters=new Set()
  const checkpoints=d.jobs??=[]
  let closing=false
  const send=e=>{if(!closing&&!win.isDestroyed())win.webContents.send('pi-event',e)}
  const elapsed=j=>j.elapsed+(j.started?Date.now()-j.started:0)
  const describe=j=>({id:j.id,tab:j.t.id,owner:j.owner,title:j.title,task:clean(j.task),criteria:clean(j.criteria),model:j.model,
    profile:people.lookup(j.t.profile)?.name||'临时',origin:safe(j.url),status:j.status,steps:j.steps,requests:j.requests,elapsed:elapsed(j),
    budget:j.budget,priority:j.priority,phase:j.phase,review:!!j.pending,summary:j.summary,evidence:j.evidence.slice(-12),data:j.data,errors:j.errors,
    permission:j.permission,remaining:j.remaining,running:j.running})
  function persist(j){
    if(closing)return
    const index=checkpoints.findIndex(x=>x.id===j.id)
    if(index>=0)checkpoints.splice(index,1)
    if(j.status!=='已取消'){
      const payload={...describe(j),task:j.task,criteria:j.criteria,model:j.model,vision:j.vision,fallback:j.fallback,mode:j.mode,timeout:j.timeout,siteOrigin:j.siteOrigin,
        changed:!!j.changed,didClick:!!j.didClick,didDoubleClick:!!j.didDoubleClick,location:locator(j.url),identity:j.t.persistent?j.t.profile:'private',observation:j.observation,last:j.last,pending:j.pending,permission:null}
      const sealed=seal(payload)
      checkpoints.unshift({id:j.id,owner:j.owner,origin:safe(j.url),status:j.status,steps:j.steps,time:Date.now(),review:!!j.pending,sealed})
    }
    checkpoints.splice(50);policy.save()
  }
  function notify(j,alert=false){
    if(!j.t.manual)j.t.status=j.status
    if(!j.running&&j.status!=='排队中')for(const wake of waiters)wake(j)
    emit()
    send({type:'web-task',owner:j.owner,id:j.id,status:j.status,alert})
  }
  function pump(){
    if(closing||!enabled())return
    const active=[...all.values()].filter(x=>x.running)
    const ready=[...all.values()].filter(x=>!x.running&&!x.t.manual&&!x.t.paused&&x.status==='排队中').sort((a,b)=>b.priority-a.priority||a.queued-b.queued)
    for(const j of ready){
      if(active.length>=d.limit)break
      if(active.some(x=>x.t.profile===j.t.profile))continue
      active.push(j);void work(j)
    }
  }
  function queue(j){
    if(closing||j.running||terminal(j)||j.t.manual||j.pending)return
    j.status='排队中';j.queued=Date.now();j.t.paused=false;j.permission=null
    persist(j);notify(j);pump()
  }
  async function start(ctx,a,old){
    const owner=ctx.owner,source=tabs.get(a.tab),task=old?.task||a.text
    if(!enabled()||!owner||old&&old.mode!==ctx.mode)throw Error('请检查任务和所属会话')
    if(!task?.trim()||task.length>4096)throw Error('未启动任务。agent 需要 text（任务目标，1–4096 字符），criteria 只填验收条件')
    if(!old&&!a.url&&!source)throw Error('未启动任务。请在 url 参数中单独填写完整网址或提供已授权的 tab')
    if(a.tab&&(!source||source.owner!==owner||source.manual||source.paused||source.picking||source.busy))throw Error('来源页未交还当前对话')
    const version=source?.version
    const checkSource=()=>{
      if(source&&(tabs.get(a.tab)!==source||source.owner!==owner||source.manual||source.version!==version||
          source.taskOwner&&(!source.taskRun||source.taskRun!==ctx.run)))throw Error('标签授权已变化')
    }
    checkSource()
    const url=address(old?.location||a.url||source?.view.webContents.getURL())
    const siteOrigin=old?.siteOrigin??ctx.siteOrigin
    checkSiteOrigin(siteOrigin,url)
    const model=ctx.snapshot(old||d)
    const profile=await people.resolve(owner,a,url)
    checkSource()
    if(!enabled()||closing||ctx.valid&&!ctx.valid()||old&&all.has(old.id))throw Error('会话已经结束')
    const t=create(owner,profile.persistent,profile.profile)
    if(source&&a.identity==='current'&&!a.url)t.restore=url
    if(all.size>=60)for(const [id,item] of all){
      if(terminal(item)&&!pending.has(id))all.delete(id)
      if(all.size<50)break
    }
    const j={id:randomUUID(),title:ctx.title,task,criteria:a.criteria||'完成用户指定目标并提供证据',mode:ctx.mode,owner,
      evidence:[],data:[],errors:[],elapsed:0,requests:0,steps:0,budget:budget(d,task),priority:0,phase:'规划',remaining:task,timeout:d.timeout,
      fallback:d.fallback,...old,...model,t,url,siteOrigin,folder:ctx.folder,running:false,status:'准备中',pages:new Set([t]),fresh:true,delivery:d.delivery}
    t.job=j;all.set(j.id,j)
    if(j.pending){j.status='待复核';notify(j,true)}
    else queue(j)
    return describe(j)
  }
  async function work(j){
    j.running=true;j.started=Date.now()
    const controller=j.controller=new AbortController(),signal=controller.signal
    const valid=()=>!closing&&enabled()&&!signal.aborted&&tabs.has(j.t.id)&&j.t.job===j&&!j.t.manual&&!j.t.paused
    const guard=()=>{if(!valid())throw Error('任务中断');if(elapsed(j)>=j.budget.ms)throw Error('预算耗尽')}
    const timer=setTimeout(()=>controller.abort('预算耗尽'),Math.max(1,j.budget.ms-j.elapsed))
    const step=async a=>{
      guard()
      if(j.steps>=j.budget.steps)throw Error('预算耗尽')
      j.steps++
      j.status='执行中';notify(j)
      if(a.action==='handoff'){take(j.t,'需要人工协助');throw Error('等待交还')}
      if(a.action==='popup'||a.action==='new_tab'){
        if(j.pages.size>=6)throw Error('单任务最多六个标签')
        const url=address(a.action==='popup'?j.t.popup||j.t.lastPopup:a.url)
        checkSiteOrigin(j.siteOrigin,url)
        const child=create(j.owner,j.t.persistent,j.t.profile)
        j.pages.add(child);j.t=child;child.job=j;a={action:'open',url}
      }else if(a.tab&&a.tab!==j.t.id){
        const x=tabs.get(a.tab)
        if(!j.pages.has(x))throw Error('标签不属于任务')
        j.t=x
      }
      if(j.siteOrigin){
        // Check again after manual handoff or switching to a different task tab.
        const current=j.t.view.webContents.getURL()
        if(current&&current!=='about:blank')checkSiteOrigin(j.siteOrigin,current)
        if(a.action==='navigate'||a.action==='open')checkSiteOrigin(j.siteOrigin,a.url)
        if(a.action==='recover')checkSiteOrigin(j.siteOrigin,j.t.restore)
      }
      const effect=mutations.includes(a.action)
      if(effect){
        j.changed=true
        const key=digest([j.url,a.action,a.ref,a.text,a.refs,a.x,a.y])
        // Clicks are checked against the resolved control just before dispatch.
        const tracked=['click','double_click'].includes(a.action)&&j.last?.control
        if(j.pending||!tracked&&key===j.last?.key)throw Error('请核实上次操作')
        j.pending={action:a.action,key,at:Date.now()};persist(j)
      }
      let r
      const deferred=j.deferred
      const retrying=deferred?.input===a
      if(retrying&&!sameTarget(deferred,j.t)){
        j.deferred=j.pending=null
        throw Error('授权目标已变化，请重新观察')
      }
      // Re-observing the same target may itself need the pending read grant.
      // Never expose write or upload grants to this intermediate observation.
      const checking=a.action==='observe'&&sameTarget(deferred,j.t)
      const tickets=retrying?deferred.tickets:checking?
        new Map([...deferred.tickets].filter(([,ticket])=>ticket.type==='read')):new Map()
      let keep=false
      try{
        r=await execute(j.t,a,{mode:j.mode,owner:j.owner,folder:j.folder,run:j.id,valid,signal,tickets})
      }catch(e){
        if(e.beforeDispatch)j.pending=null
        if(j.permission&&e.beforeDispatch&&valid()&&(preflightActions.has(a.action)||a.ref?.startsWith(j.t.prefix+'-'))){
          j.deferred={input:a,version:j.t.version,epoch:j.t.epoch,tab:j.t.id,url:j.t.view.webContents.getURL(),tickets}
          keep=true
        }
        throw e
      }finally{
        if(retrying&&!keep)j.deferred=null
      }
      guard()
      j.url=j.t.view.webContents.getURL()||j.url
      if(r.dialog&&effect){
        // A dialog already open before the action is not evidence of a click.
        if(r.dispatched){
          j.pending.dispatched=true
          if(a.action==='double_click')j.pending.clicks=r.clicks
        }
        throw Error('请先处理网页对话框并核实结果')
      }
      const click=['click','double_click'].includes(a.action)
      const verified=!r.dispatched&&!r.waiting&&!r.uncertain&&r.verification?.matched!==false&&
        (!click||r.verification?.received===true||r.verification?.documentChanged===true)
      if(verified){
        if(click)j.didClick=true
        if(a.action==='double_click')j.didDoubleClick=true
        if(effect)j.last={...j.pending,action:a.action,time:Date.now()}
        j.pending=null
      }
      if(a.action==='attach_files'||a.action==='drop_files'){
        if(r.dispatched)j.remaining='核实文件是否已上传，禁止重复选择文件。'+j.remaining
      }
      if(r.text!=null)j.observation={text:clean(r.text).slice(0,1200),title:r.title,scrollY:r.scrollY,origin:safe(j.url)}
      j.evidence.push({time:Date.now(),action:a.action,...(click?{verified}:{}),site:safe(j.url),path:r.path,title:clean(r.title).slice(0,100),excerpt:clean(r.text).slice(0,220)})
      j.evidence=j.evidence.slice(-36)
      if(r.selected&&r.checkServerResult)j.remaining='已选定文件，核实上传结果，不要重复上传。'
      persist(j)
      return {...r,pages:[...j.pages].map(x=>({tab:x.id,origin:safe(x.view.webContents.getURL())})),files:files.list(j.owner,j.id)}
    }
    const observe=()=>step({action:'observe'})
    let failures=0,repeat=0,previous='',next=j.fresh?{action:'open',url:j.url}:j.t.crashed?{action:'recover'}:{action:'observe'}
    const visits=new Map()
    j.noProgress=false
    try{
      if(j.deferred){
        const {input}=j.deferred
        if(sameTarget(j.deferred,j.t)&&!j.fresh&&!j.t.uncertain){
          const observed=await observe()
          if(sameTarget(j.deferred,j.t)&&(preflightActions.has(input.action)||observed.elements?.some(x=>x.ref===input.ref)))next=input
        }
        if(next!==input)j.deferred=null
      }
      while(valid()){
        let state
        try{
          const y=j.observation?.scrollY
          state=await step(next)
          if(j.fresh&&y>0&&state.origin===safe(next.url)&&allowed(j,policy).includes('scroll'))state=await step({action:'scroll',y:Math.min(y,10000)})
          j.fresh=false;failures=0
        }catch(e){
          guard()
          if(j.pending||j.permission||++failures>2)throw e
          j.errors.push({time:Date.now(),reason:clean(e.message).slice(0,120)})
          if(['网络中断','连接超时'].includes(classify(e).kind)&&['open','navigate'].includes(next.action)&&!j.t.uncertain){
            await delay(1200*failures,null,{signal});continue
          }
          state={...await observe(),error:clean(e.message)}
        }
        if(j.pending)throw Error('派发后需要复核')
        // Count identical observations even when the planner alternates read tools.
        const reading=!!state.error||['observe','extract','accessibility','wait','frames','webmcp','inspect'].includes(next.action)
        if(!reading)visits.clear()
        const fingerprint=reading&&digest([j.t.id,j.url,next.action,state.error?null:next.ref,state.offset,state.text,state.scrollY,state.elements,state.tree,state.frames,state.tools,state.error])
        const seen=reading?(visits.get(fingerprint)||0)+1:0
        if(reading)visits.set(fingerprint,seen)
        j.noProgress=seen>=2
        const review=seen>=3
        // Recheck the actual document before reviewing a repeated auxiliary
        // read. The latest frames or diagnostics response can omit page text.
        if(review&&state.text==null&&!state.dialog)state={...state,...await observe()}
        const choice=await decide(j,state,policy,observe,()=>notify(j),guard,review)
        if(review&&!choice.summary&&choice.action!=='handoff')throw Error('重复观察未能确认结果，请复核证据')
        guard()
        if(choice.phase)j.phase=clean(choice.phase).slice(0,100)
        if(choice.remaining)j.remaining=clean(choice.remaining).slice(0,800)
        if(choice.data)j.data=[...j.data,JSON.stringify(redact(choice.data)).slice(0,3500)].slice(-10)
        if(choice.summary){
          const issue=completionIssue(j,choice)
          if(issue){
            j.summary=''
            if(choice.completed===false)j.errors.push({time:Date.now(),reason:'模型报告未完成 · '+clean(choice.summary).slice(0,140)})
            throw Error(issue)
          }
          j.summary=clean(choice.summary).slice(0,3000);j.status='已完成';j.remaining=''
          if(j.delivery==='continue'&&!j.claimed)pending.add(j.id)
          break
        }
        const key=digest([choice.action,choice.text,choice.ref,j.url,state.text,state.scrollY])
        repeat=key===previous?repeat+1:0;previous=key
        if(repeat>=2&&!reading)throw Error('重复操作没有进展')
        next=choice
      }
    }catch(e){
      if(!terminal(j)){
        j.status=j.permission?'等待授权':j.t.manual?'等待交还':signal.aborted?String(signal.reason):/预算/.test(e.message)?'预算耗尽':'待复核'
        j.errors.push({time:Date.now(),reason:clean(e.message).slice(0,160)})
      }
    }finally{
      clearTimeout(timer)
      j.elapsed=elapsed(j);j.started=0;j.running=false;j.controller=null
      if(!terminal(j)&&j.t.manual){j.status='等待交还';j.fresh=false}
      if(!terminal(j)&&signal.aborted&&!j.t.manual)j.status=String(signal.reason)
      if(!terminal(j)&&j.permission&&!j.t.manual)j.status='等待授权'
      if(!terminal(j)&&j.t.crashed&&!j.pending&&!j.t.uncertain&&!j.t.checkpoint?.changed&&!j.recovered&&!signal.aborted){
        j.recovered=true;j.status='排队中';j.queued=Date.now()
      }
      if(terminal(j))j.plan=null
      if(!closing&&all.has(j.id)){
        try{persist(j)}catch{j.status='检查点写入失败'}
        notify(j,true);pump()
      }
    }
  }
  function cancel(j){
    if(!j||terminal(j))return
    j.status='已取消';j.controller?.abort('已取消');pending.delete(j.id)
    j.plan=j.deferred=j.permission=null
    for(const x of j.pages){
      if(x.job!==j)continue
      x.version++
      if(x.busy&&!x.view.webContents.isDestroyed())x.view.webContents.stop()
      if(x.run===j.id)x.run=null
      x.paused=false
      x.attention=false
      x.handoffKind=null
      x.status='已取消'
      x.job=null
    }
    persist(j);notify(j,true)
  }
  function control(owner,a){
    if(a.cmd==='stop-all'){for(const j of all.values())if(j.owner===owner)cancel(j);return}
    const j=all.get(a.ref)
    if(!j||j.owner!==owner)throw Error('任务不属于此聊天')
    if(a.cmd==='cancel')return cancel(j)
    if(terminal(j))return
    if(a.cmd==='priority'){j.priority=(j.priority+1)%3;pump();return}
    if(a.cmd==='pause'){
      if(j.permission||j.pending&&!j.running)throw Error('请先处理待确认的步骤')
      j.t.paused=true;j.t.version++;j.status='已暂停';j.controller?.abort('已暂停')
      if(j.t.busy)j.t.view.webContents.stop()
      notify(j);return
    }
    if(j.running)throw Error('请等待当前步骤结束')
    if(a.cmd==='extend'){j.budget.steps+=d.steps;j.budget.requests+=d.requests;j.budget.ms+=d.minutes*60000}
    if(a.cmd==='approve'&&j.permission){
      if(j.deferred&&!sameTarget(j.deferred,j.t)){
        j.deferred=j.permission=null
        j.status='待复核';persist(j);notify(j)
        throw Error('授权目标已变化，请重新观察')
      }
      policy.approve(j.t,j.permission,a.scope,j.deferred?.tickets)
      j.permission=null
      if(j.fresh)j.t.uncertain=false
      if(j.pending){persist(j);notify(j);return}
    }
    if(a.cmd==='review'){
      if(j.t.dialog)throw Error('请先处理网页对话框并核实结果')
      const reviewed=reviewedClick(j.pending)
      if(reviewed){
        j.didClick=true
        if(reviewed==='double_click')j.didDoubleClick=true
        j.evidence.push({time:j.pending.at,action:reviewed,site:safe(j.url),reviewed:true})
        j.evidence=j.evidence.slice(-36)
      }
      j.last=j.pending||j.last
      j.pending=null;j.t.uncertain=false
      if(j.t.manual||j.permission){persist(j);notify(j);return}
    }
    if(j.pending)throw Error('请先人工核实操作结果')
    if(j.permission)throw Error('请先处理授权请求')
    if(j.t.manual)throw Error('请完成接管并交还')
    queue(j)
  }
  const list=owner=>[...all.values()].filter(j=>!owner||j.owner===owner).map(describe)
  async function wait(ctx,a){
    const ids=a.refs||[a.ref].filter(Boolean)
    const selected=[...all.values()].filter(j=>j.owner===ctx.owner&&(!ids.length||ids.includes(j.id)))
    if(ids.some(id=>!selected.some(j=>j.id===id)))throw Error('找不到本聊天的任务，请用 tasks 核对任务 ID')
    const end=Date.now()+Math.min(maxWaitMs,a.timeout||30000)
    // Wake on completion or pause. Keep a bounded fallback for context
    // invalidation, which does not necessarily emit a job notification.
    while(Date.now()<end&&ctx.valid()&&selected.some(j=>j.running||j.status==='排队中')){
      await new Promise(resolve=>{
        const timer=setTimeout(wake,Math.min(250,end-Date.now()))
        function wake(job){
          if(job&&!selected.includes(job))return
          clearTimeout(timer)
          waiters.delete(wake)
          resolve()
        }
        waiters.add(wake)
      })
    }
    if(!ctx.valid())throw Error('等待已停止')
    for(const j of selected)if(terminal(j)){j.claimed=true;pending.delete(j.id)}
    const completed=selected.length>0&&selected.every(j=>j.status==='已完成')
    return {completed,tasks:selected.map(describe),...(!completed&&{notice:'任务尚未全部成功。运行中请继续等待，暂停、取消或待复核时不得报告完成或重新启动。'})}
  }
  function restore(ctx,id){
    const entry=checkpoints.find(x=>x.id===id&&x.owner===ctx.owner),old=unseal(entry?.sealed)
    if(!old||all.has(id)||terminal(old)||old.owner!==ctx.owner||!old.location)throw Error('没有可恢复的检查点')
    return start(ctx,{identity:old.identity},old)
  }
  function claim(owner){
    const result=[]
    if([...all.values()].some(j=>j.owner===owner&&(j.running||j.status==='排队中')))return result
    for(const id of pending){
      const j=all.get(id)
      if(j?.owner===owner&&result.length<5){result.push(describe(j))}
    }
    return result
  }
  function ack(owner,ids){
    if(!Array.isArray(ids))return
    for(const id of ids)if(all.get(id)?.owner===owner&&pending.delete(id))all.get(id).claimed=true
  }
  return {list,start,control,restore,wait,pump,claim,ack,all,
    stop(t){if(t?.job)cancel(t.job)},
    resume(t){if(t.job&&!t.job.running&&!terminal(t.job))queue(t.job)},
    forget(owner){for(const j of all.values())if(j.owner===owner){cancel(j);pending.delete(j.id);all.delete(j.id)}
      d.jobs.splice(0,d.jobs.length,...d.jobs.filter(x=>x.owner!==owner));policy.save()},
    shutdown(){
      for(const j of all.values())if(!terminal(j)){
        try{persist(j)}catch{}
        j.controller?.abort('退出应用')
      }
      closing=true
    }
  }
}
module.exports={jobs}
