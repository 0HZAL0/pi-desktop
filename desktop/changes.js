const changeUI=(()=>{
  const names={read:'只读',ask:'请求审批',review:'替我审批',edit:'自动编辑',full:'完全访问',custom:'自定义'}
  const icons={read:'eye',ask:'shield-check',review:'shield-check',edit:'file-pen',full:'shield-alert',custom:'sliders-horizontal'}
  const menu=document.getElementById('permission-menu')
  const records=document.getElementById('changes-menu')
  let saving=false,confirming=false
  function sync(){
    const b=by('permission'),mode=info.permission||'ask'
    by('bench').hidden=chat.mode!==2||chat.folder===info.root||!!chat.unlinked
    by('changes').hidden=b.hidden=chat.mode!==2
    if(b.hidden)return
    b.dataset.tip='会话权限 · '+names[mode]
    b.dataset.policy=mode
    b.replaceChildren(icon(icons[mode]),el('span','',names[mode]))
  }
  async function choose(key,fromSlash=false){
    if(busy||!ready||saving||chat.mode!==2||chat.unlinked)return
    const owner=chat
    if(!fromSlash&&!menu.matches(':popover-open'))return
    menu.hidePopover()
    if(key==='custom'){
      try{
        const rules=await call('permissionRules',{id:owner.id})
        if(chat!==owner||busy||!ready)return
        const d=insights.dialog('自定义权限','pref-transfer')
        const dir=el('input','pref-font')
        dir.placeholder='项目内子目录，留空表示整个项目'
        dir.ariaLabel='可修改目录';dir.value=rules?.directory||''
        const files=formSelect('文件修改',[['deny','禁止修改'],['ask','每次询问'],['allow','允许直接修改']],rules?.files||'ask')
        const commands=formSelect('运行命令',[['deny','禁止运行'],['ask','每次询问']],rules?.commands||'deny')
        const footer=el('footer',''),error=el('small','att-error')
        const browse=button('folder-open','选择子目录',async()=>{
          try{
            const chosen=await call('projectTarget',{id:owner.id,directory:true})
            if(chosen!==null&&d.open&&owner===chat)dir.value=chosen
          }catch(e){error.textContent=providerError(e)}
        })
        const apply=button('check','应用',async()=>{
          if(owner!==chat||!ready||busy)return d.close()
          apply.disabled=true
          try{
            await call('permissions',{id:owner.id,value:'custom',rules:{directory:dir.value.trim(),files:files.value,commands:commands.value}})
            d.close()
          }catch(e){error.textContent=providerError(e);apply.disabled=false}
        })
        footer.append(button(null,'取消',()=>d.close()),apply)
        d.append(el('p','',owner.folder),el('strong','','文件修改'),dir,browse,files,el('strong','','运行命令'),commands,
          el('small','','目录规则只限制文件修改工具。允许的命令可影响其他目录，读取权限保持不变。同项目新会话沿用此次设置。'),error,footer)
        d.showModal()
      }catch(e){fail(e)}
      return
    }
    if(key===info.permission&&(key!=='full'||info.fullScope))return
    if(key==='full'){
      const granted=await ask('fullAccess',owner.folder)
      if(chat!==owner||busy||!ready)return
      if(!granted)return fromSlash?undefined:menu.showPopover({source:by('permission')})
    }
    saving=true
    try{
      await call('permissions',{id:owner.id,value:key,confirmScope:key==='full'})
    }catch(e){if(chat===owner)note(providerError(e))}
    finally{saving=false}
  }
  function updateMenu(){
    if(!ready)return menu.hidePopover()
    for(const b of menu.querySelectorAll('button'))b.disabled=busy||!!chat.unlinked
    menu.querySelector('small').textContent=busy?'任务结束后可更改权限。':chat.unlinked?'请先重新关联项目目录。':'按会话记忆，同一项目的新会话沿用此次选择。只读工具仍可读取项目外的文件。'
  }
  menu.onbeforetoggle=e=>{
    if(e.newState!=='open')return
    if(!ready||saving||chat.mode!==2)return e.preventDefault()
    menu.replaceChildren(el('strong','','编程权限'),el('p','',chat.folder))
    const hints={read:'允许读取和搜索，禁止写入和运行命令。',ask:'修改文件或运行命令前逐项询问。',review:'已有普通文本文档的小幅编辑自动通过，其他修改和命令逐次询问。',custom:'指定可修改的子目录和命令审批方式。',edit:'可直接编辑项目文件，运行命令前询问。',full:info.permission==='full'&&!info.fullScope?'旧版权限。再次选择并确认后允许跨目录修改。':'允许跨目录读写和执行联网命令。内置浏览器与电脑操作独立授权。'}
    for(const [key,name] of Object.entries(names)){
      const b=button(icons[key],name,()=>choose(key))
      b.value=key
      b.autofocus=key===(info.permission||'ask')
      b.ariaPressed=String(b.autofocus)
      b.lastChild.append(el('em','',hints[key]))
      if(b.autofocus)b.append(icon('check'))
      menu.append(b)
    }
    menu.append(el('small',''))
    updateMenu()
  }
  menu.onkeydown=records.onkeydown=e=>{
    if(e.isComposing||e.target.closest('.segments'))return
    if(e.target.matches('input')&&e.key!=='ArrowDown')return
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
    const rows=[...e.currentTarget.querySelectorAll('button:enabled,input')]
    if(!rows.length)return
    e.preventDefault()
    const next=rows.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)
    rows[e.key==='Home'?0:e.key==='End'?rows.length-1:(next+rows.length)%rows.length].focus()
  }
  function event(e,inline){
    if(e.type==='permission-changed'){
      menu.hidePopover()
      info.permission=e.value;info.fullScope=e.fullScope
      sync()
      return
    }
    if(e.type==='checkpoint-unavailable'){
      const line=el('div','status','本次操作无法建立检查点，不能通过 Pi 撤销。')
      if(status?.isConnected)status.before(line)
      note(line.textContent)
      return
    }
    if(e.type==='checkpoint-error')note('部分修改未能生成检查点，请检查工作目录。')
    if(e.type==='changes'){summary();return}
    if(e.type!=='approval')return
    const panel=el('div','approval')
    const resource=e.tool==='resource'
    const head=el('strong','',resource?'允许本次工具请求？':e.tool==='bash'?'允许运行命令？':e.tool==='edit'?'允许编辑文件？':'允许写入文件？')
    const details=el('div','approval-folder',e.folder)
    const action=el('pre','',e.preview)
    if(e.recheck)head.textContent='历史操作可能已生效，请核对后再执行'
    const footer=el('div','tool-actions')
    panel.append(head,details)
    if(e.path)panel.append(el('bdi','',e.path))
    if(e.untracked)panel.append(el('small','','此目标无法建立项目检查点，写入后不能在这里撤销。'))
    panel.append(action,el('small','',e.workflow?'工作流仅获准执行本次操作。请核对目标和参数。':e.recheck?'本次确认仅适用于以上操作。请先核对当前文件或命令结果。':e.onceOnly?'仅批准本次操作，请核对目标和完整参数。':resource?'请核对目标和完整参数。外部数据将返回当前模型。':e.tool==='bash'?'命令可能影响项目外的资源。会话授权仅适用于当前项目中的相同命令和参数，部分操作无法撤销。':'会话授权适用于此会话后续同类文件操作。'),footer)
    const reason=el('textarea','approval-reason')
    reason.hidden=true
    reason.maxLength=1000
    reason.placeholder='告诉模型接下来怎么做'
    reason.setAttribute('aria-label','拒绝后补充要求')
    footer.before(reason)
    const explain=button(null,'拒绝并补充要求',()=>{
      reason.hidden=!reason.hidden
      explain.textContent=reason.hidden?'拒绝并补充要求':'取消补充'
      if(!reason.hidden)reason.focus()
      else reason.value=''
    })
    for(const [value,text] of [['deny','拒绝'],['session','本会话允许'],['once','本次允许']]){
      if((resource||e.recheck||e.workflow||e.onceOnly)&&value==='session')continue
      const b=button(null,text,async()=>{
        for(const n of footer.children)n.disabled=true
        const feedback=value==='deny'?reason.value.trim():''
        try{await (inline?inline.approve(e.id,value,feedback):call('approve',{id:e.id,choice:value,feedback}));panel.remove()}
        catch(error){for(const n of footer.children)n.disabled=false;fail(error)}
      })
      if(value==='once')b.className='primary'
      footer.append(b)
      if(value==='deny')footer.append(explain)
    }
    if(inline){inline.node.append(panel);panel.scrollIntoView({block:'nearest'});return}
    if(status?.isConnected)status.before(panel)
    else article.append(panel)
    bottom()
  }
  async function summary(){
    const owner=chat?.id
    if(chat?.mode!==2||!owner||!chat.title)return
    const rows=await call('checkpoints')
    if(owner!==chat?.id)return
    article.querySelector('.change-summary')?.remove()
    if(!rows.length)return
    const f=rows[0].files
    const b=button('file-diff','最近修改 · '+f.length+' 个文件',()=>show())
    b.className='change-summary'
    for(const state of ['新增','修改','删除']){
      const n=f.filter(x=>x.status===state).length
      if(n)b.append(el('small','',state+' '+n))
    }
    article.append(b)
  }
  function show(){
    records.showPopover({source:by('changes')})
  }
  records.onbeforetoggle=e=>{
    if(e.newState!=='open')return
    if(!ready||chat?.mode!==2)return e.preventDefault()
    if(!confirming)loadRecords()
  }
  records.ontoggle=async e=>{
    if(e.newState==='open'||confirming)return
    await Promise.allSettled(records.getAnimations().map(a=>a.finished))
    if(!confirming&&!records.matches(':popover-open'))records.replaceChildren()
  }
  async function loadRecords(){
    const owner=chat,d=records
    const content=el('section','change-list')
    content.ariaBusy='true'
    const error=el('small','change-error')
    error.role='alert'
    const current=()=>chat===owner&&d.contains(content)&&d.matches(':popover-open')
    d.replaceChildren(el('strong','','文件修改记录'),content,error,el('small','','检查点仅覆盖项目内普通 UTF-8 文件（单个 ≤ 2 MB）。命令仅对部分项目文件做快照，网络、进程及项目外的影响无法撤销。'))
    let log
    try{log=await call('checkpoints')}catch(e){
      if(!current())return
      const finish=motion.measure(d)
      content.ariaBusy='false'
      error.textContent=providerError(e)
      finish()
      return
    }
    if(!current())return
    const project=button('folder-clock','项目修改历史',async()=>{
      try{
        const rows=await call('projectChanges')
        if(!current())return
        const filter=el('input','')
        filter.ariaLabel=filter.placeholder='搜索会话、日期或文件'
        const history=el('section','panel-stack')
        const draw=()=>{
          history.replaceChildren()
          for(const t of rows){
            const label=[new Date(t.time).toLocaleString(),t.title,...t.files].join(' · ')
            if(!label.toLowerCase().includes(filter.value.toLowerCase()))continue
            history.append(button('file-diff',label,async()=>{
              if(!current())return
              d.hidePopover()
              if(chat.id!==t.chatId)await openChat(t.chatId)
              if(chat.id===t.chatId)show()
            }))
          }
          if(!history.childElementCount)history.append(el('small','','暂无匹配的修改'))
        }
        filter.oninput=draw;draw()
        const finish=motion.measure(d)
        error.textContent=''
        content.replaceChildren(button('arrow-left','当前会话',()=>list()),filter,history)
        finish();filter.focus()
      }catch(e){error.textContent=providerError(e)}
    })
    async function undo(item,index){
      const plan=uxRules.undo(index==null?item.files:[item.files[index]],item.undo)
      const target=document.activeElement
      // A modal confirmation closes auto popovers. Keep this exact view on cancel or conflict.
      let accepted
      confirming=true
      try{
        d.hidePopover()
        accepted=await ask(plan.kind,plan.detail,plan)
        if(!ready||chat!==owner||!d.contains(content))return
        show()
      }finally{confirming=false}
      if(content.contains(target))target.focus({preventScroll:true})
      if(!accepted)return
      try{
        log=await call('changeFile',{id:item.id,index,action:'undo'})
        if(current())list()
        if(chat===owner)summary()
      }catch(e){error.textContent=providerError(e)}
    }
    function list(restore){
      const finish=motion.measure(d)
      let target=project
      error.textContent=''
      const rows=document.createDocumentFragment()
      rows.append(project)
      if(!log.length)rows.append(el('p','','还没有文件修改记录。'))
      for(const item of log){
        const title=el('div','meter-line')
        title.append(el('strong','',(item.undo?'恢复记录':'修改记录')+' · '+new Date(item.time).toLocaleString('zh-CN')))
        if(item.unfinished){
          rows.append(title,el('small','','上次操作未完成。核对会记录当前差异，可能包含外部修改，不会改动项目文件。'),
            button('scan-search','核对未完成的修改',async()=>{
              try{log=await call('changeFile',{id:item.id,action:'review'});if(current())list()}catch(e){error.textContent=providerError(e)}
            }))
          continue
        }
        if(item.reviewed)rows.append(el('small','','中断后重新核对，可能包含外部修改，请逐个查看差异。'))
        if(item.files.length&&!item.reviewed)title.append(button('undo-2',item.undo?'恢复整轮':'撤销整轮',()=>undo(item)))
        rows.append(title)
        if(item.command)rows.append(el('small','',item.partial?'命令快照覆盖不完整，请另行核对项目文件。':'命令快照仅覆盖部分工作目录。'))
        for(const [index,f] of item.files.entries()){
          const b=button('file-text',f.name,()=>view(item,index,b).catch(e=>error.textContent=providerError(e)))
          if(f===restore)target=b
          b.append(el('small','',f.status),icon('chevron-right'));rows.append(b)
        }
      }
      content.replaceChildren(rows)
      content.ariaBusy='false'
      finish()
      target.focus()
    }
    async function view(item,index,source){
      const id=item.id,file=await call('changeFile',{id,index})
      if(!current()||!source.isConnected)return
      const tools=el('div','diff-controls'),code=el('div','diff-code')
      function draw(v){
        code.className='diff-code '+v
        code.replaceChildren()
        if(v==='file')code.append(el('pre','',file.after??file.before))
        else if(v==='split'){
          const left=el('pre',''),right=el('pre','')
          for(const part of file.parts){
            const lines=part.text.split('\n').length-(part.text.endsWith('\n')?1:0)
            const pad='\n'.repeat(lines)
            left.append(el('span',part.mode==='del'?'del':'',part.mode==='add'?pad:part.text))
            right.append(el('span',part.mode==='add'?'add':'',part.mode==='del'?pad:part.text))
          }
          code.append(left,right)
        }else{
          const block=el('pre','')
          for(const p of file.parts)block.append(el('span',p.mode,p.text.replace(/^(?=.)/gm,p.mode==='add'?'+ ':p.mode==='del'?'- ':'  ')))
          code.append(block)
        }
      }
      tools.append(button('arrow-left','返回',()=>list(item.files[index])),segments({inline:'行内',split:'并排',file:'文件'},'inline',draw))
      const actions=el('div','tool-actions')
      actions.append(button('folder-open','资源管理器',()=>call('changeFile',{id,index,action:'reveal'})),button('undo-2','恢复此文件',()=>undo(item,index)))
      const finish=motion.measure(d)
      error.textContent=''
      content.replaceChildren(tools,el('p','',file.name),code,actions);draw('inline')
      finish();tools.firstChild.focus()
    }
    list()
  }
  return {event,sync,summary,show,updateMenu,names,icons,choose}
})()
