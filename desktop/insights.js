const insights=(()=>{
  let stats,epoch=0,lastChat,working=false,runSummary,prompted,history=[]
  const fmt=(n,d=0)=>Number.isFinite(n)?n.toLocaleString('zh-CN',{maximumFractionDigits:d}):'未知'
  const money=n=>n==null?'未知':(info.insights.currency==='CNY'?'¥':'$')+fmt(n,n<0.001?9:6)
  const {aggregate,tokens:tokenCount,format:showTotal,lowerBound}=usageTotals
  const total=(rows,k,format=fmt)=>showTotal(aggregate(rows,k),format)
  const keys=tokenPricing.keys,labels=['输入','输出','缓存读取','缓存写入']
  const card=()=>by('context-card')
  const on=id=>features.enabled(id)
  const line=(a,b)=>{const row=el('div','meter-line');row.append(el('span','',a),el('strong','',b));return row}
  function followQuick(quick){
    const box=card()
    const listeners=new AbortController()
    const observer=new ResizeObserver(()=>{
      if(quick.open&&box.matches(':popover-open'))box.scrollTop=box.scrollHeight
    })
    const stop=()=>observer.disconnect()
    quick.ontoggle=()=>{
      stop()
      if(quick.open&&box.matches(':popover-open'))observer.observe(quick)
    }
    // Stop following once the reader deliberately scrolls away.
    box.onwheel=stop
    box.onpointerdown=e=>{if(e.target===box)stop()}
    box.addEventListener('keydown',e=>{
      if(['PageUp','PageDown','Home','End','ArrowUp','ArrowDown'].includes(e.key)&&!e.target.closest('.window-editor'))stop()
    },{signal:listeners.signal})
    quick.stopFollowing=()=>{stop();listeners.abort()}
  }
  const currentWindow=()=>contextWindows.resolve(contextWindows.forChat(info?.insights?.windows,chat),chat?.mode,model)
  function draw(){
    const b=by('context-ring'),u=stats?.contextUsage,used=u?.tokens,max=u?.contextWindow??currentWindow().limit
    const draft=attachmentUI.estimate(input.value.trim())
    const n=Number.isFinite(used)?used+(input.value.trim()||draft.attachments?draft.total:0):used
    const p=Number.isFinite(n)&&max>0?n/max*100:null
    b.hidden=!on('contextRing')
    b.classList.toggle('unknown',p===null)
    b.style.setProperty('--percent',Math.min(100,p??0))
    const tone=p>=95?'var(--danger)':p>=80?'light-dark(#a44b06,#ffab57)':p>=60?'light-dark(#b65030,#de805e)':'var(--soft)'
    for(const node of [b,card()])node.style.setProperty('--tone',tone)
    const waiting=n===null?'等待更新':'未知'
    b.dataset.tip=contextWindows.usageTip(n,max)
    b.ariaLabel='上下文窗口 · '+(p===null?waiting:fmt(n)+' / '+fmt(max)+' · '+fmt(p,1)+'%')
    if(b.hidden&&card().matches(':popover-open'))card().hidePopover()
    const ledger=stats?.rows?.length&&stats.rows.filter(r=>r.kind==='assistant').length>=(stats.assistantMessages??0)?stats.rows:null
    const breakdown=el('div','meter-grid')
    breakdown.append(...keys.map((k,i)=>line(labels[i],fmt(ledger?aggregate(ledger,k).value:stats?.tokens?.[k]))))
    const cumulative=ledger?lowerBound(tokenCount(ledger),fmt):fmt(stats?.tokens?.total)
    const {percent,partial}=usageTotals.cacheHitRate(ledger||(stats?.tokens?[stats.tokens]:[]))
    const summary=el('div','meter-grid meter-summary')
    summary.append(line('缓存命中率',percent===null?'—':(partial?'≈ ':'')+fmt(percent,1)+'%'),
      line('预估费用',stats?.costSummary?lowerBound(stats.costSummary,money):money(stats?.cost)))
    const rows=[line('上下文估计',p===null?waiting:fmt(p,1)+'%'),line('已用',fmt(n)),
      line('剩余',p==null?waiting:fmt(Math.max(0,max-n))),line('可用窗口',fmt(max)),
      line('模型上限',fmt(u?.modelLimit??model?.contextWindow)),el('hr',''),
      line('会话累计',cumulative+' Token'),breakdown,summary]
    // When SDK totals are used, only the cost comes from the local ledger.
    const note=usageTotals.meterNote(stats?.rows||[],!!ledger)
    if(note){
      const hint=el('small','meter-note',note)
      hint.prepend(icon('info'))
      rows.push(hint)
    }
    if(Number.isFinite(stats?.reserve))
      rows.splice(5,0,line('输出预留',fmt(stats.reserve)),line('预计还可输入',p==null?waiting:fmt(Math.max(0,max-n-stats.reserve))))
    attachmentUI.meter(rows,line,b,used,max-(stats?.reserve||0))
    const old=card().querySelector('.quick-window')
    const identity=model&&JSON.stringify([chat?.id,model.provider,model.id,model.contextWindow])
    const previous=card().querySelector('details.meter-note')
    const detailFocused=previous?.contains(document.activeElement)
    const detail=stats?.breakdown?el('details','meter-note'):null
    if(detail){
      if(previous?.open&&old?.dataset.identity===identity)detail.open=true
      detail.append(el('summary','','当前上下文构成（估算）'))
      for(const [key,title] of Object.entries({system:'系统提示',schemas:'工具和技能说明',history:'历史消息',tools:'工具结果',summary:'历史摘要'}))
        detail.append(line(title,fmt(stats.breakdown[key])))
      rows.push(detail)
    }
    const compress=button('minimize-2','立即压缩',()=>runCompact())
    const more=button('chevron-down','',()=>confirmCompact())
    more.ariaLabel=more.dataset.tip='指定本次压缩保留重点'
    compress.disabled=!!(busy||working||!ready||!chat?.title||!model||chat.unlinked)
    const focusIndex=[...card().querySelectorAll('.meter-actions button')].indexOf(document.activeElement)
    let quick=old
    if(!quick||quick.dataset.identity!==identity){
      old?.stopFollowing()
      quick=settingsDetails('调整此模型的窗口')
      quick.classList.add('quick-window')
      quick.dataset.identity=identity
      if(model)windowControls.editor(quick.lastChild,'quick',{used:()=>stats?.contextUsage?.tokens})
      followQuick(quick)
    }
    quick.hidden=!model
    quick.querySelector('.window-editor')?.updateUsage()
    const view=button('chart-column','查看使用统计',()=>{card().hidePopover();dashboard()})
    const actions=el('div','meter-actions')
    more.disabled=compress.disabled
    const split=el('div','compact-actions-local')
    split.append(compress,more)
    actions.append(split,view)
    // Keep the quick editor mounted across async refreshes, including its pointer capture.
    if(quick===old){
      while(quick.previousSibling)quick.previousSibling.remove()
      quick.before(...rows,el('hr',''),actions)
    }else card().replaceChildren(...rows,el('hr',''),actions,quick)
    const focused=detailFocused?(detail?.firstElementChild||view):actions.querySelectorAll('button')[focusIndex]
    if(focused)(focused.disabled?view:focused).focus({preventScroll:true})
  }
  async function refresh(threshold=false){
    const id=chat?.id,seq=++epoch
    if(!threshold||lastChat!==id){stats=null;lastChat=id;draw()}
    if(!id||(!model&&!chat?.title))return
    try{
      const next=await call('contextStats',id)
      if(seq!==epoch||chat?.id!==id)return
      stats=next
      draw();metrics()
      const u=next?.contextUsage,p={...info.insights}
      const prefs=preferencesUI.active()
      if(prefs.compression==='remind'||prefs.compression==='needed')return
      if(prefs.compression==='smart'){
        const available=u?.contextWindow-(next.reserve||0)
        const lastTools=history.filter(m=>m.role==='toolResult').slice(-3)
        const estimate=lastTools.reduce((n,m)=>n+Math.ceil(JSON.stringify(m.tool||{}).length*.4),0)
        const target=Math.min(.8*u?.contextWindow,available-Math.min(available*.25,estimate))
        Object.assign(p,{enabled:true,policy:'custom',threshold:Math.max(30,Math.floor(100*target/u?.contextWindow))})
      }
      if(prefs.compression==='threshold')Object.assign(p,{enabled:true,policy:'custom',threshold:prefs.threshold})
      if(!threshold||busy||working||!contextWindows.due(u,p))return
      const key=[id,next.assistantMessages,u.tokens,u.contextWindow,model?.provider,model?.id,p.policy,p.threshold].join(':')
      if(prompted===key)return
      prompted=key
      if(p.policy==='ask')return confirmCompact(true)
      await compact(id,'')
    }catch(e){if(seq===epoch){stats=null;draw()}}
  }
  function dialog(title,cls,back){
    const d=el('dialog','insight-dialog '+cls),h=el('header','')
    d.setAttribute('closedby','any');d.ariaLabel=title
    h.append(el('strong','',title),button('x','',()=>d.close()))
    h.lastChild.ariaLabel='关闭'
    if(typeof back==='function'){
      const go=button('arrow-left','',()=>d.requestClose('settings'))
      go.className='settings-back'
      go.ariaLabel='返回设置'
      h.prepend(go)
      d.addEventListener('close',()=>{if(d.returnValue==='settings')back()},{once:true})
    }
    d.append(h);document.body.append(d)
    motion.disposeDialog(d)
    return d
  }
  function confirmRunning(e){
    const d=dialog('整理当前上下文','compact-dialog context-confirm')
    d.dataset.operation=e.operationId
    const footer=el('footer','')
    let accepted=false
    const yes=button('minimize-2',e.summary?'开始压缩':'整理工具结果',()=>{accepted=true;d.close()})
    yes.className='primary'
    footer.append(button(null,'暂不处理',()=>d.close()),yes)
    const cost=e.summary?'最多增加一次摘要请求，可能产生费用。':'只整理可回读的工具结果，不额外调用模型。'
    const consequence=e.hard?'拒绝后可能因空间不足停止。':'拒绝后将继续，空间不足时停止。'
    d.append(el('p','','预计释放约 '+e.release+' Token。'+cost+consequence+'原始消息仍可查阅。'),footer)
    // The close event can wait on a background renderer's next frame.
    d.addEventListener('beforetoggle',event=>{
      if(event.newState==='closed'&&!d.dataset.settled)
        void call('contextDecision',{operationId:e.operationId,accepted})
    })
    d.showModal()
  }
  async function runCompact(focus=''){
    if(!ready||busy||working||!chat?.title||!model||chat.unlinked){
      note('请在已有消息且空闲的会话中压缩上下文')
      return false
    }
    if(focus.length>3000){note('压缩保留重点最多 3000 个字符');return false}
    if(card().matches(':popover-open'))card().hidePopover()
    return compact(chat.id,focus)
  }
  function confirmCompact(threshold=false){
    if(busy||working||!chat?.title)return
    if(card().matches(':popover-open'))card().hidePopover()
    const owner=chat.id
    const d=dialog(threshold?'上下文达到 '+info.insights.threshold+'%':'压缩上下文','compact-dialog')
    const focus=el('textarea','')
    focus.placeholder='重点保留哪些内容？（可选）';focus.maxLength=3000;focus.rows=3
    const footer=el('footer','')
    const yes=button('minimize-2','开始压缩',()=>{d.close();compact(owner,focus.value)})
    yes.className='primary'
    footer.append(button(null,'取消',()=>d.close()),yes)
    d.append(el('p','','模型会生成摘要供后续对话使用，原始消息仍可查阅。此次请求可能产生费用。'),focus,footer)
    d.showModal()
  }
  function compactFailure(message){
    note(errorDisclosure(chatError(message,{local:'PI_COMPACTION_FAILED'}),'压缩失败 · '))
    by('notice').append(button(null,'重试',()=>confirmCompact()))
  }
  async function compact(id,focus){
    if(working||busy||id!==chat.id)return
    working=true;ready=false;update();draw()
    note('正在压缩上下文…')
    try{
      const result=await call('compress',{id,focus})
      if(chat.id!==id)return
      note();render(result.messages,following());return true
    }catch(e){
      if(chat.id===id)compactFailure(e)
    }finally{
      working=false;ready=true;update();refresh()
    }
  }
  function detail(title,cls,open=false){
    const d=el('details','run-detail '+cls)
    d.open=cls==='public-summary'?preferencesUI.active().reasoning==='open'||open&&preferencesUI.active().reasoning==='auto':open;d.append(el('summary','',title))
    return d
  }
  const historyActivity=()=>toolActivity.create(detail,on)
  const activity=historyActivity()
  let retries,retryTimer
  function resetRetry(){
    clearTimeout(retryTimer)
    retries=null
  }
  function countdown(e){
    clearTimeout(retryTimer)
    if(!on('runStatus')||stream)return
    const deadline=Number.isFinite(e.deadline)?e.deadline:Date.now()+e.delay
    const label='第 '+e.attempt+' / '+e.max+' 次重试 · '
    const timer=el('span','retry-countdown')
    status.classList.remove('thinking')
    status.replaceChildren(timer)
    function tick(){
      if(!busy||!timer.isConnected)return
      if(!on('runStatus'))return timer.remove()
      const left=deadline-Date.now()
      timer.textContent=label+(left>0?'等待 '+(Math.ceil(left/100)/10).toFixed(1)+' 秒':'等待响应…')
      if(left>0)retryTimer=setTimeout(tick,Math.min(100,left))
    }
    tick()
  }
  function resumeRetry(e){
    if(live.previousElementSibling?.matches('.retry-log'))retries=live.previousElementSibling
    countdown(e)
  }
  function beginRetry(e){
    const follow=following()
    retries=retryDetails(e.attempt===1?null:retries,e.attempt)
    if(!retries.isConnected)status.before(retries)
    if(runSummary&&runSummary.dataset.liveId===live.dataset.liveId)retries.append(runSummary)
    if(stream){
      retries.append(live)
      stream=''
    }
    const error=errorDisclosure(chatError(e.error),failurePrefix(e.attempt))
    error.classList.add('status')
    if(live.dataset.liveId){
      retries.dataset.firstError??=live.dataset.liveId
      error.dataset.errorKey=live.dataset.liveId
    }
    retries.append(error)
    countdown(e)
    if(follow)bottom()
  }
  function resetHistory(messages){
    resetRetry()
    activity.reset();runSummary=null;history=messages;metricIndex=null
  }
  function beforeMessage(m,parent){
    if(m.role==='compaction'){
      const d=detail('上下文已压缩'+(m.tokensBefore?' · 压缩前 '+fmt(m.tokensBefore)+' Token':''),'compact-result')
      d.firstChild.prepend(icon('minimize-2'))
      const copy=button('copy','复制摘要',async()=>{
        try{await call('copy',m.content);note('已复制摘要')}catch(e){fail(e)}
      })
      copy.className='context-restore'
      const meta=[m.summaryModel,m.trigger,m.routeReason,m.timestamp&&new Date(m.timestamp).toLocaleString(),m.after&&'压缩后 '+fmt(m.after)+' Token'].filter(Boolean)
      if(meta.length)d.append(el('small','',meta.join(' · ')))
      const manage=button('chart-pie','管理上下文',()=>window.piWorkspace.context())
      manage.className='context-restore'
      d.append(el('p','',m.content),copy,manage)
      if(m.restorable&&m.entryId){
        const owner=chat.id
        const restore=button('git-branch','从压缩前恢复到新分支',()=>{
          if(owner===chat.id&&ready&&!busy&&!opening&&!working)void branchMessage(m,'restore-context')
        })
        restore.className='context-restore'
        d.append(restore,el('small','','保留原会话。恢复至此处的原始消息，不发送请求，不回滚文件。'))
      }
      parent.append(d)
    }
    if(m.role!=='assistant')return
    const summary=Array.isArray(m.content)&&m.content.filter(p=>p.type==='summary_text').map(p=>p.text).join('\n')
    if(summary){
      const ms=m.summaryDurationMs
      const d=detail('推理摘要'+(ms!=null?' · '+elapsedLabel(ms):''),'public-summary')
      d.dataset.summaryKey=messageIdentity.key(m)
      d.append(el('p','',summary));parent.append(d)
    }
  }
  const appliedMetrics=new WeakMap()
  let metricIndex
  function metrics(root=article){
    if(!info||!history.length)return
    if(!metricIndex||metricIndex.rows!==stats?.rows){
      metricIndex={rows:stats?.rows,indexed:messageIdentity.index(history,stats?.rows),
        messages:new Map(history.map(m=>[messageIdentity.key(m),m]))}
    }
    const {indexed,messages}=metricIndex
    const p=preferencesUI.active(),mode=p.statsView
    const preferences=JSON.stringify([info.insights?.currency,mode,p.statsWhen,p.statTime,p.statDuration,
      p.statModel,p.statProvider,p.statEffort,p.statFirst,p.tokens,p.speed,p.statIO,p.statCache,p.cost,p.statRetries,
      on('tokens'),on('speed'),on('cost')])
    for(const d of root.querySelectorAll('.public-summary[data-summary-key]')){
      const ms=indexed.get(d.dataset.summaryKey)?.summaryMs
      const label=ms!=null?'推理摘要 · '+elapsedLabel(ms):null
      if(label&&d.firstChild.textContent!==label)d.firstChild.textContent=label
    }
    for(const answer of root.querySelectorAll('.final-answer[data-message-key]')){
      const id=answer.dataset.messageKey
      const r=indexed.get(id)
      const message=messages.get(id),u=r||usageTotals.counts(message)
      const bar=answer.querySelector('.message-actions')
      if(!bar)continue
      const snapshot=preferences+JSON.stringify([u,message?.model,message?.provider,message?.timestamp])
      if(appliedMetrics.get(bar)===snapshot)continue
      appliedMetrics.set(bar,snapshot)
      bar.querySelector('.answer-metrics')?.remove()
      const version=answer.querySelector('.version-count')
      if(version){
        const m=messages.get(id)
        version.dataset.tip=['回答版本',m?.model,m?.timestamp&&new Date(m.timestamp).toLocaleString(),
          showTotal(tokenCount([u]),fmt)+' Token',r?.cost!=null&&money(r.cost)].filter(Boolean).join(' · ')
      }
      const duration=bar.querySelector('.turn-duration'),time=bar.querySelector('.finished-time')
      const custom=mode==='custom'
      const always=mode==='brief'||mode==='detail'||custom&&p.statsWhen==='always'
      bar.classList.toggle('persistent-stats',always)
      if(duration)duration.hidden=mode==='minimal'||custom&&!p.statDuration
      if(time)time.hidden=['minimal','brief'].includes(mode)||custom&&!p.statTime
      const details={
        statModel:['模型',r?.model||message?.model||'未知'],
        statProvider:['提供商',r?.provider||message?.provider||'未知'],
        statEffort:['思考强度',r?.effort||'未知'],
        statFirst:['首字响应',r?.first!=null?fmt(r.first)+' ms':'未知'],
        tokens:['总量',showTotal(tokenCount([u]),fmt)+' Token'],
        speed:['生成速度',r?.speed==null?'速度未知':fmt(r.speed,1)+' Token/s'],
        statIO:['输入 / 输出',fmt(u.input)+' / '+fmt(u.output)],
        statCache:['缓存读取 / 写入',fmt(u.cacheRead)+' / '+fmt(u.cacheWrite)],
        cost:['预估费用',r?.costReason==='monthly'?'包月订阅':r?.costReason==='usage'?'仅统计用量':r?.cost==null?'费用未知':'约 '+money(r.cost)],
        statRetries:['重试',fmt(r?.retries)]
      }
      const chosen=Object.keys(details).filter(k=>mode==='detail'||(custom&&p[k])||
        (mode==='brief'&&['tokens','speed'].includes(k))||(mode==='hover'&&['tokens','speed','cost'].includes(k)&&on(k)))
      const labels=chosen.map(k=>['speed','tokens','cost','statModel'].includes(k)?details[k][1]:details[k].join(' '))
      const show=()=>{
        const d=dialog('回答统计','usage-dialog')
        for(const [name,value] of Object.values(details))d.append(line(name,value))
        if(duration)d.append(line('用时',duration.textContent.replace(/^用时\s*/,'')))
        if(time)d.append(line('完成时间',time.textContent.replace(/^完成于\s*/,'')))
        d.showModal()
      }
      function trigger(n){
        n.tabIndex=0;n.setAttribute('role','button');n.dataset.tip='查看回答统计'
        n.onclick=show
        n.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();show()}}
      }
      bar.showResponseStats=show
      if(duration)trigger(duration)
      if(time)trigger(time)
      if(labels.length){
        const metrics=el('span','answer-metrics')
        for(const text of labels){
          const label=el('span','',text)
          if(text.endsWith('Token/s'))label.prepend(icon('gauge'))
          metrics.append(label)
        }
        trigger(metrics)
        bar.insertBefore(metrics,duration)
      }
    }
  }
  function sync(){
    document.body.classList.toggle('hide-tool-log',!on('toolLog'))
    document.body.classList.toggle('hide-summary',!on('publicSummary'))
    draw();metrics()
  }
  function start(resume=false){
    resetRetry()
    if(!resume)activity.reset()
    runSummary=null
    if(!on('runStatus'))status.textContent=''
    draw()
  }
  function event(e){
    if(e.type==='insights'&&info){
      info.insights=e.prefs
      if(e.owner&&e.owner===chat?.id)chat.quickWindows=e.quickWindows
      for(const editor of document.querySelectorAll('.window-editor'))editor.resync(e.windowRequest)
      if(stats?.contextUsage)stats.contextUsage=contextWindows.usage(stats.contextUsage,currentWindow())
      draw();metrics();return
    }
    if(e.type==='context-confirm')return confirmRunning(e)
    if(e.type==='context-closed'){
      for(const d of document.querySelectorAll('dialog.context-confirm[open]'))
        if(d.dataset.operation===e.operationId){d.dataset.settled='1';d.close()}
      return
    }
    if(e.type==='budget-error'){note(e.error);return}
    if(e.type==='usage-reset')return refresh()
    if(e.type==='meter-error')note('本次用量未能写入，稍后将从历史恢复')
    if(!busy)return
    if(e.type==='summary-end'&&runSummary&&(!e.liveId||runSummary.dataset.liveId===e.liveId)){
      if(preferencesUI.active().reasoning==='auto')runSummary.open=false
      runSummary.firstChild.textContent='推理摘要 · '+elapsedLabel(e.ms)
      return
    }
    if(e.type==='summary'&&e.text){
      if(!runSummary||e.liveId&&runSummary.dataset.liveId!==e.liveId){
        runSummary=detail('推理摘要','public-summary',true)
        if(e.liveId)runSummary.dataset.liveId=e.liveId
        runSummary.append(el('p',''));live.before(runSummary)
      }
      runSummary.lastChild.textContent=e.text
    }
    activity.event(e)
    if(e.type==='done'||e.type==='failure'||e.type==='fallback'||e.type==='run-phase'&&e.phase==='auto_retry_end')resetRetry()
    if(e.type==='run-phase'&&e.phase==='auto_retry_start'&&status)return beginRetry(e)
    if(e.type==='run-phase'&&on('runStatus')&&status){
      clearTimeout(retryTimer)
      status.classList.remove('thinking')
      if(e.error&&['compaction_end','auto_retry_end'].includes(e.phase)){
        const local=e.phase==='compaction_end'?'PI_COMPACTION_FAILED':'PI_REQUEST_FAILED'
        status.replaceChildren(errorDisclosure(chatError(e.error,{local})))
        return
      }
      status.textContent=({context_clean:'正在整理工具结果…',context_wait:'等待压缩确认…',
        compaction_start:'正在压缩上下文…',compaction_end:(e.before?'正在继续任务 · 估算 '+fmt(e.before)+' → '+fmt(e.after)+' Token':'等待响应…'),
        auto_retry_end:'等待响应…',summarization_retry_attempt_start:'正在重试摘要…'})[e.phase]||''
    }
  }
  async function savePrefs(values){
    await call('setInsights',{...info.insights,...values})
  }
  function policyDrawer(list,initialMode){
    const p=info.insights
    if(!p)return
    windowControls.drawer(list,initialMode)
    const drawer=settingsDrawer(list,'compact','minimize-2','共用压缩设置','仅用于选择「沿用原设置」的模式')
    const {panel,row}=drawer
    const control=providerSwitch('',p.enabled,async enabled=>{
      await savePrefs({enabled});control.ariaChecked=String(enabled);syncPolicy()
    })
    control.ariaLabel='自动压缩上下文'
    row.append(control)
    const choice=segments({native:'Pi 默认',custom:'达到时压缩',ask:'达到时询问'},p.policy,async policy=>{
      await savePrefs({policy});syncPolicy()
    })
    const field=el('input','')
    field.type='number';field.min=10;field.max=99;field.value=p.threshold
    field.onchange=async()=>{
      if(field.validity.valid&&field.value)await savePrefs({threshold:field.valueAsNumber})
      field.value=info.insights.threshold
    }
    const label=el('label','meter-line','触发阈值（10–99%）')
    label.append(field)
    const continuity=el('input','')
    continuity.type='checkbox'
    continuity.checked=!!p.continuity
    continuity.onchange=async()=>{
      continuity.disabled=true
      try{
        if(info.sourceTrial)info.insights=await call('setSourceTrial',continuity.checked)
        else await savePrefs({continuity:continuity.checked})
        syncPolicy()
        void showHealth()
      }
      finally{continuity.checked=!!info.insights.continuity;continuity.disabled=false}
    }
    const option=el('label','meter-line')
    option.append(el('span','',info.sourceTrial?'任务中自动续接（仅当前源码版）':'任务中自动续接（试用）'),continuity)
    const hint=el('small','')
    function syncPolicy(){
      const {policy,enabled}=info.insights
      label.hidden=policy==='native'
      hint.textContent=!enabled?'已关闭自动压缩，仍可手动压缩。':info.continuity||info.insights.continuity?'任务中按可用窗口检查，优先整理可回读的工具结果。生成摘要可能产生费用。':policy==='native'?'完整窗口沿用 Pi 默认策略。缩小窗口后，每轮结束按可用窗口预留最多 16K（不超过 25%），压缩可能产生费用。':'每轮结束后检查当前上下文占用，压缩可能产生费用。'
    }
    const health=el('small','context-health')
    const reset=button('rotate-ccw','解除当前配置的暂停，保留统计',async()=>{
      reset.disabled=true
      try{await showHealth(true)}finally{reset.disabled=false}
    })
    reset.hidden=true
    async function showHealth(clear=false){
      try{
        const r=await call('contextHealth',clear)
        if(!r||!panel.isConnected)return
        if(r.eligible&&info.insights.continuity==null)continuity.checked=true
        const message=!info.insights.enabled?'自动压缩已关闭。':r.paused?'该配置已暂停自动压缩，请核对原始会话后再解除暂停。':
          r.eligible?'该配置已通过默认启用验证。':r.enabled?'本机试用中。':'当前配置未默认启用。'
        health.textContent=r.unavailable||!r.tracked?'暂时无法记录本机压缩统计。'+(r.paused?'已暂停自动压缩，可关闭试用或手动压缩。':''):
          message+' 已确认写入 '+r.commits+' / '+r.attempts+' 次，失败 '+r.failed+' 次，停止 '+r.stopped+
          ' 次，未确认 '+r.uncertain+' 次，活跃 '+r.activeDays+' 天。'+
          (r.failed?'其中超时 '+r.timeouts+' 次，空间不足 '+r.unfit+' 次。':'')+
          (r.meanMs!=null?'摘要平均用时 '+(r.meanMs/1000).toFixed(1)+' 秒。':'')+
          (r.known?'有用量的 '+r.known+' 次请求共 '+fmt(r.tokens)+' Token。':'')+
          '仅在本机统计，不记录对话内容。'
        reset.hidden=!r.paused||r.unavailable
      }catch{health.textContent='暂时无法读取本地状态，请稍后再试。'}
    }
    panel.append(choice,label,option,hint,health,reset);syncPolicy()
    void showHealth()
  }
  function priceEditor(parent,id,m,billing){
    tokenPricing.set(info.prices||{})
    const fields=el('div','price-grid'),label=el('small','')
    let manual=!!m.price,currency=m.price?.currency||'USD'
    const units=segments({USD:'美元',CNY:'人民币',INR:'印度卢比'},currency,v=>{manual=true;currency=v;label.textContent='手动价格'})
    const inputs=keys.map((k,i)=>{
      const wrap=el('label','',labels[i]),n=el('input','')
      n.type='number';n.min=0;n.max=1e9;n.step='any';n.placeholder='未知'
      n.oninput=()=>{manual=true;label.textContent='手动价格'}
      wrap.append(n);fields.append(wrap);return n
    })
    function sync(){
      const key=id.value.trim(),rule=tokenPricing.lookup(key),gap=info.priceGaps?.[key.toLowerCase()]
      const price=manual?m.price:tokenPricing.quote(key,{},undefined,billing).price
      const period=price?.period?' · 当前为'+price.period+'价，按请求时间自动切换峰谷价':''
      const thresholds=[price?.limit,price?.upperLimit].filter(Boolean).map(n=>fmt(n)).join('、')
      const tiers=thresholds?' · 超过 '+thresholds+' 输入 Token '+(price.high?'自动切换单价':'单价未知'):''
      const channel=/(?:-|:)(?:fast|free)$/i.test(key)?'渠道费率未核实，请按服务商报价填写单价':undefined
      const reason=rule?.startsAt?'固定单价从 '+rule.startsAt+' 起生效':gap?.note||rule?.note||channel
      label.textContent=manual?'手动价格':price?[price.maker+' 文本参考单价'+period+tiers,tokenPricing.sourceLabel(price.source),
        price.referenceId?'按 '+price.referenceId+' 估算':'',price.maker==='Anthropic'?'5 分钟缓存写入':'',price.note,price.source].filter(Boolean).join(' · '):
        ['当前费用未知',reason,rule?.source||gap?.source,gap?.reference?'已对照 models.dev':''].filter(Boolean).join(' · ')
      if(!manual&&billing){
        const desc={free:'免费或本地',monthly:'包月订阅',usage:'仅统计用量',custom:'提供商自定义单价',multiply:'官方价格 × '+billing.multiplier}
        label.textContent='沿用提供商 · '+desc[billing.mode]+(!price&&billing.mode==='multiply'?' · 当前费用未知':'')
      }
      inputs.forEach((n,i)=>n.value=price?.[keys[i]]??'')
      units.setValue(currency=price?.currency||'USD')
    }
    id.addEventListener('input',()=>{if(!manual)sync()})
    const details=settingsDetails('模型价格 · 每百万 Token',units,fields,label,button('rotate-ccw','恢复自动匹配',()=>{manual=false;sync()}))
    details.classList.add('price-box')
    parent.append(details);sync()
    return {refresh:()=>{if(!manual){tokenPricing.set(info.prices||{});sync()}},
      valid:()=>inputs.every(n=>n.validity.valid),value:()=>manual?{currency,...Object.fromEntries(keys.map((k,i)=>[k,inputs[i].value===''?null:inputs[i].valueAsNumber]))}:undefined}
  }
  async function dashboard(back){
    const d=dialog('使用统计','usage-dialog',back)
    const scope=el('div','usage-scope'),report=el('div','usage-report'),notice=el('small','')
    let days=7,key='model',selection='',records=[]
    const groups={model:'模型',provider:'提供商',assistant:'助手',project:'项目',mode:'模式',chat:'会话'}
    const group=formSelect('分组',Object.entries(groups),key),select=formSelect('筛选')
    group.onchange=()=>{key=group.value;selection='';paint()}
    select.onchange=()=>{selection=select.value;paint()}
    const tabs=segments({today:'今日',week:'近 7 天',month:'近 30 天',all:'全部'},'week',v=>{
      days={today:1,week:7,month:30,all:0}[v];selection='';paint()
    })
    const units=segments({USD:'美元',CNY:'人民币'},info.insights.currency,async currency=>{
      await savePrefs({currency});await reload()
    })
    const rate=el('input','')
    rate.type='number';rate.min='0.0001';rate.max=10000;rate.step='any';rate.placeholder='自定义汇率';rate.value=info.insights.rate??''
    rate.ariaLabel='每美元折合人民币'
    rate.onchange=async()=>{
      if(rate.validity.valid){await savePrefs({rate:rate.valueAsNumber||null});await reload()}
      rate.value=info.insights.rate??''
    }
    const currencies=el('div','currency-line')
    currencies.append(units,el('span','','1 USD ='),rate,el('span','','CNY'))
    const rupees=el('div','currency-line')
    const inr=rate.cloneNode()
    inr.value=info.insights.inrRate??''
    inr.ariaLabel='每美元折合印度卢比'
    inr.onchange=async()=>{
      if(inr.validity.valid){await savePrefs({inrRate:inr.valueAsNumber||null});await reload()}
      inr.value=info.insights.inrRate??''
    }
    rupees.append(el('span','','1 USD ='),inr,el('span','','INR'))
    const footer=el('footer','')
    const clear=button('trash-2','清空',async()=>{
      if(await ask('clearUsage','全部本地用量记录')){
        try{await call('clearUsage');selection='';await reload()}catch(e){notice.textContent=providerError(e)}
      }
    })
    const download=button('download','导出时段 CSV',async()=>{
      try{
        const file=await call('exportUsage',days)
        if(file)notice.textContent='已导出到 '+file
      }catch(e){notice.textContent=providerError(e)}
    })
    clear.className='danger'
    footer.append(clear,download)
    scope.append(group,select)
    d.append(tabs,scope,report,currencies,rupees,notice,footer)
    d.showModal()
    async function reload(){
      notice.textContent='正在核对历史用量…'
      try{
        const {rows,skipped}=await call('statistics')
        records=rows
        rupees.hidden=!info.insights.inrRate&&!rows.some(r=>r.sourceCurrency==='INR')
        notice.textContent=(skipped?'未能读取 '+skipped+' 个会话。':'')+'缺少计量、单价或换算汇率时显示未知。费用仅供参考。'
        paint()
      }catch(e){notice.textContent=providerError(e)}
    }
    function paint(){
      const start=new Date();start.setHours(0,0,0,0);start.setDate(start.getDate()-days+1)
      const all=records.filter(r=>!days||r.stamp>=start)
      const grouped=Map.groupBy(all,r=>r[key+'Id']??r[key])
      const entries=[...grouped]
      const labelsByName=Map.groupBy(entries,([,l])=>l[0][key])
      const names=new Map()
      for(const [id,list] of entries){
        const label=list[0][key]
        const same=labelsByName.get(label)
        const suffix=key==='model'?list[0].provider:''
        names.set(id,label+(same.length>1?' · '+(suffix?suffix+' · ':'')+String(same.findIndex(([i])=>i===id)+1):''))
      }
      if(!grouped.has(selection))selection=''
      select.setItems([['','全部'+groups[key]],...names],selection)
      select.disabled=!names.size
      const rows=selection?grouped.get(selection)||[]:all
      clear.disabled=!records.length;download.disabled=!all.length
      report.replaceChildren()
      if(!rows.length){report.append(el('p','usage-empty','这段时间内还没有请求记录'));return}
      const requests=usageTotals.modelRequests(rows)
      const mean=k=>{
        const values=requests.filter(r=>r[k]!=null)
        return values.length?aggregate(values,k).value/values.length:null
      }
      const count=list=>showTotal(tokenCount(list),fmt)
      const headline=el('div','usage-cards')
      const results=['成功','失败','中止','未提交'].map(s=>requests.filter(r=>r.outcome===s).length)
      const metric=(title,summary,format)=>{
        const {missing}=summary
        const card=line(title,lowerBound(summary,format))
        if(missing)card.append(el('small','','缺 '+fmt(missing)+' 条'))
        return card
      }
      const metered=list=>list.filter(r=>!['monthly','usage'].includes(r.costReason))
      const skipped=list=>list.every(r=>r.costReason==='monthly')?'包月订阅':list.every(r=>r.costReason==='usage')?'仅统计用量':'不按量计费'
      const billable=metered(rows)
      headline.append(metric('总 Token',tokenCount(rows),fmt),line('成功 / 失败 / 中止 / 未提交',results.join(' / ')),
        billable.length?metric(billable.length===rows.length?'预估费用':'预估按量费用',aggregate(billable,'cost'),money):line('计费方式',skipped(rows)))
      const bars=el('div','usage-bars')
      const dayKey=t=>new Date(t).toLocaleDateString('sv-SE')
      const series=Map.groupBy(rows,r=>dayKey(r.stamp))
      if(days)for(let i=0;i<days;i++){
        const k=dayKey(start)
        if(!series.has(k))series.set(k,[])
        start.setDate(start.getDate()+1)
      }
      const dots=[...series].sort(([a],[b])=>a.localeCompare(b)).map(([date,list])=>[date,tokenCount(list)])
      const max=Math.max(1,...dots.map(d=>d[1].value??0))
      if(dots.length>12)bars.classList.add('dense')
      for(const [date,n] of dots){
        const col=el('div','usage-col')
        const state=n.value===null?(n.missing?'unknown':'empty'):n.missing?'partial':n.value===0?'zero':'known'
        const symbol={empty:'–',unknown:'?',zero:'0'}[state]
        const bar=el('i','',symbol)
        if(!symbol)bar.style.height=Math.max(state==='partial'?8:2,68*n.value/max)+'px'
        col.dataset.state=state
        col.dataset.tip=date+' · '+(state==='empty'?'无请求':state==='unknown'?'用量未知（缺 '+n.missing+' 条）':showTotal(n,fmt)+' Token')
        col.setAttribute('role','img')
        col.ariaLabel=col.dataset.tip
        col.append(bar,el('small','',date.slice(5)))
        bars.append(col)
      }
      const grid=el('div','usage-grid')
      keys.forEach((k,i)=>grid.append(line(labels[i],total(rows,k))))
      grid.append(line('平均首字',fmt(mean('first'))+' ms'),line('平均生成速度',fmt(mean('speed'),1)+' T/s'),
        line('请求总时长',total(requests,'duration',n=>elapsedLabel(n).replace(/^用时 /,''))),line('模型请求次数',fmt(requests.length)))
      report.append(headline,bars)
      const subscriptions=new Set()
      for(const r of rows)if(r.subscription)subscriptions.add(r.provider+' · '+r.subscription.amount+' '+r.subscription.currency+' / 月')
      if(subscriptions.size)report.append(el('small','usage-legend','包月订阅不计入按量费用。'+[...subscriptions].join('，')))
      if(rows.some(r=>r.costReason==='usage'))report.append(el('small','usage-legend','仅统计用量的请求不计入费用。'))
      if(dots.some(([,n])=>n.value===0||n.value==null||n.missing))report.append(el('small','usage-legend','– 无请求　 0 零用量　 ? 未知　 斜纹为已知小计'))
      report.append(grid)
      bars.scrollLeft=bars.scrollWidth
      const table=el('div','usage-table')
      for(const [id,list] of grouped){
        if(selection&&selection!==id)continue
        const b=button(null,names.get(id),()=>{selection=selection?'':id;paint()})
        b.firstChild.dataset.tip=names.get(id)+' · '+id
        b.append(el('span','',count(list)+' Token'),el('span','',metered(list).length?total(metered(list),'cost',money):skipped(list)))
        table.append(b)
      }
      report.append(table)
    }
    await reload()
  }
  return {get working(){return working},get used(){return stats?.contextUsage?.tokens},runCompact,confirmCompact,compactFailure,dialog,draw,sync,refresh,start,resumeRetry,event,render:resetHistory,beforeMessage,activity,historyActivity,metrics,dashboard,policyDrawer,priceEditor}
})()
