const libraryTools=by('library-tools'),libraryStatus=by('library-status')
let libraryTab,libraryPending=false
const folderName=dir=>dir.split(/[\\/]/).filter(Boolean).pop()||dir
const projectName=dir=>info.library.projectMeta?.[dir]?.title||folderName(dir)
const projectPin=dir=>info.library.projectMeta?.[dir]?.pinnedAt||0
const duration=days=>days?days+' 天':'关闭'

function setupProjectDialog(){
  const dialog=by('project-dialog'),name=by('project-name'),source=by('project-source')
  const create=by('project-create'),error=by('project-error'),path=by('project-path')
  let folder='',suggestion='',pending=false
  function sync(){
    source.disabled=pending
    create.disabled=pending||!folder||!name.value.trim()
  }
  async function pick(action,arg){
    pending=true
    sync()
    error.textContent=''
    dialog.classList.add('picking')
    try{return await call(action,arg)}
    catch(e){error.textContent=e.message.split('Error: ').pop()}
    finally{
      dialog.classList.remove('picking')
      pending=false
      sync()
    }
  }
  by('new-project').onclick=()=>{
    if(!ready||busy||opening)return note('请先结束当前操作')
    name.value=folder=suggestion=error.textContent=''
    path.textContent='选择本地文件夹'
    sync()
    dialog.showModal()
    name.focus()
  }
  by('project-close').onclick=by('project-cancel').onclick=()=>dialog.close()
  name.oninput=sync
  source.onclick=async()=>{
    const selected=await pick('chooseProjectFolder')
    if(!selected)return source.focus()
    if(selected.error){
      error.textContent=selected.error
      folder=''
      path.textContent='选择本地文件夹'
      sync()
      return source.focus()
    }
    folder=selected.folder
    path.textContent=folder
    const next=folderName(folder).slice(0,name.maxLength)
    if(!name.value.trim()||name.value===suggestion)name.value=next
    suggestion=next
    sync()
    create.focus()
  }
  by('project-form').onsubmit=async e=>{
    e.preventDefault()
    if(create.disabled)return
    const added=await pick('createProject',{folder,title:name.value.trim()})
    if(!added)return by('project-cancel').focus()
    dialog.close()
    await openChat(null,chat.mode,added)
    // Creation has already been saved even if the new workspace fails to open.
    if(!ready)await refreshLibrary({createdProject:added})
  }
}
setupProjectDialog()

function sessionAction(c,kind,compact=false){
  const archive=kind==='archive'
  const trigger=button(archive?'archive':'trash-2','',()=>confirmSessionAction(c,kind,trigger,compact))
  trigger.ariaLabel=archive?'归档会话':'删除会话'
  trigger.setAttribute('aria-haspopup','dialog')
  return trigger
}
function confirmSessionAction(c,kind,trigger,compact=false){
  const archive=kind==='archive'
  const run=()=>archive?setArchived(c.id,true):moveToTrash('chat',c.id)
  confirmAction(trigger,kind,archive?'归档':'删除',run,compact?null:c.title)
}
function projectScope(folder){
  const members=info.library.chats.filter(c=>c.folder===folder)
  const archived=members.filter(c=>c.archivedAt).length
  const summary=members.length+' 条会话（含 '+archived+' 条已归档）'
  return {name:projectName(folder),summary,mode:info.mode,ids:members.map(c=>c.id),archived}
}
function confirmAction(trigger,kind,label,run,chatTitle=null,project=null){
  const archive=kind==='archive'
  const parent=trigger.closest('dialog')
  const menu=trigger.closest('#session-menu')
  const managing=parent?.classList.contains('library')
  if(managing&&libraryPending)return
  if(!archive&&(busy||opening))return note('请先结束当前操作')
  const pop=el('div','action-confirm '+kind)
  pop.id='popconfirm'
  pop.popover='auto'
  pop.setAttribute('role','dialog')
  pop.setAttribute('aria-label',trigger.textContent||label+'这条会话？')
  const cancel=button(null,'取消',()=>pop.hidePopover())
  const studioAction=parent?.classList.contains('studio')
  // Ignore the trailing clicks of the gesture that opened the confirmation.
  // A new rapid click restarts the quiet interval, even if Chromium resets detail.
  let blockedUntil=performance.now()+250
  let blockedPress=false
  const accept=button(null,label,e=>{
    if(!pop.matches(':popover-open')||!trigger.isConnected||trigger.closest('[inert]'))return
    if(e.detail&&(blockedPress||e.detail>1||performance.now()<blockedUntil)){
      blockedUntil=performance.now()+250
      return
    }
    pop.hidePopover()
    menu?.hidePopover()
    if(managing)return libraryAction(run)
    if(!studioAction&&!parent?.classList.contains('assistant-editor'))parent?.close()
    run().catch(fail)
  })
  accept.onpointerdown=()=>{blockedPress=performance.now()<blockedUntil}
  accept.classList.add('primary')
  const compact=chatTitle===null
  if(compact){
    pop.classList.add('compact')
    if(project){
      pop.classList.add('project-removal')
      const actions=el('div','compact-actions')
      actions.append(accept,cancel)
      const name=el('strong','',project.name)
      name.dataset.tip=project.name
      const scope=el('div','project-scope')
      scope.id='project-scope'
      scope.append(name,el('div','',project.summary),el('div','',project.keepHistory?
        '当前模式保留历史会话和分支，可在「已移除项目」查看或重新关联。保留磁盘文件。':
        '仅将当前模式的项目和会话移入回收站，保留磁盘文件。'))
      pop.setAttribute('aria-describedby',scope.id)
      pop.append(actions,scope)
    }else pop.append(accept,cancel)
  }else{
    pop.setAttribute('aria-describedby','pop-title pop-hint')
    const title=el('div','',chatTitle)
    title.id='pop-title'
    const hint=el('div','',archive?'可在会话管理的「已归档」中找回。':'删除后可在回收站中还原。')
    hint.id='pop-hint'
    const actions=el('div','pop-actions')
    actions.append(cancel,accept)
    pop.append(icon(archive?'archive':'trash-2'),el('strong','',pop.ariaLabel),title,hint,actions)
  }
  ;(parent||document.body).append(pop)
  const controller=new AbortController()
  const dismiss=()=>{if(pop.matches(':popover-open'))pop.hidePopover()}
  const observer=new MutationObserver(()=>{if(!trigger.isConnected)dismiss()})
  pop.onbeforetoggle=e=>{
    if(e.newState!=='closed')return
    controller.abort()
    observer.disconnect()
    trigger.removeAttribute('aria-expanded')
    trigger.closest('.recent-row')?.classList.remove('confirming')
    pop.inert=true
    pop.removeAttribute('id')
    for(const n of pop.querySelectorAll('[id]')){
      n.classList.add(n.id)
      n.removeAttribute('id')
    }
    queueMicrotask(()=>motion.afterClose(pop,()=>pop.remove()))
  }
  trigger.setAttribute('aria-expanded','true')
  trigger.closest('.recent-row')?.classList.add('confirming')
  pop.showPopover({source:trigger})
  const r=trigger.getBoundingClientRect(),w=pop.offsetWidth,h=pop.offsetHeight
  const x=compact?r.left:r.left+(r.width-w)/2
  const y=project?r.top+(r.height-pop.firstChild.offsetHeight)/2-parseFloat(getComputedStyle(pop).paddingTop)-1:compact?r.top+(r.height-h)/2:r.bottom+8+h<=innerHeight-8?r.bottom+8:r.top-h-8
  pop.style.left=Math.max(8,Math.min(x,innerWidth-w-8))+'px'
  pop.style.top=Math.max(8,Math.min(y,innerHeight-h-8))+'px'
  cancel.focus({preventScroll:true})
  observer.observe(parent||by('history-list'),{childList:true,subtree:true})
  const options={signal:controller.signal,capture:true}
  window.addEventListener('resize',dismiss,options)
  window.addEventListener('blur',dismiss,{signal:controller.signal})
  document.addEventListener('scroll',dismiss,options)
  parent?.addEventListener('close',()=>{if(!parent.open)dismiss()},options)
}
async function setArchived(id,archived){
  await call('archive',{id,archived})
  await refreshLibrary({removing:archived})
}
async function refreshLibrary(change){
  const next=await call('info')
  if(chat&&chat.mode!==next.mode)return
  info=next
  const current=info.library.chats.find(c=>c.id===chat?.id)
  if(current&&chat.title!==current.title){
    chat.title=current.title
    by('title').textContent=current.title
  }
  recent(change)
  navigation.refreshTasks()
  window.piWorkspace?.syncSide()
  if(document.querySelector('.favorite-list'))window.dispatchEvent(new Event('pi-marks'))
  if(modal.open&&modal.classList.contains('library'))renderLibrary()
}
async function selectLinkedMemories(key,restore=false){
  const rows=await call('linkedMemories',{key,restore})
  if(!rows.length)return []
  const d=insights.dialog(restore?'同时恢复记忆':'同时移入记忆回收站','pref-transfer')
  const selected=new Map()
  d.append(el('p','',restore?'仅列出随此会话移入回收站的记忆。冲突项保留在回收站，请在记忆管理中核对。':'默认保留记忆。以下记忆的所有版本均来自本会话，勾选后一起移入回收站。'))
  for(const t of rows){
    const label=el('label',''),check=el('input','')
    check.type='checkbox';check.disabled=t.conflict
    check.onchange=()=>check.checked?selected.set(t.id,{id:t.id,stamp:t.stamp}):selected.delete(t.id)
    label.append(check,el('span','',t.scope+' · '+t.title+(t.conflict?' · 存在冲突':'')))
    d.append(label,settingsDetails('查看正文',el('p','',t.body)))
  }
  d.append(studio.row(button(null,'取消',()=>d.close()),button('check',restore?'确认恢复':'确认移入',()=>d.close('apply'))))
  return new Promise(resolve=>{
    d.addEventListener('close',()=>resolve(d.returnValue==='apply'?[...selected.values()]:null),{once:true})
    d.showModal()
  })
}
async function moveToTrash(kind,key,scope){
  if(busy||opening)throw Error('请先结束当前操作')
  const mode=info.mode
  const memories=kind==='chat'?await selectLinkedMemories(key):[]
  if(!memories||info.mode!==mode||busy||opening)return
  if(kind==='project'?chat?.folder===key:chat?.id===key){
    await openChat(null,chat.mode,info.root)
    if(!ready)throw Error('无法切换到默认工作区')
  }
  await call('remove',{kind,key,memories,keepHistory:scope?.keepHistory===true,expected:scope&&{mode:scope.mode,ids:scope.ids,archived:scope.archived}})
  const regroup=kind==='project'&&(scope?.keepHistory||info.library.projectMeta[key]?.removedAt)
  await refreshLibrary({removing:!regroup,removedProject:kind==='project'&&!regroup?key:null})
}
function manageLibrary(tab){
  chatOrganizer.reset()
  if(!info.mode&&tab==='project')tab='chat'
  const resized=motion.measure(modal)
  const direction=['project','chat','archive','trash']
  const back=modal.classList.contains('library')&&direction.indexOf(tab)<direction.indexOf(libraryTab)
  libraryTab=tab
  modal.classList.remove('managing','chat-search')
  modal.classList.add('library')
  by('heading').textContent=tab==='trash'?'回收站':info.mode?'项目与会话管理':'会话管理'
  by('back').hidden=false
  by('back').onclick=settings
  by('feature-footer').hidden=true
  const filter=by('filter')
  filter.hidden=false
  filter.value=''
  filter.placeholder=!info.mode?'搜索会话或助手':tab==='trash'?'搜索已删除的项目或会话':tab==='archive'?'搜索归档会话或路径':'搜索项目、会话或路径'
  filter.oninput=renderLibrary
  renderLibrary(true)
  if(!modal.open)modal.showModal()
  resized()
  motion.page(back?-1:1)
  if(!libraryTools.contains(document.activeElement))by('back').focus()
}
async function libraryAction(fn){
  if(libraryPending)return
  libraryPending=true
  try{await fn()}
  catch(e){
    await refreshLibrary()
    libraryStatus.textContent=e.message
  }finally{libraryPending=false}
}
async function changeRetention(settings,base=info.library.retentionRules){
  const {stamp,counts}=await call('retention',{settings,base})
  const detail=['会话','项目','助手','长期记忆'].map((name,i)=>name+' '+counts[i]).join(' · ')
  if(counts.some(Boolean)&&!await ask('retention',detail))return false
  await call('retention',{settings,base,confirm:stamp})
  await refreshLibrary()
  return true
}
function retentionDialog(){
  const d=insights.dialog('自动删除时间','pref-transfer')
  const base=info.library.retentionRules,settings=structuredClone(base)
  const choices=[0,1,7,30].map(n=>[String(n),duration(n)])
  const control=(label,obj,key,inherit)=>{
    const select=formSelect(label,inherit?[['',inherit],...choices]:choices,String(obj[key]??''))
    select.onchange=()=>obj[key]=select.value===''?null:Number(select.value)
    return studio.row(el('span','',label),select)
  }
  if(settings.protectedCount){
    const note=el('p','',settings.protectedCount+' 条导入的回收记录已暂停自动删除。手动删除和恢复仍可用。')
    const release=button(null,'按当前规则清理导入记录并在保存时核对',()=>{delete settings.protectedCount;note.remove();release.remove()})
    d.append(note,release)
  }
  if(settings.guards){
    const rows=Object.entries(settings.guards).flatMap(([i,g])=>Object.entries(g).map(([k,v])=>
      ['聊天','查阅','编程'][i]+' · '+({chat:'会话',project:'项目',assistant:'助手',memory:'长期记忆'})[k]+' · '+duration(v)))
    const notice=el('p','','迁移保护优先于以下设置，避免提前清理。'+rows.join('，'))
    const release=button(null,'移除迁移保护并在保存时核对',()=>{delete settings.guards;notice.remove();release.remove()})
    d.append(notice,release)
  }
  d.append(control('通用默认',settings,'general'))
  for(const [i,name] of ['聊天','查阅','编程'].entries())d.append(control(name,settings.modes,i,'跟随通用'))
  const details=settingsDetails('按内容类型单独设置')
  for(const [kind,name] of Object.entries({chat:'会话',project:'项目',assistant:'助手',memory:'长期记忆'}))
    details.querySelector('.details-panel').append(control(name,settings.types,kind,'跟随所属模式'))
  const error=el('small','')
  const apply=button('check','保存',async()=>{
    apply.disabled=true
    try{if(await changeRetention(settings,base))d.close()}
    catch(e){error.textContent=providerError(e)}
    finally{apply.disabled=false}
  })
  d.append(details,el('p','','类型设置优先于模式。助手归聊天模式，全局记忆跟随通用默认。仅清理已移入回收站的内容。'),error,studio.row(button(null,'取消',()=>d.close()),apply))
  d.showModal()
}
function renderLibrary(navigating=false){
  const restoreFocus=libraryTools.querySelector('.library-options')?.contains(document.activeElement)
  const resized=navigating===true?null:motion.measure(modal)
  const slide=motion.selection(libraryTools.querySelector('.library-options'))
  const {folders,chats,trash,retention}=info.library
  const list=by('list'),query=by('filter').value.trim().toLowerCase()
  const match=text=>text.toLowerCase().includes(query)
  const bin=libraryTab==='trash'
  const archived=libraryTab==='archive'
  list.replaceChildren()
  libraryTools.replaceChildren()
  by('organize-tools').replaceChildren()
  const group=el('div','library-options')
  function option(label,active,fn){
    const b=button(null,label,fn)
    b.append(el('i','option-marker'))
    b.setAttribute('aria-pressed',String(active))
    group.append(b)
    return b
  }
  if(bin){
    libraryTools.append(el('span','','自动删除'),group)
    for(const days of [0,1,7,30]){
      const b=option(duration(days),days===retention,()=>libraryAction(async()=>{
        if(days===retention)return
        const settings=structuredClone(info.library.retentionRules)
        settings.modes[info.mode]=days
        await changeRetention(settings)
      }))
      b.dataset.days=days
    }
    const empty=button(null,'清空回收站',()=>libraryAction(async()=>{
      if(!await ask('purge','回收站全部 '+trash.length+' 项（包括搜索结果之外的内容）'))return
      await call('purge',trash.map(t=>t.id))
      await refreshLibrary()
    }))
    empty.disabled=!trash.length
    empty.id='empty-trash'
    libraryTools.append(button('sliders-horizontal','分层设置',retentionDialog),empty)
  }else{
    libraryTools.append(group)
    const count=chats.filter(c=>c.archivedAt).length
    for(const [tab,label] of [['project','项目'],['chat','会话'],['archive','已归档 · '+count]]){
      if(!info.mode&&tab==='project')continue
      option(label,libraryTab===tab,()=>manageLibrary(tab)).dataset.tab=tab
    }
    libraryTools.append(button('trash-2','回收站 · '+trash.length,()=>manageLibrary('trash')))
  }
  bindSlider(group)
  function row(symbol,title,detail){
    const line=el('div','library-row'),text=el('div','library-text',title)
    text.append(el('em','',detail))
    line.append(icon(symbol),text)
    list.append(line)
    return line
  }
  function action(line,symbol,label,fn){
    const b=button(symbol,'',()=>libraryAction(fn))
    b.ariaLabel=label
    line.append(b)
  }
  if(bin){
    for(const t of trash){
      const project=t.kind==='project'
      const title=project?(t.projectMeta?.title||folderName(t.folder))+' · '+t.chats.length+' 条会话':t.chats[0].title
      const detail=info.mode?t.folder:assistantTitle(t.chats[0]?.assistantId)
      if(!match([title,detail,...t.chats.map(c=>c.title)].join(' ')))continue
      const time=t.period?t.deletedAt+t.period*86400000:t.deletedAt
      const date=new Date(time).toLocaleString('zh-CN',{hour12:false})
      const line=row(project?'folder':'message-square',title,(!project&&t.chats[0].archivedAt?'已归档 · ':'')+detail+' · '+date+(t.period?' 到期':' 移入'))
      action(line,'undo-2','还原',async()=>{
        const memories=project?[]:await selectLinkedMemories(t.id,true)
        if(!memories)return
        await call('restore',{id:t.id,memories})
        await refreshLibrary()
      })
      action(line,'trash-2','永久删除',async()=>{
        if(!await ask('purge',title+'\n'+detail))return
        await call('purge',[t.id])
        await refreshLibrary()
      })
    }
  }else if(libraryTab==='project'){
    for(const folder of folders){
      if(!match(projectName(folder)+' '+folder))continue
      const scope=projectScope(folder)
      const {summary}=scope
      const original=info.library.projectMeta?.[folder]?.unlinked
      const line=row('folder',projectName(folder)+' · '+summary,original?'未关联 · '+original:folder)
      if(original)action(line,'link','关联文件夹',()=>call('associate',folder))
      if(folder===info.root)line.append(el('span','default-workspace','默认工作区'))
      else {
        if(!original)action(line,'folder-minus','移除项目并保留会话',async()=>{
          if(await ask('detachProject',scope.name+' · '+summary))await moveToTrash('project',folder,{...scope,keepHistory:true})
        })
        action(line,'trash-2','项目和会话移入回收站',async()=>{
          if(await ask('removeProject',scope.name+'\n'+folder+'\n包含 '+summary))await moveToTrash('project',folder,scope)
        })
      }
    }
  }else{
    const sessions=chats.filter(c=>Boolean(c.archivedAt)===archived)
    if(archived)sessions.sort((a,b)=>b.archivedAt-a.archivedAt)
    const organizer=chatOrganizer.render(sessions,archived,match)
    for(const c of organizer.visible){
      const detail=info.mode?c.folder:assistantTitle(c.assistantId)
      const date=archived?' · '+new Date(c.archivedAt).toLocaleString('zh-CN',{hour12:false})+' 归档':''
      const line=row(modes[c.mode??0][1],c.title,modes[c.mode??0][0]+' · '+detail+date+
        [info.library.chatGroups?.find(g=>g.id===c.chatGroup)?.name,...(c.tags||[]).map(t=>'#'+t)].filter(Boolean).map(t=>' · '+t).join(''))
      organizer.decorate(line,c)
      action(line,'message-square','打开会话',()=>{
        if(busy||opening)throw Error('请先结束当前操作')
        modal.close()
        return openChat(c.id)
      })
      if(archived)action(line,'archive-restore','取消归档',()=>setArchived(c.id,false))
      else line.append(sessionAction(c,'archive'))
      line.append(sessionAction(c,'delete'))
    }
  }
  if(!list.children.length)list.append(el('p','',query?'没有匹配的结果':bin?'回收站为空':archived?'暂无归档会话':'暂无会话'))
  libraryStatus.textContent=bin
    ?'当前模式默认 · '+duration(retention)+'。单独设置的内容按类型清理，具体到期时间见各项。'
    :archived?'归档会话不参与自动清理。取消归档后会重新显示在侧栏和搜索中。'
     :info.mode?'删除后可在回收站还原。磁盘上的项目文件会保留。':'删除后可在回收站还原。'
  resized?.()
  slide(group)
  if(restoreFocus)group.querySelector('[aria-pressed=true]').focus({preventScroll:true})
}
