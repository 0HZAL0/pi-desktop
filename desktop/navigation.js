const navigation=(()=>{
  let state={tasks:[],unread:{},limit:3},pending={steering:[],followUp:[]},taskView,queueView
  let savedQueue={steering:[],followUp:[]},revision=0
  const hasSaved=()=>!!(savedQueue.steering.length||savedQueue.followUp.length)
  async function recover(){
    const id=chat?.id,seq=++revision
    if(!id)return
    const q=await call('recovery',{id}).catch(()=>null)
    if(seq!==revision||id!==chat?.id||!q)return
    savedQueue=q
    by('queue').hidden=!busy&&!hasSaved()
    if(!busy){
      pending={steering:[],followUp:[]}
      by('queue').lastElementChild.textContent=q.steering.length+q.followUp.length||''
    }
    queueView?.()
  }
  const getMarks=()=>favoritesUI.read(chat.id)
  const {key,legacy}=messageIdentity
  function prepare(messages){
    const counts=messageIdentity.prepare(messages)
    if(!chat?.id)return
    const marks=getMarks()
    let changed=false
    for(const m of messages){
      const old=legacy(m)
      if(m.entryId&&counts.get(old)===1&&Object.hasOwn(marks,old)){
        marks[key(m)]??=marks[old]
        delete marks[old];changed=true
      }
    }
    if(changed)localStorage.setItem('marks.'+chat.id,JSON.stringify(marks))
  }
  function mark(row){
    if(!row.filled)return
    const id=row.dataset.chatId
    const running=state.tasks.find(t=>t.id===id)
    const label=running?running.queued||(running.waiting?'等待授权':'生成中'):({unread:'未读',failed:'失败'})[state.unread[id]]
    const old=row.querySelector('.run-mark')
    const kind=running?(running.waiting?'waiting':'busy'):state.unread[id]
    if(old&&old.dataset.kind===kind&&old.ariaLabel===String(label))return
    old?.remove()
    if(label){
      const dot=el('i','run-mark')
      dot.dataset.tip=dot.ariaLabel=label
      dot.dataset.kind=kind
      row.firstChild.prepend(dot)
    }
  }
  function event(e){
    if(e.type==='interruption-error')note('中断记录保存失败，请检查本地存储')
    if(e.type==='queue-error')note('队列副本写入失败，请检查本地存储')
    if(e.type==='limit'||e.type==='tasks')by('pref-concurrency')?.querySelector('.segments')?.setValue(String(e.limit))
    if(e.type==='limit'){state.limit=e.limit;refreshTasks()}
    if(e.type==='tasks'){
      state=e
      const queued=e.tasks.find(t=>t.owned&&t.queueId&&t.id===chat?.id)
      if(submitting)for(const button of modeButtons)button.disabled=!ready||!mayLeaveQueue()
      const notice=by('pending-slot')
      if(!queued)notice?.remove()
      else if(status?.isConnected){
        const line=notice||el('div','meter-line')
        line.id='pending-slot'
        line.replaceChildren(el('span','',queued.queued),button('x','取消排队',()=>call('adjustTask',{op:'cancel',queueId:queued.queueId}).catch(fail)))
        if(!notice)status.before(line)
      }
      const task=by('task-list'),badge=task.lastElementChild,count=e.tasks.length
      if(count)badge.textContent=count>99?'99+':String(count)
      badge.ariaHidden=String(!count)
      task.ariaLabel=task.dataset.tip+(count?' · '+count+' 个任务':'')
      for(const row of document.querySelectorAll('.recent-row[data-chat-id]'))mark(row)
      refreshTasks()
    }
    if(e.type==='queue'){
      pending=e.queue
      window.inlineQueue?.render()
      by('queue').lastElementChild.textContent=pending.steering.length+pending.followUp.length||''
      queueView?.()
    }
    if(e.type==='done'||e.type==='failure')$('.queue-dialog[open]')?.close()
  }
  let taskFilter='all'
  function refreshTasks(){
    taskView?.()
    window.piWorkspace?.refresh()
  }
  function taskEntries(){
    const active=new Set(state.tasks.map(t=>t.id))
    const paused=state.paused&&new Set(state.paused)
    return [
      ...state.tasks.map(t=>({...t,kind:t.queueId?'queued':t.waiting?'waiting':'running'})),
      ...(info?.library.chats||[]).filter(t=>!active.has(t.id)&&(paused?.has(t.id)??t.paused))
        .map(t=>({id:t.id,title:t.title,mode:t.mode,kind:'paused'}))
    ]
  }
  function taskList(parent,leave){
    const filters={all:'全部',running:'运行中',queued:'排队中',waiting:'待授权',paused:'已暂停'}
    const controls=segments(filters,taskFilter,value=>{taskFilter=value;refreshTasks()})
    controls.ariaLabel='筛选任务'
    const rows=el('section','panel-stack')
    const counts=segments(Object.fromEntries([1,2,3,4,5,6].map(n=>[n,String(n)])),String(state.limit),
      n=>call('setConcurrency',Number(n)).catch(e=>{counts.setValue(String(state.limit));fail(e)}))
    counts.ariaLabel='同时运行的会话上限'
    function action(glyph,title,fn){
      const b=button(glyph,'',()=>fn().catch(fail))
      b.ariaLabel=b.dataset.tip=title
      return b
    }
    function draw(){
      rows.replaceChildren()
      controls.setValue(taskFilter)
      counts.setValue(String(state.limit))
      const entries=taskEntries()
      for(const t of entries){
        if(taskFilter!=='all'&&taskFilter!==t.kind)continue
        const row=el('div','task-row work-line'),title=t.title||'新对话'
        row.dataset.state=t.kind
        if(t.kind==='queued'){
          const label=el('span','',title)
          label.append(el('small','',(t.scheduled?'定时任务':t.automated?'后台任务':'手动发送')+' · '+t.queued))
          row.append(label)
          for(const [op,glyph,name] of [['up','arrow-up','上移'],['down','arrow-down','下移'],['cancel','x','取消排队']])
            row.append(action(glyph,name,()=>call('adjustTask',{queueId:t.queueId,op})))
        }else if(t.kind==='paused'){
          const resume=button('play','继续 · '+title,async()=>{
            leave()
            if(chat.id!==t.id)await openChat(t.id)
            if(chat.id===t.id)await continueTask()
          })
          resume.append(el('small','','已暂停'))
          row.append(resume)
        }else{
          const b=button(t.waiting?'shield-alert':'activity',title,async()=>{
            leave()
            if(chat.id!==t.id)await openChat(null,t.mode,null,false,true,{id:t.id,assistantId:t.assistantId})
          })
          b.append(el('small','',[modes[t.mode]?.[0],filters[t.kind]].filter(Boolean).join(' · ')))
          row.append(b)
          if(!t.automated)row.append(action('pause','暂停',()=>call('pauseTask',t.id)))
          row.append(action('square','停止',()=>call('stopTask',t.id)))
        }
        rows.append(row)
      }
      if(!rows.childElementCount)rows.append(el('p','work-muted','当前没有符合条件的任务'))
    }
    parent.append(controls,rows,el('p','','同时运行的会话上限'),counts,
      el('p','work-muted','暂停会结束请求。继续会沿用任务上下文，产生新的模型用量。关闭窗口会停止其中的任务。'),
      button('workflow','工作流与定时任务',()=>{leave();studio.open('tasks')}),
      button('globe','网页任务',()=>{leave();piWorkspace.webTasks().catch(fail)}))
    draw()
    return draw
  }
  function tasks(back){
    const d=insights.dialog('运行中心','task-dialog',back)
    const drawTasks=taskView=taskList(d,()=>d.close())
    d.addEventListener('close',()=>{if(taskView===drawTasks)taskView=null})
    d.showModal()
  }
  function queue(){
    if(!busy&&!hasSaved()||$('.queue-dialog[open]'))return
    if(files.length)return note('队列仅支持文本，请先移除附件')
    const owner=chat.id,d=insights.dialog('消息队列','queue-dialog')
    const section=el('section','panel-stack'),field=el('textarea',''),footer=el('footer',''),error=el('small','')
    field.rows=3;field.placeholder='输入待发送的消息';field.value=input.value
    const initial=input.value
    let edit
    async function apply(action,kind,index,to){
      try{
        await call('queue',{id:owner,action,kind,index,to,text:field.value,expected:pending[kind][index]})
        if(action==='add'||action==='edit'){
          if(owner===chat.id&&input.value===initial&&action==='add'){
            personal.clear(personal.key(chat),initial)
            input.value='';update()
          }
          field.value='';edit=null;queueView?.()
        }
      }catch(e){error.textContent=providerError(e);recover()}
    }
    const drawQueue=()=>{
      section.replaceChildren()
      if(hasSaved()){
        section.append(el('small','','待恢复 · 请核对已送达的消息，点击仅放入输入框，不会自动发送。'))
        for(const [key,label] of [['steering','追加'],['followUp','排队']])for(const [i,text] of savedQueue[key].entries()){
          const status=({unsent:'未提交',returned:'已撤回',queued:'已入队，请核对',delivered:'已送达，请勿重复发送'})[savedQueue.details?.[key]?.[i]]||'送达不确定'
          const row=el('div','task-row')
          row.append(button('corner-down-left',label+' · '+status+' · '+text,()=>{
            if(owner!==chat.id)return
            input.value+=(input.value?'\n':'')+text
            update();personal.keep();d.close();input.focus()
          }))
          section.append(row)
        }
      }
      field.hidden=!busy
      for(const kind of ['steering','followUp']){
        const rows=pending[kind]
        if(!rows.length)continue
        section.append(el('small','',kind==='steering'?'追加指令 · 优先处理':'排队 · 本轮结束后处理'))
        rows.forEach((text,i)=>{
          const row=el('div','task-row')
          const b=button('pencil',text,()=>{edit={kind,i,text};field.value=text;field.focus();queueView()})
          row.append(b)
          for(const [label,glyph,to] of [['上移','arrow-up',i-1],['下移','arrow-down',i+1],['删除','trash-2',null]]){
            const ctrl=button(glyph,'',()=>apply(to==null?'delete':'move',kind,i,to))
            ctrl.ariaLabel=ctrl.dataset.tip=label
            ctrl.disabled=to!=null&&(to<0||to>=rows.length)
            row.append(ctrl)
          }
          section.append(row)
        })
      }
      if(edit&&pending[edit.kind][edit.i]!==edit.text)edit=null
      if(!section.children.length)section.append(el('p','','队列为空。追加指令会在下一次模型调用前优先处理。'))
      footer.replaceChildren()
      if(hasSaved()||pending.steering.length||pending.followUp.length)footer.append(button('trash-2','清空',async()=>{
        if(!await ask('clearMessages',chat.title))return
        try{await call('clearMessages',{id:owner});await recover();d.close()}catch(e){error.textContent=providerError(e)}
      }))
      if(!busy)return
      if(edit)footer.append(button(null,'取消编辑',()=>{edit=null;field.value='';queueView()}),button('check','保存',()=>apply('edit',edit.kind,edit.i)))
      else footer.append(button('corner-down-left','追加指令',()=>apply('add','steering')),button('list-plus','加入队列',()=>apply('add','followUp')))
      footer.lastChild.className='primary'
    }
    queueView=drawQueue
    d.addEventListener('close',()=>{if(!d.open&&queueView===drawQueue)queueView=null})
    d.append(section,field,error,footer);queueView();d.showModal();field.focus()
  }
  function leave(){
    if(chat?.title)localStorage.setItem('position.'+chat.id,feed.scrollHeight-feed.clientHeight-feed.scrollTop<32?'end':String(feed.scrollTop))
    $('.queue-dialog[open]')?.close()
  }
  function enter(running){
    savedQueue={steering:[],followUp:[]}
    recover()
    event({type:'queue',queue:running?.queue||{steering:[],followUp:[]}})
    if(running){
      stream=running.liveText||''
      live=el('div','answer progress-answer')
      if(running.liveId)live.dataset.liveId=running.liveId
      status=el('div','status',features.enabled('runStatus')?'正在生成…':'')
      article.append(live,status);insights.start(true)
      if(stream)output=streamOutput(live,true)
      for(const tool of running.tools)insights.event({type:'tool-progress',tool})
      if(running.retryWait)insights.resumeRetry(running.retryWait)
      for(const e of running.approvals)changeUI.event(e)
    }
    bottom()
  }
  function locate(n){
    revealMessage(n)
    n?.scrollIntoView({block:'center',behavior:document.body.classList.contains('motion')?'smooth':'instant'})
    if(n)motion.reveal(n,3,205)
  }
  function directory(){
    const d=insights.dialog('对话目录','directory-dialog')
    const filter=el('input','')
    filter.placeholder='搜索消息或标签'
    const rows=el('section','panel-stack'),marks=getMarks()
    const entries=Array.from(historyPages.messages(),item=>({...item,preview:historyPages.preview(item)}))
    let saved=false
    function paint(){
      rows.replaceChildren()
      let i=0
      for(const {key:id,version,answer,preview} of entries){
        const label=answer?'回复':'提问'
        i++
        const labelText=Object.entries(marks).filter(([k])=>[version,id].includes(favoritesUI.source(k))).map(([,v])=>favoritesUI.title(v)).join(' · ')
        if(saved&&!labelText||!(preview+' '+labelText).toLowerCase().includes(filter.value.toLowerCase()))continue
        const b=button(labelText?'bookmark':'message-square',preview.slice(0,160),()=>{d.close();locate(historyPages.lookup(id))})
        b.prepend(el('small','',i+' · '+label))
        if(labelText)b.append(el('small','',labelText))
        rows.append(b)
      }
      if(!rows.children.length)rows.append(el('p','','暂无匹配的消息'))
    }
    filter.oninput=paint
    d.append(segments({all:'全部消息',saved:'收藏与标签'},'all',v=>{saved=v==='saved';paint()}),filter,rows)
    paint();d.showModal();filter.focus()
  }
  async function versions(m,n){
    const source=chat
    const position=[...historyPages.messages()].filter(r=>r.answer).findIndex(r=>r.node===n)
    const list=await call('answerVersions',{timestamp:m.timestamp,entryId:m.entryId,position})
    if(chat!==source||!n.isConnected)return
    const d=insights.dialog('回答版本','change-dialog')
    if(list.length<2)d.append(el('p','','重新生成或编辑这条回复后，可在这里对比不同版本。'))
    else{
      const cols=el('section','compare-answers')
      const options=list.map((v,j)=>[j,v.id===source.id?'版本 '+v.number+(v.current?' · 当前':''):'分支 · '+v.title])
      for(let i=0;i<2;i++){
        const col=el('div',''),viewport=el('div','version-viewport')
        const tools=el('div','version-actions'),views=new Map()
        const raw=button('file-text','查看原文',()=>{
          const view=views.get(select.selectedIndex)
          view.source=!view.source
          paint()
        })
        const select=formSelect('回答版本 '+(i+1),options,i)
        const go=button('arrow-up-right','切换到此版本',async()=>{
          const v=list[select.selectedIndex]
          d.close()
          if(chat!==source)return
          if(v.targetVersion){
            const {user,version,targetVersion}=v
            if(!await changeVersion({action:'switch',role:'assistant',user,version,targetVersion},n))return
          }else await openChat(v.id)
          historyPages.ensure(m=>messageIdentity.key(m)===key({...v,role:'assistant'}))
          locate([...article.querySelectorAll('.answer[data-message-key]')].find(n=>n.dataset.messageKey===key({...v,role:'assistant'})))
        })
        function paint(){
          const index=select.selectedIndex,v=list[index]
          // Keep independent DOM state per side and version, including wrap and fold.
          if(!views.has(index))views.set(index,{
            formatted:comparisonAnswer(v.text),raw:el('div','version-source',v.text),source:false
          })
          const view=views.get(index)
          raw.ariaPressed=String(view.source)
          raw.lastChild.textContent=view.source?'查看渲染':'查看原文'
          viewport.replaceChildren(view.source?view.raw:view.formatted)
          viewport.scrollTop=0
          go.disabled=!!v.current
        }
        select.onchange=paint
        paint()
        tools.append(raw,go)
        col.append(select,viewport,tools);cols.append(col)
      }
      d.append(cols)
    }
    d.showModal()
  }
  function actions(bar,m,n){
    const owner=chat.id,text=n.authored??n.innerText
    const id=favoritesUI.version(key(m),text)
    n.dataset.favoriteVersion=id
    const b=button('bookmark','',()=>favoritesUI.save(owner,id,text))
    b.dataset.bookmarkKey=id
    b.ariaPressed=String(favoritesUI.has(getMarks(),id))
    b.ariaLabel='收藏与标签';bar.append(b)
    if(m.role==='assistant'){
      const compare=button('columns-2','',()=>versions(m,n))
      compare.ariaLabel='比较回答版本';bar.append(compare)
    }
  }
  function init(){
    window.addEventListener('pagehide',leave)
    by('directory').onclick=directory;by('task-list').onclick=tasks;by('queue').onclick=queue
    const cite=el('div',''),quote=button('quote','引用',()=>{}),template=button('scroll-text','模板',()=>{})
    const markSelection=button('bookmark','收藏',()=>{})
    cite.append(quote,template,markSelection)
    cite.id='cite-selection';cite.hidden=true
    document.body.append(cite)
    article.addEventListener('mouseup',()=>{
      const selection=window.getSelection(),text=selection.toString().trim()
      if(!text||!article.contains(selection.anchorNode)||!article.contains(selection.focusNode))return
      const r=selection.getRangeAt(0).getBoundingClientRect()
      const owner=chat.id
      const hit=node=>(node.nodeType===1?node:node.parentElement)?.closest('[data-message-key]')
      const source=hit(selection.anchorNode)
      const single=source&&source===hit(selection.focusNode)
      markSelection.hidden=!single
      markSelection.onclick=()=>{
        cite.hidden=true
        if(owner===chat.id&&source?.isConnected)favoritesUI.save(owner,source.dataset.favoriteVersion||source.dataset.messageKey,text,true)
      }
      cite.style.left=Math.max(8,Math.min(innerWidth-254,r.left))+'px'
      cite.style.top=Math.max(8,r.top-42)+'px';cite.hidden=false
      template.onclick=()=>{cite.hidden=true;slashMenu.library(chat.mode,text)}
      quote.onclick=()=>{
        if(owner!==chat.id||!source?.isConnected||!single)return note('请在同一条消息内选取文字')
        cite.hidden=true;attachmentUI.quoteMessage(chat,source.dataset.favoriteVersion||source.dataset.messageKey,text,source.classList.contains('question')?'user':'assistant')
        input.focus()
      }
    })
    document.addEventListener('pointerdown',e=>{if(!cite.contains(e.target))cite.hidden=true})
    feed.addEventListener('scroll',()=>cite.hidden=true)
  }
  return {tasks,taskList,taskEntries,refreshTasks,get state(){return state},get pending(){return pending},prepare,event,init,recover,hasSaved,actions,mark,leave,enter,queue,directory}
})()
