const insights=(()=>{
  let stats,epoch=0,lastChat,working=false,runTools,runSummary,turn=[],prompted,history=[]
  const fmt=(n,d=0)=>Number.isFinite(n)?n.toLocaleString('zh-CN',{maximumFractionDigits:d}):'未知'
  const money=n=>n==null?'未知':(info.insights.currency==='CNY'?'¥':'$')+fmt(n,n<0.001?9:6)
  const {aggregate,tokens:tokenCount,format:showTotal}=usageTotals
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
  function draw(){
    const b=by('context-ring'),u=stats?.contextUsage,n=u?.tokens,max=u?.contextWindow??contextWindows.resolve(info?.insights?.windows,chat?.mode,model).limit
    const p=Number.isFinite(n)&&max>0?n/max*100:null
    b.hidden=!on('contextRing')
    b.classList.toggle('unknown',p===null)
    b.style.setProperty('--percent',Math.min(100,p??0))
    const tone=p>=95?'var(--danger)':p>=80?'light-dark(#a44b06,#ffab57)':p>=60?'light-dark(#b65030,#de805e)':'var(--soft)'
    for(const node of [b,card()])node.style.setProperty('--tone',tone)
    const waiting=n===null?'等待更新':'未知'
    b.dataset.tip='上下文 · '+(p===null?waiting:fmt(n)+' / '+fmt(max)+' · '+fmt(p,1)+'%')
    b.ariaLabel=b.dataset.tip
    if(b.hidden&&card().matches(':popover-open'))card().hidePopover()
    const ledger=stats?.rows?.length&&stats.rows.filter(r=>r.kind==='assistant').length>=(stats.assistantMessages??0)?stats.rows:null
    const breakdown=el('div','meter-grid')
    breakdown.append(...keys.map((k,i)=>line(labels[i],ledger?total(ledger,k):fmt(stats?.tokens?.[k]))))
    const rows=[line('上下文估计',p===null?waiting:fmt(p,1)+'%'),line('已用',fmt(n)),
      line('剩余',p==null?waiting:fmt(Math.max(0,max-n))),line('可用窗口',fmt(max)),
      line('模型上限',fmt(u?.modelLimit??model?.contextWindow)),el('hr',''),
      line('会话累计',(ledger?showTotal(tokenCount(ledger),fmt):fmt(stats?.tokens?.total))+' Token'),
      breakdown,line('预估费用',stats?.costSummary?showTotal(stats.costSummary,money):money(stats?.cost))]
    attachmentUI.meter(rows,line,b,n,max)
    const compress=button('minimize-2','压缩上下文',()=>confirmCompact())
    compress.disabled=!!(busy||working||!ready||!chat?.title||!model||chat.unlinked)
    const focusIndex=[...card().querySelectorAll('button')].indexOf(document.activeElement)
    const old=card().querySelector('.quick-window')
    const identity=model&&JSON.stringify([chat?.mode,model.provider,model.id,model.contextWindow])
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
    actions.append(compress,view)
    // Keep the quick editor mounted across async refreshes, including its pointer capture.
    if(quick===old){
      while(quick.previousSibling)quick.previousSibling.remove()
      quick.before(...rows,el('hr',''),actions)
    }else card().replaceChildren(...rows,el('hr',''),actions,quick)
    if(focusIndex===0||focusIndex===1)(focusIndex===0&&!compress.disabled?compress:view).focus({preventScroll:true})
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
      const u=next?.contextUsage,p=info.insights
      if(!threshold||busy||working||!contextWindows.due(u,p))return
      const key=[id,next.assistantMessages,u.tokens,u.contextWindow,model?.provider,model?.id,p.policy,p.threshold].join(':')
      if(prompted===key)return
      prompted=key
      if(p.policy==='ask')return confirmCompact(true)
      await compact(id,'')
    }catch(e){if(seq===epoch){stats=null;draw()}}
  }
  function dialog(title,cls){
    const d=el('dialog','insight-dialog '+cls),h=el('header','')
    d.setAttribute('closedby','any');d.ariaLabel=title
    h.append(el('strong','',title),button('x','',()=>d.close()))
    h.lastChild.ariaLabel='关闭'
    d.append(h);document.body.append(d)
    motion.disposeDialog(d)
    return d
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
    note('压缩失败 · '+(/Nothing to compact|Already compacted/.test(message)?'可压缩的历史不足，请调大窗口或新建会话。':message))
    by('notice').append(button(null,'重试',()=>confirmCompact()))
  }
  async function compact(id,focus){
    if(working||busy||id!==chat.id)return
    working=true;ready=false;update();draw()
    note('正在压缩上下文…')
    try{
      const result=await call('compress',{id,focus})
      if(chat.id!==id)return
      note();render(result.messages)
    }catch(e){
      if(chat.id===id)compactFailure(providerError(e))
    }finally{
      working=false;ready=true;update();refresh()
    }
  }
  function detail(title,cls,open=false){
    const d=el('details','run-detail '+cls)
    d.open=open;d.append(el('summary','',title))
    return d
  }
  function toolsBox(items,running){
    const denied=t=>t.denied||t.phase==='denied'||t.error&&/未授权执行|已拒绝或授权发生变化|已拒绝修改或命令/.test(t.output)
    const completed=items.filter(t=>t.phase==='end'&&!denied(t))
    const failed=completed.filter(t=>t.error).length,success=completed.length-failed
    const skipped=items.filter(denied).length,active=items.length-completed.length-skipped
    const mixed=failed>0&&success>0
    const waiting=items.some(t=>t.phase==='waiting'),checking=items.some(t=>t.phase==='checking')
    const phase=waiting?'等待授权':checking?'检查权限':running&&active?'执行中':''
    const box=detail('工具调用 · '+items.length,'tool-log',!!failed||running||!!skipped||!on('foldTools'))
    const summary=box.firstChild
    if(mixed){
      summary.append(' · ',el('span','tool-failures','失败 '+failed+' 次'),' · 成功 '+success+' 次')
      if(skipped)summary.append(' · 未执行 '+skipped+' 次')
      if(active&&!running)summary.append(' · 已中断 '+active+' 次')
    }
    const state=phase||(!mixed&&(failed?'执行失败':skipped?'未执行':''))
    if(state)summary.append(' · '+state)
    for(const t of items){
      const outcome=denied(t)?'未执行':t.phase==='waiting'?'等待授权':t.phase==='checking'?'检查权限':t.error?'失败':t.phase==='end'?'完成':running?'运行中':'已中断'
      const row=detail((t.name||'工具')+'　'+outcome+(t.ms!=null?' · '+elapsedLabel(t.ms):''),t.error?'tool-error':'',t.error)
      const raw=[t.path,t.command,t.output].filter(Boolean).join('\n')
      const text=el('pre','',raw||'暂无文本输出')
      const actions=el('div','tool-actions')
      actions.append(button('wrap-text','换行',()=>text.classList.toggle('wrap')),button('copy','复制',()=>call('copy',raw)))
      row.append(actions,text);box.append(row)
    }
    return box
  }
  function render(messages,running){
    runTools=runSummary=null;history=messages
    turn=[]
    let map
    for(const m of messages){
      if(m.role==='user'||!map){map=new Map();turn.push(map)}
      if(m.role==='assistant'&&Array.isArray(m.content))for(const a of m.content){
        if(a.type==='toolCall')map.set(a.id,{id:a.id,name:a.name,path:a.arguments?.path,command:a.arguments?.command})
      }
      if(m.tool)map.set(m.tool.id,{...map.get(m.tool.id),...m.tool,path:map.get(m.tool.id)?.path,command:map.get(m.tool.id)?.command})
    }
    // Resumed tools are restored by navigation.enter with live approval states.
    for(const tool of running?.tools||[])map?.delete(tool.id)
  }
  function beforeMessage(m){
    if(m.role==='user'&&turn[0]?.seen)turn.shift()
    if(turn[0])turn[0].seen=true
    if(m.role==='compaction'){
      const d=detail('上下文已压缩'+(m.tokensBefore?' · 压缩前 '+fmt(m.tokensBefore)+' Token':''),'compact-result')
      d.append(el('p','',m.content));article.append(d)
    }
    if(m.role!=='assistant')return
    const summary=Array.isArray(m.content)&&m.content.filter(p=>p.type==='summary_text').map(p=>p.text).join('\n')
    if(summary){
      const ms=m.summaryDurationMs
      const d=detail('推理摘要'+(ms!=null?' · '+elapsedLabel(ms):''),'public-summary')
      d.dataset.summaryKey=messageIdentity.key(m)
      d.append(el('p','',summary));article.append(d)
    }
    const map=turn[0]
    if(map?.size&&!map.added){article.append(toolsBox([...map.values()],false));map.added=true}
  }
  function metrics(){
    const indexed=messageIdentity.index(history,stats?.rows)
    const messages=new Map(history.map(m=>[messageIdentity.key(m),m]))
    for(const d of article.querySelectorAll('.public-summary[data-summary-key]')){
      const ms=indexed.get(d.dataset.summaryKey)?.summaryMs
      if(ms!=null)d.firstChild.textContent='推理摘要 · '+elapsedLabel(ms)
    }
    for(const answer of article.querySelectorAll('.answer[data-message-key]')){
      answer.querySelector('.answer-metrics')?.remove()
      const id=answer.dataset.messageKey
      const r=indexed.get(id)
      const u=r||usageTotals.counts(messages.get(id))
      const labels=[]
      if(on('tokens'))labels.push(showTotal(tokenCount([u]),fmt)+' Token')
      if(on('speed'))labels.push(fmt(r?.speed,1)+' Token/s')
      if(on('cost'))labels.push(r?.cost==null?'费用未知':'约 '+money(r.cost))
      if(labels.length)answer.append(el('div','answer-metrics',labels.join('　·　')))
    }
  }
  function sync(){
    document.body.classList.toggle('hide-tool-log',!on('toolLog'))
    document.body.classList.toggle('hide-summary',!on('publicSummary'))
    draw();metrics()
  }
  function start(){
    runTools=runSummary=null
    if(!on('runStatus'))status.textContent=''
    draw()
  }
  function event(e){
    if(e.type==='insights'&&info){
      info.insights=e.prefs
      for(const editor of document.querySelectorAll('.window-editor'))editor.resync(e.windowRequest)
      if(stats?.contextUsage)stats.contextUsage=contextWindows.usage(stats.contextUsage,contextWindows.resolve(e.prefs.windows,chat?.mode,model))
      draw();metrics();return
    }
    if(e.type==='budget-error'){note(e.error);return}
    if(e.type==='usage-reset')return refresh()
    if(e.type==='meter-error')note('本次用量未能写入，稍后将从历史恢复')
    if(!busy)return
    if(e.type==='summary-end'&&runSummary&&(!e.liveId||runSummary.dataset.liveId===e.liveId)){
      runSummary.open=false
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
    if(e.type==='tool-progress'){
      if(!runTools){runTools={items:new Map(),node:el('div','')};live.before(runTools.node)}
      const t=e.tool,old=runTools.items.get(t.id)
      runTools.items.set(t.id,{...t,command:t.command||old?.command,path:t.path||old?.path})
      const prev=runTools.node.firstChild
      const next=toolsBox([...runTools.items.values()],true)
      if(prev)for(const [i,d] of [...prev.querySelectorAll('details')].entries()){
        const row=next.querySelectorAll('details')[i]
        if(row&&!row.classList.contains('tool-error'))row.open=d.open
        if(row&&d.querySelector('.wrap'))row.querySelector('pre').classList.add('wrap')
      }
      runTools.node.replaceChildren(next)
      if(on('runStatus')&&status?.isConnected){
        const items=[...runTools.items.values()]
        status.classList.remove('thinking')
        status.textContent=items.some(x=>x.phase==='waiting')?'等待授权':t.phase==='checking'?'正在检查权限…':
          t.phase==='denied'||t.denied?'未执行':t.phase==='end'?'等待响应…':'正在执行 '+t.name+'…'
      }
    }
    if(e.type==='run-phase'&&on('runStatus')){
      status.classList.remove('thinking')
      status.textContent=({compaction_start:'正在压缩上下文…',compaction_end:e.error||'等待响应…',
        auto_retry_start:'第 '+e.attempt+' / '+e.max+' 次重试 · 等待 '+fmt(e.delay/1000,1)+' 秒',
        auto_retry_end:e.error||'等待响应…',summarization_retry_attempt_start:'正在重试摘要…'})[e.phase]||''
    }
  }
  async function savePrefs(values){
    await call('setInsights',{...info.insights,...values})
  }
  function policyDrawer(list){
    const p=info.insights
    if(!p)return
    windowControls.drawer(list)
    const drawer=settingsDrawer(list,'compact','minimize-2','自动压缩上下文','')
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
    const hint=el('small','')
    function syncPolicy(){
      const {policy,enabled}=info.insights
      label.hidden=policy==='native'
      hint.textContent=!enabled?'已关闭自动压缩，仍可手动压缩。':policy==='native'?'完整窗口沿用 Pi 默认策略。缩小窗口后，每轮结束按可用窗口预留最多 16K（不超过 25%），压缩可能产生费用。':'每轮结束后检查当前上下文占用，压缩可能产生费用。'
    }
    panel.append(choice,label,hint);syncPolicy()
  }
  function priceEditor(parent,id,m){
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
      const price=manual?m.price:tokenPricing.automatic(key)
      const period=price?.period?' · 当前为'+price.period+'价，按请求时间自动切换峰谷价':''
      const thresholds=[price?.limit,price?.upperLimit].filter(Boolean).map(n=>fmt(n)).join('、')
      const tiers=thresholds?' · 超过 '+thresholds+' 输入 Token '+(price.high?'自动切换单价':'单价未知'):''
      const reason=rule?.startsAt?'固定单价从 '+rule.startsAt+' 起生效':gap?.note||rule?.note
      label.textContent=manual?'手动价格':price?[price.maker+' 文本参考单价'+period+tiers,tokenPricing.sourceLabel(price.source),
        price.maker==='Anthropic'?'5 分钟缓存写入':'',price.note,price.source].filter(Boolean).join(' · '):
        ['当前费用未知',reason,rule?.source||gap?.source,gap?.reference?'已对照 models.dev':''].filter(Boolean).join(' · ')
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
  async function dashboard(){
    const d=dialog('使用统计','usage-dialog')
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
      const mean=k=>{
        const values=rows.filter(r=>r[k]!=null)
        return values.length?aggregate(values,k).value/values.length:null
      }
      const count=list=>showTotal(tokenCount(list),fmt)
      const headline=el('div','usage-cards')
      const requests=rows.filter(r=>r.kind==='assistant')
      const results=['成功','失败','中止'].map(s=>requests.filter(r=>r.outcome===s).length)
      const metric=(title,summary,format)=>{
        const {value,missing}=summary
        const card=line(title,value==null?'未知':(missing?'≥ ':'')+format(value))
        if(missing)card.append(el('small','','缺 '+fmt(missing)+' 条'))
        return card
      }
      headline.append(metric('总 Token',tokenCount(rows),fmt),line('成功 / 失败 / 中止',results.join(' / ')),
        metric('预估费用',aggregate(rows,'cost'),money))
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
        line('请求总时长',total(rows,'duration',n=>elapsedLabel(n).replace(/^用时 /,''))),line('请求次数',fmt(requests.length)))
      report.append(headline,bars)
      if(dots.some(([,n])=>n.value===0||n.value==null||n.missing))report.append(el('small','usage-legend','– 无请求　 0 零用量　 ? 未知　 斜纹为已知小计'))
      report.append(grid)
      bars.scrollLeft=bars.scrollWidth
      const table=el('div','usage-table')
      for(const [id,list] of grouped){
        if(selection&&selection!==id)continue
        const b=button(null,names.get(id),()=>{selection=selection?'':id;paint()})
        b.firstChild.dataset.tip=names.get(id)+' · '+id
        b.append(el('span','',count(list)+' Token'),el('span','',total(list,'cost',money)))
        table.append(b)
      }
      report.append(table)
    }
    await reload()
  }
  return {get working(){return working},get used(){return stats?.contextUsage?.tokens},confirmCompact,compactFailure,dialog,draw,sync,refresh,start,event,render,beforeMessage,metrics,dashboard,policyDrawer,priceEditor}
})()
