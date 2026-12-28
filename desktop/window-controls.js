const windowControls=(()=>{
  const {short,resolve,update,min,key,same,convert,preference,ticks}=contextWindows
  const number=n=>n?n.toLocaleString('zh-CN'):'未知'
  const modeNames=['聊天','查阅','编程']
  const source=(s,i)=>s==='model'?'此模型':s==='mode'?modeNames[i]+'模式':'全局'
  function compact(n){
    if(short(n).length<=5)return short(n)
    return n>=1048576?(n/1048576).toFixed(1)+'M':Math.round(n/1024)+'K'
  }
  function editor(root,id,options={}){
    const draft=options.draft,quick=id==='quick'
    const ownerId=quick?chat?.id:undefined
    const base=()=>quick?contextWindows.forChat(info.insights?.windows,chat):info.insights?.windows
    const active=()=>draft?options.model():model
    const owner=el('div','window-editor'),hint=el('small','window-hint')
    const states=new Map()
    let tab=draft||quick?'model':(['chat','review','code'][options.initialMode]||'global'),track,signature='',kind
    let draftKey
    const scope=()=>['global','model'].includes(tab)?tab:'mode'
    const modeIndex=()=>({chat:0,review:1,code:2})[tab]??chat?.mode??0
    const layer=()=>tab==='model'&&active()?key(active()):tab
    function state(){
      const k=layer()
      if(!states.has(k))states.set(k,{})
      return states.get(k)
    }
    const saved=()=>preference(base(),scope(),modeIndex(),active())
    const hasDraft=()=>draft&&Object.hasOwn(draft,'windowRule')
    function bindDraft(){
      const target=layer()
      if(draftKey&&draftKey!==target){
        const prev=states.get(draftKey)
        if(hasDraft())prev.staged={windowRule:draft.windowRule,windowExpected:draft.windowExpected}
        else delete prev.staged
        delete draft.windowRule
        delete draft.windowExpected
        Object.assign(draft,states.get(target)?.staged)
      }
      draftKey=target
      state()
    }
    function selected(){
      const s=state()
      if(s.edit)return s.edit.rule
      if(s.pending)return s.pending.rule
      return hasDraft()?draft.windowRule:saved()
    }
    function switchTab(v){
      if(tab===v||track?.classList.contains('dragging'))return scopeSelect.setValue(tab)
      tab=v;sync()
    }
    const scopeSelect=segments({global:'全局',chat:'聊天',review:'查阅',code:'编程',model:'此模型'},tab,switchTab)
    const policies=el('div','window-policies')
    const choice=segments({inherit:'继承',full:'跟随模型',custom:'自定义'},'inherit',select)
    const globalChoice=segments({full:'跟随模型',custom:'自定义'},'full',select)
    policies.append(globalChoice,choice)
    const range=el('div','fold-region'),clip=el('div',''),custom=el('div','window-custom')
    const units=segments({tokens:'Token',percent:'%'},'tokens',changeUnit)
    units.lastChild.ariaLabel='百分比'
    const field=el('input','')
    Object.assign(field,{type:'number',required:true,step:1,ariaLabel:'精确窗口大小'})
    const reset=button('rotate-ccw','',()=>select(scope()==='global'?'full':'inherit'))
    reset.ariaLabel='恢复默认值'
    const row=el('div','window-row')
    row.append(units,field,reset)
    custom.append(row);clip.append(custom);range.append(clip)
    const description=el('span',''),warning=el('span','window-warning')
    const jump=button(null,'查看此模型',()=>{switchTab('model');scopeSelect.lastChild.focus({preventScroll:true})})
    jump.className='window-jump'
    hint.append(description,jump,warning)
    const notice=el('div','window-notice'),noticeText=el('small','')
    noticeText.role='status'
    const retry=button(null,'保留我的值',()=>commit(selected(),true))
    const revert=button(null,'使用最新值',()=>discard(true))
    notice.append(noticeText,retry,revert)
    if(!draft&&!quick)owner.append(scopeSelect)
    owner.append(policies,range,hint,notice)
    root.append(owner)
    function select(v){
      const old=selected()
      if(v===(old?.value?'custom':old?.kind||'inherit'))return
      const start=Math.max(min,Math.min(active()?.contextWindow||65536,65536))
      commit(v==='inherit'?null:v==='full'?{kind:'full'}:{kind:'tokens',value:start})
    }
    function changeUnit(to){
      const old=selected(),s=state(),upper=active()?.contextWindow
      if(old?.kind===to)return
      const pair=s.pair
      const value=pair&&upper===pair.upper&&same(old,pair.to)?pair.from:convert(old,to,upper)
      if(!value)return units.setValue(old.kind)
      s.pair={upper,from:old,to:value}
      commit(value,false,true)
    }
    function conflict(){
      const s=state()
      if(s.edit)return !same(s.edit.origin,saved())&&!same(s.edit.rule,saved())
      return hasDraft()&&!same(draft.windowExpected,saved())&&!same(draft.windowRule,saved())
    }
    function discard(external=false){
      const s=state()
      delete s.edit
      if(external&&hasDraft()){delete draft.windowRule;delete draft.windowExpected}
      sync()
    }
    // Only broadcasts carry authoritative state. A delayed return must never
    // overwrite another window's newer settings, or a different layer.
    async function commit(rule,force=false,converted=false){
      const s=state(),previous=s.pending?s.pending.rule:saved()
      if(!force&&conflict()){
        s.edit={origin:s.edit?s.edit.origin:draft.windowExpected,rule}
        return sync()
      }
      delete s.edit
      if(!converted)s.pair=null
      if(draft){
        if(same(rule,saved()))return discard(true)
        draft.windowExpected=saved()??null
        draft.windowRule=rule
        return sync()
      }
      if(same(previous,rule))return sync()
      const m=active(),request={rule,id:crypto.randomUUID()}
      s.pending=request
      sync()
      try{
        const result=await call('setWindow',{chatId:ownerId,scope:scope(),mode:modeIndex(),model:m&&{provider:m.provider,id:m.id},
          value:rule,expected:previous??null,windowRequest:request.id})
        // The IPC return may arrive before the corresponding broadcast.
        if(!result.unchanged)return
      }catch(e){
        if(s.pending===request&&!s.edit)s.edit={origin:previous,rule,error:providerError(e)}
      }
      if(s.pending===request){
        delete s.pending
        if(owner.isConnected&&state()===s)sync()
      }
    }
    function preview(v=selected()){
      const m=active(),i=modeIndex(),edit=state().edit
      const disputed=conflict(),unapplied=disputed||!!edit?.error
      const r=resolve(unapplied?base():update(base(),scope(),i,m,v),i,m)
      const title=source(r.source,i),used=options.used?.()
      const over=Number.isFinite(used)&&r.limit&&used>=r.limit
      const higher=scope()!==r.source&&(scope()==='global'||r.source==='model')
      const label=!v?'继承':v.kind==='full'?'跟随模型':v.kind==='percent'?v.value+'%':number(v.value)+' Token'
      const modelName=m?(m.name||m.id)+' · ':''
      const clamped=r.limit&&r.requested.kind==='tokens'&&r.requested.value!==r.limit
      const minimum=r.requested.kind==='percent'&&r.upper>=min&&r.upper*r.requested.value/100<min
      const reason=clamped?'（受模型上限限制）':minimum?'（最低 4K）':''
      const previewing=!unapplied&&!higher&&(hasDraft()||!!edit||!!state().pending)
      // Keep the editor on its saved layer. A draft is not the live request budget.
      const overridden=!quick&&m&&model&&key(m)===key(model)&&Object.hasOwn(chat?.quickWindows||{},key(m))
      const actual=overridden&&resolve(contextWindows.forChat(info.insights?.windows,chat),chat.mode,model)
      const infoText=r.limit?title+(previewing?'预览 ':overridden?'偏好 ':'生效 ')+number(r.limit)+reason+' · 上限 '+number(r.upper)+' Token':'选择模型后计算'
      const current=actual?'\n当前会话'+(actual.source==='model'?'已单独设置':'继承'+source(actual.source,chat.mode))+' · 生效 '+number(actual.limit)+' Token':''
      const lead=unapplied?source(scope(),i)+'草稿 '+label:quick?'按会话记忆，新会话沿用此次调整':higher?source(scope(),i)+'偏好 '+label:''
      description.textContent=(lead?lead+'\n':'')+(quick?'':modelName)+infoText+current
      jump.hidden=!(higher&&r.source==='model')
      warning.textContent=over?'已用量达到窗口，请先压缩或调大窗口。':''
      if(options.value)options.value.textContent=!v?'继承':v.kind==='full'?'自动':v.kind==='percent'?label:compact(v.value)
      const issue=disputed?'其他窗口已修改此设置，草稿已保留。':edit?.error?'保存失败，草稿已保留。'+edit.error:''
      notice.hidden=!issue&&!edit?.invalid
      noticeText.textContent=edit?.invalid||issue
      retry.hidden=!issue||!!edit?.invalid
      retry.lastChild.textContent=edit?.error?'重试':'保留我的值'
      revert.hidden=!issue
    }
    function configure(v){
      const upper=active()?.contextWindow
      kind=v.kind
      units.setValue(kind)
      units.children[kind==='percent'?0:1].disabled=!(upper>0)
      units.children[kind==='percent'?1:0].disabled=false
      const percent=kind==='percent',low=percent?1:min,high=percent?100:Math.max(min,upper||1048576)
      const marks=ticks(kind,high,owner.clientWidth||(quick?260:400))
      const next=kind+':'+marks.join(',')
      if(signature!==next){
        const config={min:low,max:high,unit:percent?'%':' Token',marks,format:percent?String:compact,allowOverflow:!percent}
        if(!track){
          track=numberSlider({...config,id:'window-range-'+id,value:v.value,
            oninput:value=>{
              const s=state()
              if(track.classList.contains('dragging')&&!s.edit)s.edit={origin:s.pending?s.pending.rule:saved(),rule:selected()}
              field.value=value
              preview({kind,value})
            },onchange:value=>commit({kind,value})})
          track.onrevert=()=>discard()
          track.ariaLabel='上下文窗口大小'
          custom.prepend(track)
        }else{
          if(kind!==signature.split(':')[0])motion.crossfade(track,percent?1:-1)
          track.configure(config)
        }
        signature=next
      }
      track.setValue(v.value)
      field.min=low;field.max=percent?100:Number.MAX_SAFE_INTEGER
      const text=state().edit?.text??String(v.value)
      if(field.value!==text)field.value=text
    }
    function sync(requestId){
      if(requestId)for(const s of states.values())if(s.pending?.id===requestId)delete s.pending
      const m=active()
      if(!m&&quick)return
      if(draft)bindDraft()
      scopeSelect.lastChild.disabled=!m
      if(!m&&tab==='model'&&!draft&&!quick)tab='global'
      scopeSelect.setValue(tab)
      if(track?.classList.contains('dragging'))return
      const v=selected(),customMode=!!v?.value
      const global=scope()==='global'
      if(policies.dataset.scope&&global!==choice.hidden)motion.crossfade(policies,global?-1:1)
      policies.dataset.scope=scope()
      globalChoice.hidden=!global
      choice.hidden=global
      const shown=global?globalChoice:choice
      shown.setValue(customMode?'custom':v?.kind||'inherit')
      range.inert=!customMode
      if(customMode)configure(v)
      preview()
    }
    function read(){
      const value=field.valueAsNumber
      return field.validity.valid&&Number.isSafeInteger(value)?{kind,value}:null
    }
    field.oninput=()=>{
      const s=state(),v=read()
      const origin=s.edit?s.edit.origin:s.pending?s.pending.rule:saved()
      s.edit={origin,rule:v||selected(),text:field.value,
        invalid:v?'':kind==='percent'?'请输入 1–100 的整数':'请输入至少 4096 个 Token'}
      if(v)track.setValue(v.value)
      preview()
    }
    field.onchange=()=>{
      const v=read()
      if(!v)return discard()
      if(!state().edit&&same(v,selected()))return
      commit(v)
    }
    field.onkeydown=e=>{
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();discard(!!conflict())}
      if(e.key==='Enter'){e.preventDefault();field.blur()}
    }
    owner.resync=sync
    owner.updateUsage=()=>{if(!track?.classList.contains('dragging'))preview()}
    owner.valid=()=>!conflict()&&!state().edit?.invalid
    sync()
    return owner
  }
  function drawer(list,initialMode){
    const {panel,value}=settingsDrawer(list,'window','sliders-horizontal','上下文窗口大小','模型设置优先于模式和全局设置')
    editor(panel,'settings',{value,initialMode})
    panel.append(el('small','','窗口包含输入和输出。用量按本地估算，更改从下次发送起生效。'))
  }
  function advanced(parent,item,m,id,context){
    const details=settingsDetails('上下文窗口大小')
    const model=()=>({provider:'desktop-'+(item.id||'new'),id:id.value.trim()||'新模型',name:m.name,contextWindow:context.valueAsNumber})
    const owner=editor(details.lastChild,'advanced',{draft:m,model})
    parent.append(details)
    return owner.resync
  }
  return {drawer,editor,advanced}
})()
