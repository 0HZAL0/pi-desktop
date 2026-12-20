studio.register('models','模型',async({panel,area,api,btn,hint,report,id,d,protect})=>{
  const {field,row,select}=studio
  if(!models.length){panel.append(hint('请先在设置的模型服务中添加模型。'));return}
  const choices=models.map((m,i)=>[String(i),m.name+' · '+m.group])
  const current=Math.max(0,models.findIndex(m=>m.id===model?.id&&m.provider===model.provider))
  const a=select('模型 A',choices,current),b=select('模型 B',choices,(current+1)%models.length)
  const backup=select('故障转移',[['','关闭故障转移'],...choices])
  const input=field('输入同一个问题，分别发送给两个模型','','area')
  const results=el('div','compare-results'),extrasRow=row()
  extrasRow.hidden=true
  const run=btn('columns-2','开始对比',async()=>{
    const message=input.value.trim()
    const pair=[models[a.value],models[b.value]],fallback=models[backup.value]
    if(!message||a.value===b.value||pair.includes(fallback))throw Error('请填写问题并选择不同的模型')
    if(!await ask('compare',pair.map(m=>m.name).join(' / ')+(fallback?' · 备用 '+fallback.name:'')))return
    extrasRow.hidden=true
    results.replaceChildren(hint('两个模型正在独立生成，可从运行列表分别停止。'))
    try{
      const rows=await api('compare',{message,models:pair,fallback})
      show(rows,message)
      await history()
    }catch(e){results.replaceChildren();throw e}
  },'primary')
  function show(rows,message){
      results.replaceChildren()
      for(const t of rows){
        const box=el('section','studio-stack compare-column')
        const tokens=usageTotals.format(t.tokenSummary??{value:t.tokens??null})
        const cost=usageTotals.format(t.costSummary??{value:t.cost??null},n=>n.toLocaleString('zh-CN',{maximumFractionDigits:6})+' '+info.insights.currency)
        box.append(el('strong','',(t.retried?'备用 · ':'')+t.model.name),
          hint(tokens+' Token · '+(t.speed?.toFixed(1)??'未知')+' Token/s · '+(cost==='未知'?'费用未知':cost)))
        if(t.first!=null||t.duration!=null)box.append(hint([t.first!=null?'首字 '+t.first+' ms':'',t.duration!=null?'用时 '+(t.duration/1000).toFixed(2)+' s':''].filter(Boolean).join(' · ')))
        if(t.retried)box.append(hint('用量含原模型和备用模型，速度为备用模型的生成速度'))
        if(t.retries)box.append(hint('连接重试 '+t.retries+' 次 · 用量含各次请求'))
        if(t.text)box.append(comparisonAnswer(t.text))
        if(t.aborted||t.failed||t.error||!t.text)
          box.append(el('small',t.failed?'studio-error':'',t.error||(t.aborted?'已停止':t.failed?'请求失败':'没有文字输出')))
        if(t.historyError)box.append(hint('对比索引保存失败，原会话仍可查阅'))
        if(t.id)box.append(btn('messages-square','继续此会话',()=>{d.close();openChat(t.id,0,info.root,false,true,{navigate:true})}))
        results.append(box)
      }
      const columns=[...results.querySelectorAll('.comparison-answer')]
      let syncing=false
      const sync=providerSwitch('同步滚动',false,on=>sync.ariaChecked=String(on))
      sync.hidden=columns.length!==2
      for(const col of columns)col.onscroll=()=>{
        if(syncing||sync.ariaChecked!=='true')return
        const other=columns.find(n=>n!==col)
        if(!other)return
        syncing=true
        other.scrollTop=col.scrollTop/Math.max(1,col.scrollHeight-col.clientHeight)*(other.scrollHeight-other.clientHeight)
        requestAnimationFrame(()=>{syncing=false})
      }
      const download=btn('download','导出文本',()=>{
        const a=el('a','')
        a.href=URL.createObjectURL(new Blob([[message,...rows.map(t=>t.model.name+'\n'+(t.text||t.error||''))].join('\n\n')],{type:'text/plain;charset=utf-8'}))
        a.download='Pi-Compare-'+Date.now()+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
      })
      extrasRow.hidden=false
      extrasRow.replaceChildren(sync,download)
  }
  const recent=el('div','studio-stack')
  async function history(){
    const list=await api('comparisons')
    recent.replaceChildren()
    if(!list.length)return
    const entries=list.map(t=>btn('history',new Date(t.at).toLocaleString()+' · '+t.title,async()=>{
      const rows=await api('comparisons',{key:t.key})
      input.value=rows[0].question
      for(const [i,select] of [a,b].entries()){
        const index=models.findIndex(m=>m.id===rows[i].model.id&&m.provider===rows[i].model.provider)
        if(index>=0)select.value=String(index)
      }
      show(rows,rows[0].question);results.scrollIntoView({block:'nearest'})
    }))
    recent.append(settingsDetails('最近对比 · '+list.length,...entries))
  }
  if(models.length<2){run.disabled=true;panel.append(hint('并行对比需要至少两个已启用的模型。生成参数仍可单独设置。'))}
  area('并行对比',row(a,b),input,row(backup,run),hint('仅对比时生效。请求失败且没有输出时，备用模型最多重试一次，可能额外计费。'),results,extrasRow,recent)
  await history()
  const target=select('选择要管理的模型',choices,current)
  const fallback=select('普通聊天备用模型',[['','普通聊天 · 关闭故障转移'],...choices])
  const fields=[['temperature','温度 · 0–2'],['topP','Top P · 0–1'],['output','最大输出 · Token']].map(([key,label])=>[key,field(label,'','number')])
  const numberRow=([,input])=>{
    const label=hint(input.ariaLabel)
    input.placeholder=''
    return row(label,input)
  }
  const stop=field('停止序列 · 每行一个','','area'),headers=field('自定义请求头 JSON','','password'),params=field('自定义参数 JSON','','password')
  const secret=hint(''),usage=providerSwitch('流式返回用量',false,v=>usage.ariaChecked=String(v))
  const clear=providerSwitch('清除已保存的自定义字段',false,v=>clear.ariaChecked=String(v))
  const advanced=[['topK','Top K · 1–1000'],['frequency','频率惩罚 · −2 至 2'],['presence','存在惩罚 · −2 至 2']].map(([k,t])=>[k,field(t,'','number')])
  const extras=settingsDetails('高级选项',...advanced.map(numberRow),stop,usage,headers,params,secret,clear)
  const status=hint('留空沿用模型默认值。部分模型不支持自定义参数。')
  async function load(values){
    const key=target.value
    const prefs=await call('generation',{...models[key],values:values&&Object.keys(values).length?{...values,fallback:models[fallback.value]}:values})
    if(key!==target.value)return
    const cap=prefs.cap
    for(const [k,n] of advanced){
      n.parentElement.hidden=!(k==='topK'?cap.topK:cap.penalty)
      n.value=prefs[k]??''
    }
    for(const [k,n] of fields)n.parentElement.hidden=k!=='output'&&!cap.sampling
    stop.hidden=!cap.stop;stop.value=prefs.stop?.join('\n')||''
    usage.hidden=!cap.usage;usage.ariaChecked=String(!!prefs.usage)
    headers.value=params.value='';clear.hidden=!prefs.hasCustom;clear.ariaChecked='false'
    secret.textContent=(prefs.hasCustom?'已加密保存，留空保留。':'自定义字段加密保存。')+'请确认模型支持所填参数。'
    const idx=models.findIndex(m=>m.id===prefs.fallback?.id&&m.provider===prefs.fallback?.provider)
    fallback.value=idx<0?'':String(idx)
    if(key===target.value)for(const [name,f] of fields)f.value=prefs[name]??''
    const snapshot=()=>JSON.stringify([...fields,...advanced].map(([,el])=>el.value).concat([stop.value,headers.value,params.value,usage.ariaChecked,clear.ariaChecked,fallback.value]))
    const initial=snapshot()
    protect(()=>snapshot()!==initial)
    if(values)status.textContent='已保存，下次发送生效'
  }
  target.onchange=()=>load().catch(report)
  area('生成参数',target,fallback,hint('仅普通聊天。选择备用模型即允许在无输出、无工具调用的失败后向其发送会话上下文，最多重试一次。'),...fields.map(numberRow),extras,status,
    row(btn('rotate-ccw','恢复默认',()=>load({})),btn('check','保存参数',()=>load({save:true,usage:usage.ariaChecked==='true',stop:stop.value,headers:headers.value,params:params.value,clearCustom:clear.ariaChecked==='true',...Object.fromEntries([...fields,...advanced].filter(([,f])=>!f.parentElement.hidden&&f.value!=='').map(([key,f])=>[key,f.valueAsNumber]))}))))
  await load()
})
