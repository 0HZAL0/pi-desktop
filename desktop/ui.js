const $=s=>document.querySelector(s), by=id=>document.getElementById(id)
const call=window.pi.call, modal=$('dialog'), feed=by('feed'), article=$('article')
// Reflect interaction state locally. Broad :has() selectors on body used to
// invalidate the whole transcript after an unrelated child-list mutation.
for(const trigger of document.querySelectorAll('button[popovertarget]')){
  const menu=trigger.popoverTargetElement
  menu?.addEventListener('toggle',()=>trigger.toggleAttribute('data-menu-visible',menu.matches(':popover-open')))
}
by('quick-menu').addEventListener('toggle',e=>{
  by('assistant').toggleAttribute('data-quick-visible',e.target.matches('.assistants:popover-open'))
})
{
  let focused
  function focusGroup(){
    const active=document.activeElement
    const next=active?.matches(':focus-visible')?active.closest('.question,.message-actions,.history-heading,#workspace-choice'):null
    if(next===focused)return
    focused?.classList.remove('visible-focus')
    next?.classList.add('visible-focus')
    focused=next
  }
  document.addEventListener('focusin',focusGroup)
  document.addEventListener('focusout',focusGroup)
  document.addEventListener('keydown',focusGroup,true)
  document.addEventListener('pointerdown',focusGroup,true)
}
const plainInput=by('input'),refInput=by('file-refs')
let input=plainInput
function onComposer(type,handler){
  for(const field of [plainInput,refInput])field.addEventListener(type,handler)
}
// Warm only the selected runtime on actual edits. No draft text crosses IPC.
let lastWarmId,lastWarmAt=0
function warmComposer(e){
  if(!e.isTrusted||!ready||!model||busy||opening||!chat)return
  const now=performance.now()
  if(lastWarmId===chat.id&&now-lastWarmAt<15000)return
  lastWarmId=chat.id;lastWarmAt=now
  void call('warmSession',chat.id).catch(()=>{})
}
onComposer('pointerdown',warmComposer)
onComposer('input',warmComposer)
const modes=[['聊天','message-circle','对话，可按需读取已引用的附件'],['查阅','book-open','可读取和搜索本机文件'],['编程','square-terminal','可读写文件、运行命令，权限不限于项目目录']]
const modeSwitch=by('mode'),modeButtons=Array.from(modeSwitch.querySelectorAll('button'))
let info,chat,models=[],model,ready=false,busy=false,files=[],live,output,status,stream='',opening=false
let hold,submitting=false,latestPoint,pausedPoint,continuing=false
const el=(name,cls,text)=>{const n=document.createElement(name);n.className=cls;n.textContent=text||'';return n}
const iconTemplates=new Map()
function icon(name){
  let template=iconTemplates.get(name)
  if(!template){
    template=lucide.createElement(lucide.icons[name.split('-').map(w=>w[0].toUpperCase()+w.slice(1)).join('')])
    iconTemplates.set(name,template)
  }
  return template.cloneNode(true)
}
function button(name,text,fn){
  const b=el('button','')
  if(name==='trash-2'&&!text)b.ariaLabel='删除会话'
  if(name)b.append(icon(name))
  if(text)b.append(el('span','',text))
  b.onclick=fn
  return b
}
function note(t=''){
  const notice=by('notice')
  if(t instanceof Node)notice.replaceChildren(t)
  else notice.textContent=t
}
function fail(e){note(e.message||e)}
window.onunhandledrejection=e=>fail(e.reason)
lucide.createIcons()
function alignInsets(scale,root=document.documentElement){
  const snap=value=>Math.round(value*scale)/scale
  // Use the same whole-pixel inset for each edge, including fractional display scales.
  root.style.setProperty('--action-pad',snap(2)+'px')
  root.style.setProperty('--slider-pad',snap(3)+'px')
  root.style.setProperty('--rail-pad',snap(5)+'px')
  root.style.setProperty('--menu-pad',snap(6)+'px')
  root.style.setProperty('--divider-height',snap(1)+'px')
  // Snap the right edge from the same origin as the avatar's left edge.
  root.style.setProperty('--rail-end',(snap(9)-snap(5))+'px')
}
watchPixelRatio(alignInsets)
bindDraftEditor(plainInput)
const attachmentUI=createAttachments()
const assistantUI=createAssistantPicker()
function showComputerProgress(progress){
  const row=by('cu-progress')
  row.hidden=!progress
  computerUI.activity(progress)
  if(!progress)return
  by('cu-pause').hidden=!!progress.paused
  const resume=by('cu-continue')
  resume.hidden=!progress.paused
  resume.disabled=!progress.pauseToken
  resume.onclick=async()=>{
    resume.disabled=true
    try{await call('cuResume',progress.pauseToken)}catch(e){resume.disabled=false;fail(e)}
  }
  const labels={observe:'正在观察',background:'正在后台操作',foreground:'正在操作',thinking:'正在思考',waiting:'等待你完成操作',assist:'需要你协助',paused:'已暂停'}
  row.querySelector('span').textContent=[labels[progress.activity]||'正在操作电脑',progress.app,progress.batchStep,progress.pauseReason].filter(Boolean).join(' · ')
  row.querySelector('span').title=row.querySelector('span').textContent
}
by('cu-stop').onclick=()=>call('abort').catch(fail)
by('cu-pause').onclick=()=>call('cuPause').catch(fail)
function update(){
  composerPrediction.sync()
  window.piWorkspace?.syncSide()
  if(!busy&&!by('cu-progress').hidden)showComputerProgress(null)
  article.classList.toggle('actions-locked',busy||!ready||!!chat?.unlinked)
  article.classList.toggle('generating',busy)
  const hasNotes=!!window.piAsk?.pending().length
  const resume=pausedPoint&&!hasNotes&&!busy&&!input.value&&!files.length&&!slashMenu.tags.length
  for(const b of document.querySelectorAll('.continue-task'))
    b.disabled=busy||submitting||continuing||!!chat?.unlinked||(!ready&&!b.hasAttribute('data-reconnect'))
  by('send').disabled=!busy&&(!ready||submitting||continuing||chat?.unlinked||(!resume&&!hasNotes&&!input.value.trim()&&!files.length&&!slashMenu.optional))
  const stopping=busy&&slashMenu.mode()!=='btw'
  if(!busy)window.inlineQueue?.render()
  const glyph=stopping?'square':resume?'play':'arrow-up'
  if(by('send').dataset.glyph!==glyph){
    by('send').dataset.glyph=glyph
    by('send').replaceChildren(icon(glyph))
  }
  by('send').ariaLabel=stopping?(by('cu-progress').hidden?'停止生成 Esc':'停止生成'):resume?'继续上次任务':features.enabled('enter')?'发送 Enter':'发送 Ctrl + Enter'
  by('add').disabled=!ready||submitting
  by('attachments').inert=by('slash-tags').inert=submitting
  by('draft-quotes').inert=submitting||opening||!ready
  by('attachment-count').disabled=submitting
  by('workspace-row').inert=!ready||busy
  if(!ready||busy)workspaceMenu.hidePopover()
  if(!ready)by('changes-menu').hidePopover()
  input.readOnly=submitting||opening
  by('assistant').disabled=submitting||(!ready&&!assistantUI.switching)
  by('model').disabled=!ready||busy||!!chat?.unlinked
  by('effort').disabled=!ready||busy||by('effort').hidden
  if(!ready||busy)endQuickPick()
  if(by('effort').disabled&&$('#effort-menu:popover-open'))by('effort-menu').hidePopover()
  if(by('model').disabled&&$('#model-menu:popover-open'))by('model-menu').hidePopover()
  if($('#permission-menu:popover-open'))changeUI.updateMenu()
  by('queue').hidden=!busy&&!navigation.hasSaved()
  for(const button of modeButtons)button.disabled=!ready||submitting&&!mayLeaveQueue()
}
function dialog(title,rows,placeholder=''){
  window.preferencesUI?.close()
  const resized=motion.measure(modal)
  const dynamic=typeof rows==='function'
  by('back').hidden=by('feature-footer').hidden=true
  modal.classList.remove('managing','library')
  by('assistant-scope').hidden=true
  modal.classList.toggle('chat-search',dynamic)
  by('heading').textContent=title
  const q=by('filter'),list=by('list')
  q.hidden=!placeholder;q.value='';q.placeholder=placeholder
  let timer,revision=0
  q.onkeydown=dynamic?e=>{
    if(!modal.classList.contains('chat-search')||e.isComposing||e.keyCode===229||!['ArrowDown','ArrowUp','Enter'].includes(e.key))return
    const buttons=[...list.querySelectorAll('.row button')]
    if(!buttons.length)return
    e.preventDefault()
    const index=Math.max(0,buttons.findIndex(b=>b.ariaCurrent==='true'))
    if(e.key==='Enter')return buttons[index].openResult()
    buttons[index].removeAttribute('aria-current')
    const next=buttons[(index+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]
    next.click();next.scrollIntoView({block:'nearest'})
  }:null
  function render(){
    clearTimeout(timer)
    const token=++revision
    list.replaceChildren()
    const query=q.value.trim()
    list.scrollTop=0
    if(dynamic){
      chatFinder.reset()
      if(!query)return
      const update=rows(query,list)
      const current=()=>modal.open&&q.oninput===filterRows&&token===revision
      timer=setTimeout(async()=>{
        if(!current())return
        try{
          const hits=await call('findChats',update.request)
          if(current()){
            const finish=motion.measure(modal)
            update(hits)
            finish()
          }
        }catch{if(current())update(null)}
      },120)
      return
    }
    for(const item of rows){
      if(typeof item==='function'){item(list);continue}
      const [ico,label,desc,fn]=item
      const row=el('div','row')
      const b=button(ico,label,()=>{if(![manageBrowserSettings,manageAccount,managePortable,manageFeatures,manageUpdates,manageProviders,manageSystemPrompts,projectSettings,trashSettings,configBackup,chatBackup,pluginStore.open].includes(fn))modal.close();fn()})
      if(desc)b.lastChild.append(el('em','',desc))
      if(fn===manageAccount)b.querySelector('em').id='account-summary'
      if(fn===manageUpdates)b.querySelector('em').id='update-summary'
      row.append(b)
      list.append(row)
    }
    if(!list.children.length)list.append(el('p','','暂无结果'))
  }
  function filterRows(){
    const finish=motion.measure(modal)
    render()
    finish()
  }
  q.oninput=filterRows
  render()
  resized()
  if(modal.open){motion.page(-1);by('close').focus()}
  else modal.showModal()
  if(placeholder)q.focus()
}
by('close').onclick=()=>modal.requestClose()
modal.onclick=e=>{if(e.target===modal){
 const r=modal.getBoundingClientRect()
 if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.requestClose()
}}
function projectShown(folder){
  const mask=info.library.visibility?.[folder]
  return mask==null||!!(mask&info.mode)
}
function visibleChats(){
  return info.library.chats.filter(c=>!c.archivedAt&&projectShown(c.folder)&&(info.mode===0&&assistantHistory.view!=='current'||assistantUI.matches(c)))
}
async function toggleSessionPin(c){
  await call('pin',{id:c.id,pinned:!c.pinnedAt})
  await refreshLibrary({pinId:c.id})
  for(const glyph of document.querySelectorAll(`:is(#recent,#project-groups) [data-chat-id="${CSS.escape(c.id)}"] .pin-action svg`)){
    motion.reveal(glyph,3,155)
  }
}
// Rows keep their event handlers, focus and animations when the library is
// refreshed. Placeholders use the real row height at all three densities.
function reconcileList(list,items){
  const keep=new Set(items)
  for(const n of Array.from(list.children))if(!keep.has(n)){
    rowObserver.unobserve(n)
    for(const r of n.querySelectorAll('.recent-row'))rowObserver.unobserve(r)
    n.remove()
  }
  let cursor=list.firstElementChild
  for(const n of items){
    if(n===cursor)cursor=cursor.nextElementSibling
    else list.insertBefore(n,cursor)
  }
}
const rowObserver=new IntersectionObserver(entries=>{
  for(const {target:row,isIntersecting} of entries){
    if(!row.isConnected){rowObserver.unobserve(row);continue}
    if(isIntersecting)fillSession(row)
    else if(row.filled&&row.dataset.chatId!==chat?.id&&!row.matches(':focus-within,.menu-open,[hidden]')&&!row.querySelector('[aria-expanded=true]'))deferSession(row)
  }
},{root:by('history-list'),rootMargin:'400px 0px'})
function sessionRows(list,count){
  const existing=new Map()
  for(const n of list.children)if(n.session&&!n.hidden)existing.set(n.dataset.chatId,n)
  let index=0
  return (c,depth=0)=>{
    const lazy=count>96&&index++>=24
    const row=existing.get(c.id)
    if(!row||row.depth!==depth||row.lazy!==lazy)return sessionRow(c,depth,lazy)
    row.session=c
    if(row.filled)updateSession(row)
    else if(c.id===chat?.id)fillSession(row)
    else if(row.firstChild.textContent!==c.title)row.firstChild.textContent=c.title
    return row
  }
}
function drawSessions(list,chats){
  const rowFor=sessionRows(list,chats.length)
  reconcileList(list,chats.map(c=>rowFor(c)))
}
function sessionRow(c,depth=0,lazy=false){
  const row=el('div','recent-row')
  row.dataset.chatId=c.id
  row.session=c;row.depth=depth;row.lazy=lazy
  const b=button(null,'',()=>openChat(row.dataset.chatId))
  b.setAttribute('aria-haspopup','menu')
  row.append(b)
  if(depth)row.style.marginInlineStart=Math.min(depth,5)*10+'px'
  row.oncontextmenu=e=>showSidebarMenu(e,row,{session:row.session})
  if(lazy){
    rowObserver.observe(row)
    b.onfocus=()=>fillSession(row)
  }
  if(lazy&&chat?.id!==c.id)deferSession(row)
  else fillSession(row)
  return row
}
function deferSession(row){
  row.filled=false
  while(row.childElementCount>1)row.lastChild.remove()
  row.firstChild.textContent=row.session.title
  row.firstChild.classList.remove('selected')
}
function fillSession(row){
  if(row.filled)return
  row.filled=true
  const b=row.firstChild
  b.replaceChildren()
  const label=el('span','session-name')
  label.append(el('span',''))
  if(row.depth)b.append(icon('corner-down-right'))
  b.append(label)
  const archive=sessionAction(row.session,'archive',true)
  archive.className='archive-action'
  const pin=button(null,'',()=>toggleSessionPin(row.session))
  pin.className='pin-action'
  row.append(pin,archive)
  updateSession(row)
}
function updateSession(row){
  const c=row.session,b=row.firstChild,pin=b.nextElementSibling
  const label=b.querySelector('.session-name>span')
  if(label.textContent!==c.title)label.textContent=c.title
  const selected=chat?.id===c.id,draft=!selected&&!!personal.load(c)
  if(draft!==!!b.dataset.draft){
    if(draft)b.dataset.draft='草稿'
    else delete b.dataset.draft
  }
  b.classList.toggle('selected',selected)
  const tip=c.pinnedAt&&c.folder!==info.root?projectName(c.folder)+' · '+c.title:c.title
  if(b.dataset.tip!==tip)b.dataset.tip=tip
  const name=c.pinnedAt?'取消置顶':'置顶'
  if(pin.ariaLabel!==name){
    pin.ariaLabel=name
    pin.replaceChildren(icon(c.pinnedAt?'pin-off':'pin'))
  }
  navigation.mark(row)
}
function projectGroup(folder,chats,existing){
  const m=info.library.projectMeta?.[folder]
  const key=JSON.stringify([projectName(folder),!!projectPin(folder),m?.unlinked])
  if(existing?.projectKey===key&&!existing.hidden&&existing.lastChild.hidden===(m?.folded===true)){
    const list=existing.lastChild
    if(chats.length)drawSessions(list,chats)
    else if(!list.querySelector('.project-empty'))reconcileList(list,[el('div','project-empty','暂无会话')])
    return existing
  }
  const group=el('div','project-group')
  group.projectKey=key
  const header=el('div','project-row')
  const list=el('div','project-sessions')
  list.dataset.folder=folder
  list.hidden=info.library.projectMeta?.[folder]?.folded===true
  const folderIcon=()=>list.hidden?'folder':'folder-open'
  const original=info.library.projectMeta?.[folder]?.unlinked
  const toggle=button(folderIcon(),projectName(folder)+(original?' · 未关联':''),async()=>{
    group.classList.add('expanding')
    list.hidden=!list.hidden
    list.inert=list.hidden
    toggle.firstElementChild.replaceWith(icon(folderIcon()))
    toggle.ariaExpanded=String(!list.hidden)
    const meta=info.library.projectMeta??={}
    meta[folder]={...meta[folder],folded:list.hidden}
    try{await call('foldProject',{folder,folded:list.hidden})}
    catch(e){await refreshLibrary();fail(e)}
  })
  toggle.className='project-toggle'
  header.oncontextmenu=e=>showSidebarMenu(e,toggle,{folder})
  toggle.dataset.tip=original?'未关联 · '+original:folder
  if(projectPin(folder))toggle.append(icon('pin'))
  toggle.ariaExpanded=String(!list.hidden)
  if(chats.length)drawSessions(list,chats)
  else list.append(el('div','project-empty','暂无会话'))
  const add=button(original?'link':'plus','',()=>original?call('associate',folder).catch(fail):openChat(null,chat?.mode,folder))
  add.className='project-new'
  add.ariaLabel=original?'关联文件夹':'在此项目中新建会话'
  header.append(toggle,add)
  group.append(header,list)
  return group
}
const historyToggles=Array.from(document.querySelectorAll('.history-toggle'))
function foldKey(region){
  return 'sidebar.fold.'+(info?.mode??0)+'.'+region.id
}
function syncHistoryFolds(){
  for(const toggle of historyToggles){
    const region=by(toggle.getAttribute('aria-controls'))
    const folded=localStorage.getItem(foldKey(region))==='1'
    region.inert=folded
    toggle.ariaExpanded=String(!folded)
  }
}
for(const toggle of historyToggles){
  toggle.onclick=()=>{
    const region=by(toggle.getAttribute('aria-controls'))
    localStorage.setItem(foldKey(region),region.inert?'0':'1')
    syncHistoryFolds()
  }
}
window.addEventListener('storage',e=>{
  if(e.key?.startsWith('sidebar.fold.'))syncHistoryFolds()
})
function hideSidebarItems(targets){
  // Start all copies in the same frame, including bulk project archives.
  for(const target of targets){
    target.classList.add('session-motion')
    target.inert=target.hidden=true
  }
  for(const target of targets){
    const remove=()=>{
      if(!target.hidden)return
      if(target===by('pinned-group'))reconcileList(by('pinned'),[])
      else{
        const parent=target.parentElement
        rowObserver.unobserve(target)
        for(const row of target.querySelectorAll('.recent-row'))rowObserver.unobserve(row)
        target.remove()
        if(parent===by('project-groups')&&!parent.childElementCount)parent.hidden=true
      }
    }
    const exit=target.getAnimations().find(a=>a.transitionProperty==='display')
    if(exit)exit.finished.then(remove,remove)
    else remove()
  }
}
function insertSession(c){
  const project=Array.from(document.querySelectorAll('.project-sessions')).find(list=>list.dataset.folder===c.folder)
  for(const list of [by('recent'),project]){
    if(!list)continue
    const empty=list.querySelector('.project-empty')
    const row=sessionRow(c)
    const visible=!list.closest('[hidden],[inert]')
    if(visible)row.classList.add('session-motion')
    list.prepend(row)
    if(empty&&visible)hideSidebarItems([empty])
    else empty?.remove()
  }
}
function dismissSidebarItems(chats,removedProject){
  const remaining=new Set(chats.map(c=>c.id))
  const targets=new Set(),projects=new Set()
  // A removed project owns its whole subtree. Do not animate its rows twice
  // or insert an empty-project placeholder during the exit.
  const removed=removedProject && Array.from(by('project-groups').children)
    .find(group=>group.querySelector('.project-sessions')?.dataset.folder===removedProject)
  if(removed)targets.add(removed)
  const hidePins=!chats.some(c=>c.pinnedAt)
  for(const row of by('history-list').querySelectorAll('.recent-row:not([hidden])')){
    if(remaining.has(row.dataset.chatId)||removed?.contains(row))continue
    const list=row.parentElement
    targets.add(list===by('pinned')&&hidePins?by('pinned-group'):row)
    if(list.classList.contains('project-sessions'))projects.add(list)
  }
  if(!targets.size)return false
  hideSidebarItems(targets)
  for(const list of projects){
    if(!list.querySelector('.recent-row:not([hidden])')){
      list.append(el('div','project-empty session-motion','暂无会话'))
    }
  }
  return true
}
function renderPinned(pinned,pinId){
  const group=by('pinned-group'),list=by('pinned')
  const index=pinId?pinned.findIndex(c=>c.id===pinId):-1
  const row=pinId&&Array.from(list.children).find(r=>r.dataset.chatId===pinId)
  if(!row&&index<0){
    group.classList.remove('session-motion')
    group.inert=group.hidden=!pinned.length
    drawSessions(list,pinned)
    return
  }
  // The first and last shortcut include the heading, even when the list is folded.
  const whole=group.hidden||!pinned.length
  const target=whole?group:row||sessionRow(pinned[index])
  if(index<0)return hideSidebarItems([target])
  target.classList.add('session-motion')
  if(whole)drawSessions(list,pinned)
  else if(list.children[index]!==target)list.insertBefore(target,list.children[index]||null)
  target.inert=target.hidden=false
}
let reviewSource
by('open-folder').onclick=()=>by('new-project').click()
const workspaceMenu=by('workspace-menu')
function canChooseWorkspace(){
  return ready&&!busy&&!opening&&chat.mode&&!chat.title
}
function setupWorkspaceMenu(){
  const menu=workspaceMenu,name=by('workspace-name'),copy=by('workspace-copy')
  const details=by('workspace-details'),picker=by('workspace-picker'),projects=by('workspace-projects')
  const path=menu.querySelector('.workspace-path')
  let copyTimer,revision=0
  function copied(done){
    clearTimeout(copyTimer)
    copy.classList.toggle('done',done)
    copy.ariaLabel=done?'已复制路径':'复制路径'
    copy.replaceChildren(icon(done?'check':'copy'))
    if(done)copyTimer=setTimeout(()=>copied(false),1400)
  }
  function showProjects(){
    const owner=chat
    menu.ariaLabel='选择工作区'
    details.hidden=true
    picker.hidden=false
    projects.replaceChildren()
    for(const folder of info.library.folders){
      if(folder===info.root||!projectShown(folder)||info.library.projectMeta[folder]?.unlinked)continue
      const pick=button('folder',projectName(folder),()=>{
        if(chat!==owner||!canChooseWorkspace())return
        if(folder===owner.folder)return menu.hidePopover()
        openChat(null,owner.mode,folder)
      })
      pick.lastChild.append(el('em','',folder))
      pick.ariaPressed=String(folder===owner.folder)
      if(folder===owner.folder)pick.append(icon('check'))
      projects.append(pick)
    }
    return projects.querySelector('[aria-pressed=true]')||picker.querySelector('button')
  }
  menu.onbeforetoggle=e=>{
    revision++
    if(e.newState!=='open')return clearTimeout(copyTimer)
    if(!canChooseWorkspace())return e.preventDefault()
    copied(false)
    menu.scrollTop=0
    menu.ariaLabel='当前工作目录'
    path.textContent=chat.folder
    details.hidden=false
    picker.hidden=true
    const target=chat.folder===info.root?showProjects():copy
    menu.querySelector('[autofocus]')?.removeAttribute('autofocus')
    target.autofocus=name.matches(':focus-visible')
  }
  by('workspace-switch').onclick=()=>{
    const finish=motion.measure(menu)
    const current=showProjects()
    finish()
    current.focus()
  }
  copy.onclick=async()=>{
    const token=++revision
    try{
      await call('copy',path.textContent)
      if(token===revision&&!details.hidden)copied(true)
    }catch{
      if(token!==revision||details.hidden)return
      getSelection().selectAllChildren(path)
      note('已选中路径，按 Ctrl+C 复制')
    }
  }
  name.onkeydown=e=>{
    if(!['ArrowDown','ArrowUp'].includes(e.key)||!canChooseWorkspace())return
    e.preventDefault()
    menu.showPopover({source:name})
    const page=details.hidden?picker:details
    const first=page.querySelector('[aria-pressed=true]')||page.querySelector('button')
    first.focus()
  }
  menu.onkeydown=e=>{
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
    e.preventDefault()
    const rows=[...(details.hidden?picker:details).querySelectorAll('button')]
    const next=rows.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)
    rows[e.key==='Home'?0:e.key==='End'?rows.length-1:(next+rows.length)%rows.length].focus()
  }
  document.addEventListener('focusin',e=>{
    if(menu.matches(':popover-open')&&e.target!==name&&!menu.contains(e.target))menu.hidePopover()
  })
}
setupWorkspaceMenu()
by('workspace-browse').onclick=()=>{
  workspaceMenu.hidePopover()
  by('new-project').click()
}
by('workspace-leave').onclick=()=>{
  if(!canChooseWorkspace()||chat.folder===info.root)return
  // Switch the actual Pi process and draft key, leaving the saved project preference intact.
  return openChat(null,chat.mode,info.root,false,false)
}
by('workspace-code').onclick=async()=>{
  if(!canChooseWorkspace()||chat.mode!==2||!reviewSource)return
  const id=chat.id,b=by('workspace-code')
  b.disabled=true
  try{
    const folder=await call('linkReviewFolder',reviewSource.folder)
    if(folder&&chat.id===id)await openChat(null,2,folder)
  }catch(e){fail(e)}finally{b.disabled=false}
}
function refreshProjectContext(){
  by('open-folder').hidden=!info.mode||info.library.folders.some(f=>f!==info.root&&projectShown(f))
  const row=by('workspace-row'),name=by('workspace-name'),open=by('workspace-code')
  row.hidden=!chat?.mode||!!chat.title
  if(row.hidden){
    workspaceMenu.hidePopover()
    return
  }
  const title=chat.folder===info.root?'未关联项目':projectName(chat.folder)+(chat.unlinked?' · 待关联':'')
  name.replaceChildren(icon('folder'),el('span','',title),icon('chevron-down'))
  name.ariaDescription=chat.folder===info.root?'选择工作区':'查看当前工作目录'
  by('workspace-leave').hidden=chat.folder===info.root||!!chat.unlinked
  open.hidden=chat.mode!==2||!reviewSource||reviewSource.folder===chat.folder
  if(!open.hidden){
    open.replaceChildren(icon('folder-open'),el('span','','在编程中打开 '+reviewSource.name))
    open.dataset.tip=reviewSource.folder
  }
}
function recent(change){
  by('session-menu')?.hidePopover()
  refreshProjectContext()
  syncHistoryFolds()
  by('unarchive').hidden=!info.library.chats.some(c=>c.id===chat?.id&&c.archivedAt)
  const chats=visibleChats()
  const grouped=info.mode===0&&assistantHistory.view==='grouped'
  const animate=!grouped&&(info.mode!==0||!chats.some(c=>c.parentChat))&&change && document.body.matches('.motion:not(.collapsed)') && !by('history-list').hidden && !modal.open
  if(animate && change.createdId && chats[0]?.id===change.createdId){
    by('history-list').querySelectorAll('.recent-row>.selected').forEach(button=>button.classList.remove('selected'))
    return insertSession(chats[0])
  }
  if(animate && change.removing && dismissSidebarItems(chats,change.removedProject))return
  const pinned=chats.filter(c=>c.pinnedAt).sort((a,b)=>b.pinnedAt-a.pinnedAt)
  renderPinned(pinned,animate?change.pinId:null)
  by('new-project').parentElement.hidden=by('projects-fold').hidden=info.mode===0
  by('new-recent').ariaLabel=info.mode===0?'新建会话':'新建会话（不关联项目）'
  const groups=by('project-groups')
  const folders=info.library.folders.filter(folder=>folder!==info.root&&projectShown(folder)).sort((a,b)=>projectPin(b)-projectPin(a))
  const sessions=Map.groupBy(chats,c=>c.folder)
  groups.hidden=!folders.length
  const removed=folders.filter(f=>info.library.projectMeta[f]?.removedAt)
  const active=folders.filter(f=>!info.library.projectMeta[f]?.removedAt)
  const existing=new Map(Array.from(groups.children,g=>[g.lastElementChild?.dataset.folder,g]))
  const groupFor=folder=>projectGroup(folder,sessions.get(folder)||[],existing.get(folder))
  const items=active.map(groupFor)
  const added=items[active.indexOf(change?.createdProject)]
  if(removed.length){
    const heading=el('div','assistant-group-title','已移除项目 · '+removed.length)
    items.push(heading,...removed.map(groupFor))
  }
  const reveal=added&&!by('projects-fold').inert
  if(reveal&&animate)added.classList.add('session-motion')
  reconcileList(groups,items)
  assistantHistory.render(chats)
  if(reveal)added.querySelector('.project-toggle').scrollIntoView({block:'nearest'})
}
by('unarchive').onclick=()=>setArchived(chat.id,false)
function showModel(direction=0){
  if(files.length)attachments()
  insights.refresh()
  updatePlaceholder()
  motion.rollLabel(by('model'),model?.name||model?.id||'选择模型',direction)
  by('model').dataset.tip=model?.group||'选择模型'
  showEffort()
}
function showEffort(){
  const levels=uxRules.effortLevels(model)
  const trigger=by('effort')
  if(wheelPick?.trigger===trigger)closeWheelPick()
  if(hold?.trigger===trigger)endQuickPick()
  if($('#effort-menu:popover-open'))by('effort-menu').hidePopover()
  trigger.hidden=!levels.some(l=>l!=='off')
  trigger.disabled=trigger.hidden||!ready||busy
  if(trigger.hidden){
    trigger.replaceChildren()
    delete trigger.dataset.tip
    by('effort-track').replaceChildren()
    return
  }
  const labels=Object.fromEntries(Object.entries(effortLabels()).reverse().filter(([key])=>levels.includes(key)))
  const value=levels.includes(model.thinkingLevel)?model.thinkingLevel:levels[0]
  trigger.replaceChildren(el('span','',labels[value]))
  trigger.dataset.tip='思考强度 · '+labels[value]
  const track=segments(labels,value,async (level,direction)=>{
    if(level===model.thinkingLevel)return
    const focused=track.contains(document.activeElement)?document.activeElement:null
    track.inert=true
    const current=model
    try{
      const result=await call('effort',{...current,level})
      if(model!==current)return
      model=result
      motion.rollLabel(trigger,labels[result.thinkingLevel],direction)
      trigger.dataset.tip='思考强度 · '+labels[result.thinkingLevel]
      if(result.thinkingLevel!==level){closeWheelPick();showEffort()}
    }catch(e){if(model===current){closeWheelPick();showEffort();fail(e)}}
    finally{
      track.inert=false
      if(focused&&document.activeElement===document.body&&track.closest(':popover-open'))focused.focus({preventScroll:true})
    }
  },'vertical')
  by('effort-track').replaceChildren(track)
}
function active(title){
  document.body.classList.toggle('active',!!title)
  by('title').textContent=title||''
  refreshProjectContext()
  updatePlaceholder()
}
function updatePlaceholder(){
  const name=assistantUI.current()?.name||assistantName(model)
  plainInput.placeholder=slashMenu.placeholder||(chat.title?(name?'回复 '+name+'…':'回复…'):
    assistantUI.current()?'发消息给'+name+'…':['今天想聊些什么？','想了解这个项目的哪些内容？','描述你想实现的功能…'][chat.mode])
}
let pendingReload,providersChanged=false
// Keep the preparation timer independent of attachment, model and migration notices.
const sessionStatus=(()=>{
  const host=by('session-status')
  let timer
  function show(text,retry){
    const row=el('div','session-motion'),line=el('div','session-line')
    line.append(el('span','session-reason',text))
    if(retry)line.append(button('rotate-ccw','重试',()=>{
      if(!row.inert&&!opening&&!submitting)retry()
    }))
    row.append(line)
    host.replaceChildren(row)
  }
  function clear(){
    clearTimeout(timer)
    timer=null
    const row=host.firstChild
    if(!row||row.hidden)return
    row.inert=row.hidden=true
    motion.afterClose(row,()=>row.remove())
  }
  function start(){
    // Startup and its first open share a single one-second threshold.
    if(timer!=null)return
    clear()
    timer=setTimeout(()=>{
      if(features.enabled('runStatus')&&!assistantUI.superseded())show('正在准备会话…')
    },1000)
  }
  function failed(error,retry){
    clear()
    const reason=String(error?.message||error).replace(/^Error invoking remote method '[^']+':\s*/,'').replace(/^Error:\s*/,'')
    show('会话准备失败 · '+reason,retry)
  }
  return {start,clear,failed,get preparing(){return timer!=null}}
})()
function syncHistory(){
  if(busy||opening)return
  if(providersChanged){
    providersChanged=false
    return openChat(chat?.title?chat.id:null,chat?.mode,chat?.folder,true,false,{refreshDraft:chat?.id})
  }
  if(!pendingReload)return
  const id=pendingReload
  pendingReload=null
  if(chat?.id===id)return openChat(id,0,info.root,true,false)
}
const pendingSubmissions=new Map()
function mayLeaveQueue(){
  return pendingSubmissions.has(chat?.id)&&navigation.state.tasks.some(t=>t.id===chat.id&&t.queueId&&t.owned)
}
async function openChat(id=null,mode=0,folder=info.root,keep=false,remember=true,slot){
  if(!assistantUI.switching)closeWheelPick()
  const leaveQueue=submitting&&mayLeaveQueue()
  if((submitting&&!leaveQueue)||opening||insights.working)return note('请等待当前操作完成')
  const dest=id||slot?.id
  if(dest&&pendingSubmissions.has(dest))return note('该会话仍在等待发送，可在运行中心取消排队')
  if(!dest&&[...pendingSubmissions.values()].some(s=>!s.saved&&s.mode===mode))
    return note('该模式的新会话仍在等待发送，请先打开已有会话或在运行中心取消排队')
  if(confirmation.open&&!(keep&&!remember))return
  if(chat&&!chat.title&&dest!==chat.id&&slot?.refreshDraft!==chat.id&&!leaveQueue){
    const owner=chat,edits=window.piWorkspace?.pendingEdits(owner.id)
    if(edits&&(!await ask('discardTempWorkspace',edits)||owner!==chat||opening||submitting))return
  }
  composerPrediction.leave()
  let lastMessage
  slashMenu.close()
  personal.keep()
  const leaving=leaveQueue?pendingSubmissions.get(chat.id):null
  let releaseSwitch
  if(leaving)leaving.switching=new Promise(resolve=>{releaseSwitch=resolve})
  navigation.leave()
  if(!id)modeSwitch.style.setProperty('--index',mode)
  ready=false;opening=true;note();sessionStatus.start();update()
  try{
    await window.piAsk?.exit()
    const result=await call('open',{id,mode,folder,remember,refreshDraft:slot?.refreshDraft,navigate:!!slot?.navigate,resume:slot?.id,slotFolder:slot?.folder,assistantId:slot?.assistantId})
    sessionStatus.clear()
    if(assistantUI.superseded())return
    const changedAssistant=chat?.mode===0&&result.chat.mode===0&&(chat.assistantId||'')!==(result.chat.assistantId||'')
    const newBranch=result.chat.parentChat && chat?.mode===result.chat.mode && !changedAssistant &&
      !info.library.chats.some(c=>c.id===result.chat.id)
    const newProject=!id && chat?.mode===result.chat.mode && !info.library.folders.includes(result.chat.folder)
    note()
    const retain=keep&&uxRules.sameContext(chat,result.chat)&&(chat.id===result.chat.id||!chat.title&&!result.chat.title)
    if(chat?.mode===1&&result.chat.mode===2)reviewSource=chat.folder!==info.root&&!chat.unlinked?{folder:chat.folder,name:projectName(chat.folder)}:null
    if(result.chat.mode===2&&reviewSource?.folder===result.chat.folder)reviewSource=null
    // The incoming snapshot already contains the current text of a running chat.
    output?.cancel()
    live=status=null
    stream=''
    if(leaving){leaving.detached=true;submitting=false}
    ;({chat,models,model,info}=result)
    preferencesUI.load(info.preferences)
    computerUI.sync()
    freefallUI.sync()
    window.piAsk?.draw()
    window.piWebChatChanged?.()
    window.piWorkspace?.enter()
    busy=!!result.running
    assistantUI.sync()
    const returning=document.body.classList.contains('active')&&!chat.title
    if(!retain){
      const draft=personal.restore(chat)
      input.value=draft?.text??''
      slashMenu.restore(draft?.tags)
      files=features.enabled('attachments')?[...(draft?.files||[])]:[]
      attachments()
      if(draft?.cursor!=null)input.setSelectionRange(draft.cursor,draft.end??draft.cursor)
    }
    active(chat.title)
    if(returning)motion.home()
    else if(changedAssistant&&!chat.title)motion.reveal(by('welcome'),6,205)
    syncMode()
    changeUI.sync()
    recent(newBranch?{createdId:chat.id}:newProject?{createdProject:chat.folder}:undefined)
    showModel();render(result.messages,true,null,result.running)
    pausedFollow=false;favoritesUI.entered();navigation.enter(result.running);updateJump()
    if(changedAssistant)motion.reveal(by('history-list'),4,155)
    if(result.warning||info.migrationWarning)note(result.warning||info.migrationWarning)
    if(assistantUI.missing())note('此会话缺少助手配置，请点击左下角选择本地助手后继续')
    if(chat.title)motion.reveal(feed,9,205)
    ready=true;if(!assistantUI.switching)input.focus()
    returnToComposer()
    attachmentUI.resume(chat.id)
    lastMessage=result.messages.at(-1)
    if(result.checkThreshold)insights.refresh(true)
    if(result.compactError)insights.compactFailure(result.compactError)
  }catch(e){
    if(chat)syncMode()
    if(assistantUI.superseded())sessionStatus.clear()
    else if(leaving&&!leaving.detached){
      sessionStatus.clear();ready=true;note('切换失败，原会话仍在排队 · '+providerError(e))
    }else sessionStatus.failed(e,()=>openChat(id,mode,folder,keep,remember,slot))
  }
  finally{
    releaseSwitch?.()
    opening=false;update();syncHistory()
    if(lastMessage)composerPrediction.restore(lastMessage)
  }
}
function searchChats(){chatFinder.open()}
function projectSettings(){manageLibrary(chat.mode?'project':'chat')}
function trashSettings(){manageLibrary('trash')}
function managePortable(){
  const resize=motion.measure(modal),panel=providerPanel('U 盘便携版',settings)
  const location=el('small','provider-status','正在读取存储信息…')
  const status=el('small','provider-status')
  status.setAttribute('role','status')
  call('portableStatus').then(({base,free,git,python,project,isolated})=>{
    location.textContent=base+' · 剩余 '+(free/1024**3).toFixed(2)+' GiB'
    location.after(el('small','','运行文件检查 · Git Bash '+(git?'齐全':'缺失')+' · '+(python||'Python 和 pip 齐全')+' · 已解锁'))
    if(project&&!python){
      const toggle=providerSwitch('当前项目使用独立 Python 依赖',isolated,async value=>{
        toggle.disabled=true
        try{await call('pythonScope',{id:chat.id,isolated:value});toggle.ariaChecked=String(value);status.textContent='已切换，原依赖保留。其他窗口请重新打开项目。'}
        catch(e){status.textContent=providerError(e)}finally{toggle.disabled=false}
      })
      location.after(toggle,el('small','','独立环境首次使用需要重新安装依赖。切换时保留两套依赖，不会自动复制。'))
    }
  }).catch(e=>location.textContent=providerError(e))
  const open=which=>async()=>{
    try{status.textContent=await call('portableOpen',which)}catch(e){status.textContent=providerError(e)}
  }
  const change=button('key-round','修改便携密码',()=>{
    const finish=motion.measure(modal)
    change.remove()
    const fields=['当前密码','新密码（4～6 位数字或至少 8 个字符）','确认新密码'].map(label=>{
      const field=el('input','')
      Object.assign(field,{type:'password',placeholder:label,ariaLabel:label,autocomplete:'off',maxLength:512})
      return field
    })
    const save=button('check','保存新密码',async()=>{
      const [oldPassword,password,again]=fields.map(f=>f.value)
      if(password!==again){status.textContent='两次输入的新密码不一致';return}
      save.disabled=true
      try{
        await call('portablePassword',{oldPassword,password})
        fields.forEach(f=>{f.value='';f.remove()})
        save.replaceWith(change)
        status.textContent='密码已更新，下次启动请使用新密码。'
      }catch(e){status.textContent=providerError(e)}
      finally{save.disabled=false}
    })
    status.before(...fields,save)
    fields[0].focus()
    finish()
  })
  const exit=button('power','退出并安全弹出 U 盘',async()=>{
    exit.disabled=true
    status.textContent='正在保存并准备退出，请勿拔出 U 盘…'
    try{await call('portableExit',{eject:true})}catch(e){exit.disabled=false;status.textContent=providerError(e)}
  })
  panel.append(location,button('folder-open','打开工作区',open('workspace')),button('database','打开数据目录',open('data')),
    el('small','','便携密码保护密钥、敏感参数、检查点和恢复点。聊天和项目文件仍可直接读取。'),change,status,
    el('small','','请先完成任务并保存文件。所有窗口退出后，等到提示“已安全弹出”再拔出 U 盘。'),exit)
  resize()
  motion.page(1)
}
async function storageReport(back){
  const d=insights.dialog('存储空间','directory-dialog',back),list=el('section','panel-stack')
  d.append(list);d.showModal()
  list.textContent='正在统计…'
  try{
    const {rows,free}=await call('storageReport')
    list.replaceChildren(el('strong','','磁盘可用 '+(free/1024**3).toFixed(2)+' GiB'))
    for(const [label,size] of rows){
      const line=el('div','storage-line')
      line.append(el('span','',label),el('bdi','',(size/1024**2).toFixed(2)+' MiB'))
      list.append(line)
    }
    const cache=rows.filter(([label])=>label.startsWith('pip 缓存')).reduce((sum,[,n])=>sum+n,0)
    if(cache)list.append(button('trash-2','清理 pip 下载缓存',async()=>{
      if(!await ask('clearPip','缓存目录合计 '+(cache/1024**2).toFixed(2)+' MiB'))return
      try{await call('clearPip');d.close();storageReport(back)}catch(e){list.append(el('small','',providerError(e)))}
    }))
    list.append(el('small','','按文件大小统计，不含项目源码。可在各备份页管理恢复点，在回收站清理会话。'))
    const pending=await call('orphanNotes')
    if(pending.length)list.append(el('p','','未关联资料 · '+pending.length))
    for(const item of pending){
      const row=el('div','studio-row')
      const change=async target=>{
        if(!await ask(target==='remove'?'eraseNote':'reclaimNote',item.title))return
        try{await call('reclaimNote',{id:item.id,target});row.remove()}catch(e){note(providerError(e))}
      }
      row.append(el('small','',item.title+' · '+item.length+' 字'),
        button('folder-input','转到当前项目或助手',()=>change('current')),button('trash-2','删除',()=>change('remove')))
      list.append(row)
    }
  }catch(e){list.textContent=providerError(e)}
}
function settings(section){preferencesUI.open(section)}
const nameSegments=new Intl.Segmenter(undefined,{granularity:'grapheme'})
const avatarLetter=name=>nameSegments.segment(name).containing(0)?.segment.toUpperCase()||'·'
function paintAvatar(node,name,avatar){
  if(!avatar){node.textContent=avatarLetter(name);return}
  if(node.firstElementChild?.src===avatar)return
  const img=new Image()
  img.alt=''
  img.onerror=()=>{if(img.parentNode===node)node.textContent=avatarLetter(name)}
  img.src=avatar
  node.replaceChildren(img)
}
function showAccount({name,avatar}){
  info.user=name
  info.avatar=avatar
  by('user').textContent=by('user').dataset.tip=name
  paintAvatar($('#profile .avatar'),name,avatar)
  if(by('account-summary'))by('account-summary').textContent=name
  const h=new Date().getHours()
  by('greeting').textContent=assistantUI.current()?.name||(h<6?'夜深了':h<12?'早上好':h<14?'中午好':h<18?'下午好':'晚上好')+'，'+name
  by('greeting').dataset.tip=by('greeting').textContent
}
function manageAccount(){
  const resize=motion.measure(modal),panel=providerPanel('本地账户',settings)
  const original=info.user,initialAvatar=info.avatar
  let photo=initialAvatar
  const label=el('label','','显示名称')
  const line=el('div','account-photo'),avatar=el('span','avatar')
  const field=el('input','')
  Object.assign(field,{id:'display-name',value:original,placeholder:'输入显示名称',autocomplete:'off'})
  avatar.setAttribute('aria-hidden','true')
  label.append(field)
  const preview=button(null,'',choosePhoto)
  preview.id='avatar-preview'
  preview.append(avatar)
  const upload=button('image-plus','上传头像',choosePhoto)
  upload.id='avatar-upload'
  const remove=button('trash-2','移除头像',()=>{photo='';refresh();upload.focus()})
  remove.ariaLabel='移除头像'
  remove.id='avatar-remove'
  line.append(preview,upload,remove)
  const status=el('small','provider-status')
  status.setAttribute('role','status')
  const login=button('terminal','打开 Pi 终端登录模型服务',()=>call('login'))
  login.dataset.tip='在终端中输入 /login'
  const reset=button('rotate-ccw','恢复默认名称',()=>{field.value=info.systemUser;refresh();field.select()})
  const save=button(null,'保存',()=>persist(settings))
  save.className='primary';save.id='save-display-name'
  const footer=el('footer','')
  footer.append(reset,save)
  async function choosePhoto(){
    panel.inert=true
    try{
      const file=await call('chooseAvatar')
      if(!file)return
      const cropped=await cropAvatar(file)
      if(!cropped)return
      photo=cropped
      refresh()
      motion.reveal(avatar,3,155)
    }catch(e){status.textContent=providerError(e)}
    finally{panel.inert=false;upload.focus()}
  }
  function refresh(){
    const name=field.value.trim()
    paintAvatar(avatar,name,photo)
    preview.ariaLabel=upload.lastChild.textContent=photo?'更换头像':'上传头像'
    remove.hidden=!photo
    reset.disabled=name===info.systemUser
    status.textContent=!name.replace(/[\p{Cf}\s]/gu,'')?'请输入显示名称':
      name!==info.systemUser&&Array.from(name).length>32?'显示名称最多 32 个字符':''
  }
  async function persist(exit){
    refresh()
    if(status.textContent)return field.focus()
    panel.inert=true
    try{
      const changes={}
      if(field.value.trim()!==original)changes.name=field.value
      if(photo!==initialAvatar)changes.avatar=photo
      showAccount(await call('setAccount',changes))
      if(panel.isConnected&&modal.open)exit()
    }catch(e){status.textContent=providerError(e)}
    finally{panel.inert=false}
  }
  const leave=guardChanges(modal,panel,()=>field.value.trim()!==original||photo!==initialAvatar,persist,'本地账户的更改尚未保存。')
  by('back').onclick=()=>leave(settings)
  field.oninput=refresh
  field.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)save.click()}
  panel.append(line,label,status,el('small','',info.portable?'头像和名称保存在便携版中。':'头像和名称仅在本机的 Pi Desktop 中显示，不会更改 Windows 账户。'),...(info.portable?[]:[login]),footer)
  refresh();resize();motion.page(1);field.select()
}
function settingsDisclosure(control){
  control.classList.add('settings-disclosure')
  control.append(icon('chevron-down'))
  return control
}
function settingsDetails(label,...children){
  const details=el('details','settings-details')
  const panel=el('div','details-panel')
  panel.append(...children)
  details.append(settingsDisclosure(el('summary','',label)),panel)
  return details
}
function formSelect(label,items=[],value){
  const select=el('select','form-select')
  select.ariaLabel=label
  const trigger=el('button','')
  trigger.type='button'
  trigger.append(el('selectedcontent',''))
  select.setItems=(items,value)=>{
    const options=items.map(([key,name])=>new Option(name,key))
    select.disabled=!options.length
    if(select.disabled)options.push(new Option('暂无可用选项',''))
    const list=el('div','form-options')
    list.append(...options)
    // Dragging the native scrollbar puts focus back on the select. The open
    // Chromium picker handles navigation keys on its option instead.
    list.onpointerdown=e=>{
      if(e.target!==list)return
      const option=document.activeElement
      requestAnimationFrame(()=>{
        if(select.matches(':open')&&document.activeElement===select&&list.isConnected)
          (list.contains(option)?option:select.selectedOptions[0])?.focus({preventScroll:true})
      })
    }
    select.replaceChildren(trigger,list)
    if(value!=null)select.value=value
    if(select.selectedIndex<0)select.selectedIndex=0
  }
  select.setItems(items,value)
  return select
}
function settingsDrawer(parent,key,glyph,label,description){
  const row=el('div','row settings-drawer')
  const fold=el('div','fold-region'),inner=el('div',''),panel=el('div','drawer-panel')
  fold.id='options-'+key
  fold.inert=true
  const expand=button(glyph,label,()=>{
    fold.inert=!fold.inert
    expand.ariaExpanded=String(!fold.inert)
    if(!fold.inert&&parent===by('list')){
      // Follow the expanding panel, keeping its heading accessible even if it is taller than the list.
      const reveal=()=>{
        if(fold.inert||!fold.isConnected||!modal.open)return
        const list=parent.getBoundingClientRect(),top=row.getBoundingClientRect().top-list.top
        const overflow=fold.getBoundingClientRect().bottom-list.bottom
        const delta=Math.min(top,Math.max(0,overflow))
        if(Math.abs(delta)>.5)parent.scrollTop+=Math.ceil(delta)
        if(fold.getAnimations().some(a=>a.transitionProperty==='grid-template-rows'))requestAnimationFrame(reveal)
      }
      requestAnimationFrame(reveal)
    }
  })
  expand.ariaExpanded='false'
  expand.setAttribute('aria-controls',fold.id)
  const summary=el('em','',description)
  summary.id='summary-'+key
  expand.lastChild.append(summary)
  row.append(settingsDisclosure(expand))
  let value
  if(description){
    value=el('span','drawer-value')
    value.id='value-'+key
    expand.append(value)
  }
  inner.append(panel)
  fold.append(inner)
  parent.append(row,fold)
  return {row,summary,panel,value}
}
function attachmentDrawer(list){
  const {panel,summary,value:readout}=settingsDrawer(list,'attachment','paperclip','附件大小限制','每条消息的附件总大小上限')
  summary.id='attachment-summary'
  const {mb,defaultMB,maxMB}=info.attachmentLimit
  const group=el('div','attachment-size')
  const field=el('input','')
  const bounds={min:1,max:maxMB,value:mb}
  const slider=numberSlider({id:'attachment-limit-range',...bounds,unit:' MB',
    oninput:value=>{field.value=value;refresh()},onchange:persist})
  slider.ariaLabel='附件大小限制'
  Object.assign(field,{id:'attachment-limit',type:'number',...bounds,step:1,required:true,ariaLabel:'附件大小限制（MB）'})
  const detail=el('small','','可设置 1–'+maxMB+' MB，所有对话模式共用。模型服务可能有更低的限制。')
  const status=el('small','provider-status')
  status.setAttribute('role','status')
  const reset=button('rotate-ccw','',()=>{field.value=defaultMB;refresh();persist(defaultMB)})
  reset.id='reset-attachment-limit'
  reset.ariaLabel='恢复默认值 '+defaultMB+' MB'
  function refresh(){
    const amount=field.validity.valid?field.valueAsNumber:info.attachmentLimit.mb
    readout.textContent=amount+' MB'
    if(!slider.classList.contains('dragging'))slider.setValue(amount)
    reset.disabled=field.valueAsNumber===defaultMB&&info.attachmentLimit.mb===defaultMB
    status.textContent=field.validity.valid?'':'请输入 1 至 '+maxMB+' 之间的整数'
  }
  async function persist(value){
    try{await call('setAttachmentLimit',value)}
    catch(e){field.value=info.attachmentLimit.mb;refresh();status.textContent=providerError(e)}
  }
  summary.sync=(force=false)=>{
    if(force||document.activeElement!==field&&!slider.classList.contains('dragging')){
      field.value=info.attachmentLimit.mb
      refresh()
    }
  }
  field.oninput=refresh
  field.onblur=()=>{
    if(!field.validity.valid)field.value=info.attachmentLimit.mb
    refresh()
    if(field.valueAsNumber!==info.attachmentLimit.mb)persist(field.valueAsNumber)
  }
  field.onkeydown=e=>{
    if(e.key==='Escape'&&!e.isComposing&&field.valueAsNumber!==info.attachmentLimit.mb){
      e.preventDefault()
      summary.sync(true)
    }
    if(e.key==='Enter'&&!e.isComposing){
      e.preventDefault()
      if(field.validity.valid)field.blur()
      else refresh()
    }
  }
  group.append(slider,field,el('span','','MB'),reset)
  panel.append(group,status,detail)
  summary.sync()
}
function applyFeatures(){
  toolPins.apply('composer')
  motion.sync()
  insights.sync()
  by('history-list').hidden=!features.enabled('recent')
  by('add').hidden=!features.enabled('attachments')
  if(!by('add').hidden)by('notice').querySelector('.attachment-disabled')?.remove()
  document.body.classList.toggle('syntax',features.enabled('syntax'))
  document.body.classList.toggle('line-numbers',features.enabled('lineNumbers'))
  for(const button of article.querySelectorAll('.code-wrap'))syncCodeLayout(button)
  for(const body of article.querySelectorAll('.code-body'))syncCodeFold(body)
  window.piWorkspace?.syncSideCode()
  update()
}
function manageFeatures(){
  preferencesUI.close()
  const resized=motion.measure(modal)
  modal.classList.remove('chat-search')
  modal.classList.add('managing')
  by('back').hidden=by('feature-footer').hidden=false
  by('filter').hidden=true
  by('heading').textContent='功能与偏好'
  by('back').onclick=settings
  const list=by('list'), summary=by('feature-status')
  list.replaceChildren()
  const switches=new Map(),counts=new Map()
  const choices=Object.fromEntries(features.pickerCounts.map(n=>[n,String(n)]))
  let syncCounts
  function pickerDrawer(){
    const {panel,value:readout,summary}=settingsDrawer(list,'picker-counts','sliders-horizontal','滑块显示数量','模型 / 助手同时显示的数量')
    summary.sync=refresh
    syncCounts=(previewId,preview)=>{
      const text=features.pickerSettings.map(({id})=>
        id===previewId&&preview!=null?preview:features.pickerRows(id)).join(' / ')
      if(readout.textContent!==text)readout.textContent=text
    }
    for(const {id,name} of features.pickerSettings){
      const row=el('div','picker-count')
      const control=segments(choices,String(features.pickerRows(id)),value=>{
        change(()=>features.setPickerRows(id,Number(value)))
      })
      control.id='feature-'+id
      control.previewOption=option=>syncCounts(id,option)
      control.setAttribute('role','group')
      control.ariaLabel='同时显示的'+name+'数量'
      const reset=button('rotate-ccw','',()=>change(()=>features.setPickerRows(id,features.defaultPickerRows)))
      reset.id='reset-'+id
      reset.ariaLabel='恢复'+name+'滑块默认值 '+features.defaultPickerRows+' 个'
      counts.set(id,{control,reset})
      row.append(el('span','',name+'滑块'),control,reset)
      panel.append(row)
    }
  }
  let syncFold
  function foldDrawer(toggle,ico,name,detail){
    const {row,panel,summary}=settingsDrawer(list,'code-fold',ico,name)
    row.append(toggle)
    const group=el('div','attachment-size'),field=el('input','')
    const label='自动折叠行数',initial=features.defaultFoldLines
    Object.assign(field,{id:'code-fold-lines',type:'number',min:1,step:1,required:true,ariaLabel:label})
    const persist=n=>change(()=>features.setFoldLines(n))
    const slider=numberSlider({id:'code-fold-lines-range',min:1,max:100,value:features.foldLines,unit:' 行',
      allowOverflow:true,oninput:n=>{field.value=n},onchange:persist})
    slider.ariaLabel=label
    const reset=button('rotate-ccw','',()=>persist(initial))
    reset.id='reset-code-fold-lines'
    reset.ariaLabel='恢复默认值 '+initial+' 行'
    const valid=()=>field.validity.valid&&Number.isSafeInteger(field.valueAsNumber)
    field.oninput=()=>{
      if(valid())slider.setValue(field.valueAsNumber)
      reset.disabled=field.valueAsNumber===initial&&features.foldLines===initial
    }
    field.onchange=()=>{
      if(valid()&&field.valueAsNumber!==features.foldLines)persist(field.valueAsNumber)
      else syncFold()
    }
    field.onblur=()=>syncFold()
    field.onkeydown=e=>{
      if(e.key==='Enter'&&!e.isComposing){e.preventDefault();field.blur()}
    }
    syncFold=()=>{
      const enabled=features.enabled('codeFold')
      summary.textContent='超过 '+features.foldLines+' 行时自动折叠'
      group.inert=field.disabled=!enabled
      reset.disabled=!enabled||features.foldLines===initial
      field.value=features.foldLines
      slider.setValue(features.foldLines)
    }
    group.append(slider,field,el('span','','行'),reset)
    panel.append(group,el('small','',detail+'超过 100 行可手动输入。'))
  }
  function refresh(){
    let count=0
    for(const [id,b] of switches){
      const on=features.enabled(id)
      b.setAttribute('aria-checked',String(on))
      if(on)count++
    }
    summary.textContent='已开启 '+count+' / '+switches.size+' · 自动保存在本机'
    syncFold()
    for(const [id,{control,reset}] of counts){
      const value=features.pickerRows(id)
      control.setValue(String(value))
      reset.disabled=value===features.defaultPickerRows
    }
    syncCounts()
    by('reset-features').disabled=features.foldLines===features.defaultFoldLines&&
      features.pickerSettings.every(({id})=>features.pickerRows(id)===features.defaultPickerRows)&&
      features.catalog.every(f=>features.enabled(f.id)===f.defaultOn)
  }
  function change(save){
    try{const result=save();if(result?.then)return result.then(refresh)}catch{refresh();summary.textContent='无法保存，请检查本机存储';return}
    applyFeatures()
    refresh()
  }
  const groups={}
  for(const {id,name,detail,icon:ico,section} of features.catalog){
    if(section){
      if(!groups[section]){
        const group=settingsDrawer(list,'insights-'+id,id==='tokens'?'chart-column':'activity',section,'')
        group.panel.classList.add('insight-options')
        groups[section]=group.panel
      }
      const b=providerSwitch(name,features.enabled(id),on=>change(()=>features.set(id,on)))
      b.id='feature-'+id
      b.ariaLabel=name
      switches.set(id,b)
      groups[section].append(b)
      continue
    }
    const folding=id==='codeFold'
    const label=id==='recent'&&!chat.mode?'侧栏置顶与最近会话':name
    const b=button(folding?null:ico,folding?'':label,()=>{
      const on=!features.enabled(id)
      if(id==='attachments'&&!on&&(files.length||personal.hasFiles())){
        summary.textContent='请先移除或发送各模式的待发附件，再关闭此功能'
        return
      }
      change(()=>features.set(id,on))
    })
    b.id='feature-'+id
    b.setAttribute('role','switch')
    b.setAttribute('aria-label',name)
    if(!folding)b.lastChild.append(el('em','',detail))
    b.append(el('span','toggle'))
    switches.set(id,b)
    if(folding){insights.policyDrawer(list);foldDrawer(b,ico,name,detail)}
    else list.append(b)
    if(id==='recent')pickerDrawer()
  }
  by('reset-features').onclick=()=>change(async()=>{
    features.reset()
    const defaults=modeSettings.defaults(chat.mode)
    const keys=['send','predict','syntax','lineNumbers','codeWrap','reasoning','log','foldTools','tokens','speed','cost','codeFold']
    await preferencesUI.save(chat.mode,Object.fromEntries(keys.map(k=>[k,defaults[k]])))
  })
  refresh()
  if(!modal.open)modal.showModal()
  resized()
  motion.page(1)
  by('back').focus()
}
applyFeatures()
motion.home(true)
by('new-collapsed').onclick=by('new').onclick=()=>openChat(null,chat?.mode,chat?.unlinked||chat&&!projectShown(chat.folder)?info.root:chat?.folder)
by('new-recent').onclick=()=>openChat(null,chat?.mode,info.root)
function syncMode(){
  slashMenu.refreshPins()
  modeSwitch.style.setProperty('--index',chat.mode)
  modeButtons.forEach((button,i)=>{
    button.setAttribute('aria-checked',String(i===chat.mode))
    button.tabIndex=i===chat.mode?0:-1
    button.setAttribute('aria-description',modes[i][2])
  })
}
const modeSlots=new Map()
async function switchMode(index,keyboard=false){
  if(!ready||submitting&&!mayLeaveQueue()||opening||confirmation.open)return
  if(chat.mode!==index){
    const folder=chat.folder
    modeSlots.set(chat.mode,{folder,id:chat.title?chat.id:null,assistantId:chat.assistantId})
    const slot=modeSlots.get(index)
    await openChat(null,index,null,false,true,slot)
    if(ready&&chat.mode===index)modeSlots.delete(index)
  }
  if(keyboard&&ready)modeButtons[chat.mode].focus()
}
modeButtons.forEach((button,i)=>{
  const [label,symbol]=modes[i]
  button.setAttribute('aria-label',label)
  const glyph=icon(symbol)
  glyph.setAttribute('aria-hidden','true')
  button.append(glyph)
  button.onclick=e=>switchMode(i,e.detail===0)
})
bindSlider(modeSwitch,switchMode)
by('search-collapsed').onclick=by('search').onclick=searchChats
by('profile').onclick=settings
let sidebarFoldedByWidth=false
function setSidebarCollapsed(collapsed,automatic=false){
  const sidebar=$('aside')
  if(automatic&&!collapsed&&!sidebarFoldedByWidth)return
  if(document.body.classList.contains('collapsed')===collapsed)return
  const moveFocus=automatic?sidebar.contains(document.activeElement)||document.activeElement===by('show'):document.activeElement!==input
  sidebarFoldedByWidth=automatic&&collapsed
  if(!automatic||collapsed){assistantUI.close();closeWheelPick();endQuickPick()}
  document.body.classList.toggle('collapsed',collapsed)
  sidebar.inert=collapsed
  if(moveFocus)by(collapsed?'show':'hide').focus({preventScroll:true})
}
by('show').onclick=by('hide').onclick=()=>setSidebarCollapsed(!document.body.classList.contains('collapsed'))
const modelMenu=by('model-menu'),modelFilter=by('model-filter'),modelList=by('model-list')
const quickMenu=by('quick-menu')
let wheelPick
const pickers=new Map([
  [by('model'),()=>({
    options:preferencesUI.visible(),maxRows:features.pickerRows('modelRows'),wide:true,selected:o=>o.provider===model?.provider&&o.id===model.id,
    label:o=>o.name||o.id,commit:chooseModel
  })],
  [by('effort'),()=>({
    options:[...by('effort-track').querySelectorAll('button')],blocked:()=>by('effort-track').firstChild?.inert,
    selected:o=>o.ariaPressed==='true',label:o=>o.textContent,
    commit:(o,direction)=>o.parentElement.selectOption(o.value,direction)
  })],
  [by('assistant'),()=>assistantUI.quick()]
])
function startQuickPick(h){
  const picker=pickers.get(h.trigger)()
  const {options,wide,rail}=picker
  if(!options.length||h.trigger.disabled||picker.blocked?.())return
  h.index=h.start=Math.max(0,options.findIndex(picker.selected))
  h.blocked=picker.blocked
  h.commit=(i,direction=0)=>picker.commit(options[i],direction)
  for(const menu of [modelMenu,by('effort-menu'),by('assistant-menu')])if(menu.matches(':popover-open'))menu.hidePopover()
  h.track=el('div','segments vertical dragging')
  h.track.style.setProperty('--count',options.length)
  h.track.style.setProperty('--index',h.start)
  for(const o of options){
    const row=el('span','')
    if(picker.avatar)row.append(picker.avatar(o))
    row.append(el('span','',picker.label(o)))
    h.track.append(row)
  }
  if(!h.wheel)h.trigger.classList.add('dragging')
  quickMenu.classList.remove('wheel')
  quickMenu.classList.toggle('models',!!wide)
  quickMenu.classList.toggle('assistants',!!rail)
  const button=h.trigger.getBoundingClientRect()
  quickMenu.style.width=rail?button.width+'px':''
  if(rail)h.track.style.setProperty('--rail-step',button.height+'px')
  if(wide)h.track.classList.add('measuring')
  quickMenu.replaceChildren(h.track)
  quickMenu.showPopover()
  if(rail){
    const left=parseFloat(getComputedStyle(h.trigger).paddingLeft)-parseFloat(getComputedStyle(quickMenu).borderLeftWidth)
    h.track.style.paddingLeft=left+'px'
  }
  const width=quickMenu.getBoundingClientRect().width
  // Measure every name at the selected weight once, then keep the frame steady.
  if(wide){
    quickMenu.style.width=width+'px'
    h.track.classList.remove('measuring')
  }
  quickMenu.style.left=(rail?button.left:Math.max(6,Math.min(innerWidth-width-6,button.left+(button.width-width)/2)))+'px'
  // Pointer coordinates use layout pixels even during the track's entrance.
  h.step=parseFloat(getComputedStyle(h.track.firstChild).height)
  h.origin=button.top+button.height/2-h.start*h.step
  h.inset=parseFloat(getComputedStyle(h.track).paddingTop)+parseFloat(getComputedStyle(quickMenu).borderTopWidth)
  const center=button.top+button.height/2
  const half=h.step/2+h.inset
  // The sidebar divider and account row are outside the assistant's usable area.
  const below=rail?0:Math.max(0,Math.floor((innerHeight-center-half-6)/h.step))*h.step
  h.rows=Math.min(options.length,picker.maxRows??options.length)
  // Reveal around the trigger while keeping the captured pointer's grid intact.
  function revealSlot(top){
    const above=Math.max(0,center-half-top)
    quickMenu.style.setProperty('--clip-top',above+'px')
    quickMenu.style.setProperty('--clip-bottom',Math.max(0,(h.rows-1)*h.step-above)+'px')
  }
  if(h.wheel){
    const style=quickMenu.style
    style.top=style.height=''
    style.setProperty('--slot-top',center-half+'px')
    style.setProperty('--slot-height',2*half+'px')
    style.setProperty('--above-limit',Math.floor(h.rows/2)*h.step+'px')
    style.setProperty('--below-limit',below+'px')
    style.setProperty('--window-span',(h.rows-1)*h.step+'px')
    style.setProperty('--travel',(options.length-1)*h.step+'px')
    style.setProperty('--wheel-offset',h.start*h.step+'px')
    quickMenu.scrollTop=0
    h.track.children[h.start].classList.add('current')
    // Set the initial offset before enabling transitions for subsequent steps.
    quickMenu.getBoundingClientRect()
    quickMenu.classList.add('wheel')
    revealSlot(quickMenu.offsetTop)
    return
  }
  // Keep the grid anchored to the trigger and reserve whole rows at both edges.
  h.pointerOffset=h.y-center
  h.firstCenter=center-Math.floor((center-half-6)/h.step)*h.step
  h.lastCenter=center+below
  previewQuickPick(center)
  revealSlot(parseFloat(quickMenu.style.top))
}
function closeWheelPick(){
  if(!wheelPick)return
  clearTimeout(wheelPick.leaveTimer)
  document.removeEventListener('wheel',wheelPick.forward,true)
  document.removeEventListener('pointermove',wheelPick.move,true)
  document.removeEventListener('pointerleave',wheelPick.leave)
  wheelPick=null
  quickMenu.hidePopover()
}
function stepWheelPick(trigger,direction){
  if(wheelPick?.trigger!==trigger){
    closeWheelPick()
    const h={trigger,wheel:true}
    startQuickPick(h)
    if(!h.track)return
    // The label may shrink out from under the pointer while the slider is open.
    const inside=e=>{
      const r=quickMenu.getBoundingClientRect()
      return e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom
    }
    h.forward=e=>{
      if(e.target.closest('#model,#effort,#assistant'))return
      if(inside(e))trigger.onwheel(e)
    }
    h.stay=()=>{
      clearTimeout(h.leaveTimer)
      h.leaveTimer=null
    }
    h.leave=()=>{h.leaveTimer??=setTimeout(closeWheelPick,100)}
    h.move=e=>trigger.contains(e.target)||inside(e)?h.stay():h.leave()
    document.addEventListener('wheel',h.forward,{capture:true,passive:false})
    document.addEventListener('pointermove',h.move,true)
    document.addEventListener('pointerleave',h.leave)
    wheelPick=h
  }
  const h=wheelPick
  h.stay()
  const next=h.index+direction
  const row=h.track.children[next]
  if(!row||h.blocked?.())return
  h.track.children[h.index].classList.remove('current')
  quickMenu.style.setProperty('--wheel-offset',next*h.step+'px')
  h.index=next
  row.classList.add('current')
  h.commit(next,direction)
}
for(const event of ['pointerdown','keydown','blur','resize'])window.addEventListener(event,closeWheelPick)
function previewQuickPick(y){
  const {track,index,origin,step,inset,firstCenter,lastCenter,rows}=hold
  const last=track.childElementCount-1
  const center=Math.max(firstCenter,Math.min(y,lastCenter))
  const value=Math.max(0,Math.min(last,(center-origin)/step))
  track.children[index].classList.remove('current')
  hold.index=Math.round(value)
  track.children[hold.index].classList.add('current')
  // The thumb follows the pointer until the last fully visible slot.
  const first=Math.max(0,Math.min(last+1-rows,hold.index-Math.floor(rows/2)))
  track.style.setProperty('--index',Math.max(first,Math.min(first+rows-1,value)))
  if(first===hold.first&&origin===hold.renderedOrigin)return
  const opening=hold.first===undefined
  hold.first=first
  hold.renderedOrigin=origin
  // The visual window may move, but the gesture's coordinate system must not.
  const span=(rows-1)*step
  const anchor=origin+first*step
  const top=Math.max(firstCenter,Math.min(anchor,lastCenter-span))-step/2-inset
  const height=rows*step+2*inset
  quickMenu.style.top=top+'px'
  quickMenu.style.height=height+'px'
  quickMenu.scrollTop=first*step
  const lift=anchor+span-lastCenter
  if(opening&&lift>0)hold.reveal=motion.liftPicker(quickMenu,top,height,lift)
  else hold.reveal?.cancel()
}
function scrollQuickPick(h,direction){
  if(hold!==h||h.index+direction<0||h.index+direction>=h.track.childElementCount)return
  h.origin-=direction*h.step
  previewQuickPick(h.y)
}
function endQuickPick(commit=false){
  if(!hold)return
  const h=hold
  hold=null
  clearTimeout(h.timer)
  clearInterval(h.repeat)
  h.reveal?.cancel()
  if(!h.track)return
  h.trigger.classList.remove('dragging')
  quickMenu.hidePopover()
  if(commit&&!h.trigger.disabled&&h.index!==h.start)h.commit(h.index)
}
for(const trigger of pickers.keys()){
  let suppressClick=false
  let delta=0,lastWheel=0
  trigger.onwheel=e=>{
    const wheel=preferencesUI.common().wheel
    if(wheel==='off'||wheel==='alt'&&!e.altKey)return
    if(trigger.hidden||trigger.disabled||hold||e.buttons||e.ctrlKey||e.metaKey||e.shiftKey||!e.deltaY||
      Math.abs(e.deltaX)>Math.abs(e.deltaY)||$('#model-menu:popover-open,#effort-menu:popover-open,#assistant-menu:popover-open'))return
    e.preventDefault()
    // Accumulate small trackpad deltas without carrying over a previous gesture.
    if(e.timeStamp-lastWheel>180||Math.sign(delta)!==Math.sign(e.deltaY))delta=0
    lastWheel=e.timeStamp
    delta+=e.deltaY
    if(e.deltaMode===WheelEvent.DOM_DELTA_PIXEL&&Math.abs(delta)<32)return
    delta=0
    stepWheelPick(trigger,Math.sign(e.deltaY))
  }
  trigger.onpointerdown=e=>{
    if(trigger.hidden||trigger.disabled||e.button!==0||!e.isPrimary||hold)return
    suppressClick=false
    trigger.setPointerCapture(e.pointerId)
    hold={trigger,id:e.pointerId,y:e.clientY,timer:setTimeout(()=>{
      startQuickPick(hold)
      suppressClick=!!hold.track
    },320)}
  }
  function cancelDrag(e){
    if(Math.abs(e.clientY-hold.y)<8)return
    suppressClick=true
    endQuickPick()
  }
  trigger.onpointermove=e=>{
    if(hold?.id!==e.pointerId)return
    if(!hold.track)return cancelDrag(e)
    const h=hold
    h.y=e.clientY-h.pointerOffset
    previewQuickPick(h.y)
    // Crossing half a row advances once. Only dwelling at the window edge
    // repeats, so small pointer movements cannot skip multiple options.
    const beyond=h.y>=h.lastCenter+h.step/2?1:h.y<=h.firstCenter-h.step/2?-1:0
    if(beyond&&beyond!==h.beyond){
      h.beyond=beyond
      scrollQuickPick(h,beyond)
    }else if(h.y>h.firstCenter-h.step/4&&h.y<h.lastCenter+h.step/4)h.beyond=0
    const edge=e.clientY<=12?-1:e.clientY>=innerHeight-12?1:0
    if(edge===h.edge)return
    clearInterval(h.repeat)
    h.edge=edge
    if(edge)h.repeat=setInterval(()=>scrollQuickPick(h,edge),180)
  }
  trigger.onpointerup=trigger.onpointercancel=trigger.onlostpointercapture=e=>{
    if(hold?.id!==e.pointerId)return
    if(e.type==='pointerup'&&!hold.track)cancelDrag(e)
    endQuickPick(e.type==='pointerup')
  }
  trigger.onclick=e=>{
    if(e.detail&&suppressClick)e.preventDefault()
  }
}
window.addEventListener('blur',()=>endQuickPick())
window.addEventListener('keydown',e=>{
  if(hold&&e.key==='Escape'){
    e.preventDefault()
    endQuickPick()
  }
},true)
function explainModelFit(m,check,direction,canCompact){
  const fmt=n=>n.toLocaleString('zh-CN')
  const d=insights.dialog('切换模型','pref-transfer')
  const owner=chat
  const reason=check.status==='fixed'?'草稿、附件与必要提示已超过目标窗口，压缩历史也无法容纳。':'当前历史和草稿超过目标模型可用空间。'
  d.append(el('p','',reason),el('p','',m.name+' · 窗口 '+fmt(check.limit)+' · 回复预留 '+fmt(check.reserve)+' · 约缺 '+fmt(check.shortfall)+' Token'))
  const footer=el('footer','')
  footer.append(button(null,'取消',()=>d.close()),button('chart-pie','管理上下文',()=>{d.close();piWorkspace.context()}))
  if(files.length)footer.append(button('paperclip','管理附件',()=>{d.close();attachmentUI.manage()}))
  if(check.status==='history'&&canCompact&&owner.title){
    d.append(el('small','','压缩可能产生费用，重新检查通过后再切换。'))
    footer.append(button('minimize-2','压缩并切换',async()=>{
      d.close()
      if(chat===owner&&await insights.runCompact()&&chat===owner)chooseModel(m,direction,false)
    }))
  }
  d.append(footer);d.showModal()
}
async function chooseModel(m,direction=0,canCompact=true){
  modelMenu.hidePopover()
  opening=true;ready=false;update()
  try{
    if(files.some(f=>f.pending)){
      closeWheelPick()
      return note('附件解析中，请稍后再切换模型')
    }
    if(m.tools===false&&files.some(f=>f.path&&!f.image&&!f.pathOnly&&!f.originalTarget)){
      closeWheelPick()
      return note('目标模型无法读取附件，请保留原模型或将所需文字粘贴到正文')
    }
    if(m.tools===false&&latestPoint?.needsTools){
      const owner=chat,point=latestPoint
      closeWheelPick()
      if(!await ask('discussionOnly',owner.title)||owner!==chat||latestPoint!==point)return
    }
    if(attachmentUI.convertForModel(m,()=>chooseModel(m,direction,canCompact))){
      closeWheelPick()
      return
    }
    if(chat.title||files.length||input.value||chat.contextNotes?.length){
      const draft=input.value,owner=chat,retrieval=attachmentUI.retrieval.get(chat.id)
      const snapshot=files.map(file=>({file,body:file.body,image:file.image,target:file.originalTarget}))
      const check=await call('previewModel',{chatId:chat.id,provider:m.provider,id:m.id,total:attachmentUI.estimate(draft).total,draft,retrieval})
      if(chat!==owner||input.value!==draft||retrieval!==attachmentUI.retrieval.get(owner.id)||
        snapshot.length!==files.length||snapshot.some(({file,body,image,target},i)=>
          files[i]!==file||file.pending||file.body!==body||file.image!==image||file.originalTarget!==target)){
        closeWheelPick()
        return note('草稿已变化，请重新选择模型')
      }
      if(check.shortfall){closeWheelPick();return explainModelFit(m,check,direction,canCompact)}
    }
    model=await call('model',m)
    showModel(direction)
    note()
    if(!direction)input.focus()
  }
  catch(e){closeWheelPick();fail(e)}
  finally{opening=false;ready=true;update();syncHistory()}
}
function renderModels(){
  const query=modelFilter.value.trim().toLowerCase()
  const rows=document.createDocumentFragment()
  let group
  for(const m of uxRules.searchModels(preferencesUI.visible(),query)){
    if(group!==m.group)rows.append(el('p','model-group',m.group))
    group=m.group
    const selected=m.provider===model?.provider&&m.id===model.id
    const row=button(null,m.name||m.id,()=>chooseModel(m))
    if(m.name&&m.name!==m.id)row.firstChild.append(el('em','',m.id))
    if(selected){
      row.setAttribute('aria-current','true')
      row.append(icon('check'))
    }
    rows.append(row)
  }
  if(!rows.childElementCount)rows.append(el('p','model-empty',models.length?'没有匹配的模型':'暂无可用模型'))
  if(!models.length)rows.append(button('plus','添加提供商',()=>{modelMenu.hidePopover();connectProvider(true)}))
  modelList.replaceChildren(rows)
  modelList.scrollTop=0
}
modelMenu.onbeforetoggle=e=>{
  if(e.newState!=='open')return
  modelFilter.value=''
  renderModels()
}
modelMenu.ontoggle=()=>{
  if(modelMenu.matches(':popover-open')&&!modelFilter.value)
    modelList.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'})
}
modelFilter.oninput=()=>{
  const resized=motion.measure(modelMenu)
  renderModels()
  resized()
}
modelMenu.onkeydown=e=>{
  if(e.isComposing)return
  const buttons=Array.from(modelList.querySelectorAll('button'))
  if(e.key==='Enter'&&e.target===modelFilter){
    e.preventDefault()
    ;(modelFilter.value.trim()?buttons[0]:modelList.querySelector('[aria-current]')||buttons[0])?.click()
  }
  if(!['ArrowDown','ArrowUp'].includes(e.key))return
  e.preventDefault()
  const index=buttons.indexOf(e.target)
  const next=e.key==='ArrowDown'?index+1:index===-1?buttons.length-1:index-1
  ;(buttons[next]||modelFilter).focus()
}
function attachments(){attachmentUI.cards()}
const attachmentSize=items=>items.reduce((sum,f)=>sum+(f.pathOnly?0:f.size),0)
function exceedsLimit(bytes){
  if(bytes<=info.attachmentLimit.bytes)return false
  note('附件总大小不能超过 '+info.attachmentLimit.mb+' MB，请减少附件或在设置中调整限制')
  return true
}
function addFiles(items){return attachmentUI.add(items)}
// Keep Marked's escaped language token without allowing CSS classes in model output.
class AnswerRenderer extends marked.Renderer{
  link(token){
    const html=super.link(token)
    if(/^(?:file:|[a-z]:[\\/])/i.test(token.href)){
      const link=document.createElement('a')
      link.dataset.projectLink=token.href
      link.href='#'
      link.textContent=token.text
      return link.outerHTML
    }
    return html
  }
  code(token){
    const raw=token.raw||''
    const fence=raw.match(/^ {0,3}([~]{3,}|\x60{3,})/)
    const last=raw.trimEnd().split('\n').at(-1).trim()
    const closed=fence&&raw.trimEnd().includes('\n')&&last.startsWith(fence[1])&&last.split(fence[1][0]).join('')===''
    return super.code(token).replace('<code class="language-',closed?'<code data-complete="true" data-language="':'<code data-language="')
  }
}
const answerRenderer=new AnswerRenderer()
// Comparisons and side chats only need Markdown. Do not allow raw HTML controls or media.
const comparisonRenderer=new AnswerRenderer()
comparisonRenderer.html=({text})=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
function comparisonAnswer(text){
  const answer=el('div','answer comparison-answer')
  markdown(answer,text,comparisonRenderer)
  answer.onclick=followAnswerLink
  return answer
}
const languageNames=new Map([
  ['js','JavaScript'],['javascript','JavaScript'],['ts','TypeScript'],['typescript','TypeScript'],
  ['jsx','JSX'],['tsx','TSX'],['html','HTML'],['css','CSS'],['vue','Vue'],['scss','SCSS'],
  ['py','Python'],['python','Python'],['java','Java'],['kotlin','Kotlin'],['swift','Swift'],
  ['c','C'],['cpp','C++'],['c++','C++'],['cs','C#'],['csharp','C#'],['c#','C#'],
  ['go','Go'],['golang','Go'],['rs','Rust'],['rust','Rust'],['ruby','Ruby'],['php','PHP'],
  ['sh','Shell'],['shell','Shell'],['bash','Bash'],['zsh','Zsh'],['powershell','PowerShell'],
  ['ps1','PowerShell'],['pwsh','PowerShell'],['sql','SQL'],['json','JSON'],['xml','XML'],
  ['yml','YAML'],['yaml','YAML'],['toml','TOML'],['md','Markdown'],['markdown','Markdown'],
  ['text','纯文本'],['txt','纯文本'],['plaintext','纯文本'],['dockerfile','Dockerfile'],
  ['bat','Batch'],['batch','Batch'],['cmd','Batch'],['dart','Dart']
])
// Only color fenced code. The sanitizer strips all model-provided CSS classes.
const syntaxAliases=new Map([['vue','xml'],['shell','bash'],['cmd','dos'],['batch','dos'],['bat','dos'],['jsonc','json']])
function highlightCode(code,end,immediate=false){
  const tag=code.dataset.language?.toLowerCase()
  if(!tag||!immediate&&code.childElementCount)return
  const language=syntaxAliases.get(tag)||tag
  if(!hljs.getLanguage(language)||hljs.getLanguage(language)===hljs.getLanguage('plaintext'))return
  const text=code.textContent,source=end==null?text:text.slice(0,end)
  if(!immediate&&source.length>2048){
    return codeColors.request(code,language,text,source.length,()=>{
      if(code.textContent!==text)return
      highlightCode(code,end,true)
      if(code.closest('.wrapped'))markLineStarts(code.parentElement)
    })
  }
  const html=hljs.highlight(source,{language,ignoreIllegals:true}).value
  const tokens=DOMPurify.sanitize(html,{RETURN_DOM_FRAGMENT:true,ALLOWED_TAGS:['span'],ALLOWED_ATTR:['class']})
  if(tokens.textContent===source&&tokens.childElementCount){
    if(source.length<text.length)tokens.append(text.slice(source.length))
    code.replaceChildren(tokens)
  }
}
// Marked terminates the final line with a newline. Count blank lines inside
// the block, but don't add a row for that terminator.
function updateLineNumbers(pre){
  const body=pre.parentElement,text=pre.textContent
  const count=(text.match(/\n/g)?.length||0)+(text.endsWith('\n')?0:1)
  if(body.dataset.count===String(count))return
  body.dataset.count=count
  body.dataset.lines=Array.from({length:count},(_,i)=>i+1).join('\n')
  syncCodeFold(body)
}
// Use the available reading column, including changes caused by side panels.
let codeColumn=0
new ResizeObserver(([entry])=>{
  const width=Math.round(entry.contentRect.width)
  if(!width||width===codeColumn)return
  codeColumn=width
  historyPages.resize()
  toolPins.apply('code')
  for(const wrap of article.querySelectorAll('.code-wrap'))syncCodeLayout(wrap)
}).observe(article)
function syncCodeLayout(wrap){
  const body=wrap.closest('.code-block').querySelector('.code-body')
  const pref=preferencesUI.active()
  const width=wrap.closest('.side-log')?.clientWidth||codeColumn||article.clientWidth
  if(!body.dataset.numberOverride){
    const hide=pref.lineNumbers==='auto'&&(Number(body.dataset.count)<3||width>0&&width<340)
    body.classList.toggle('hide-numbers',hide)
  }
  if(!wrap.hasAttribute('data-override')){
    const enabled=pref.codeWrap==='auto'?width>0&&width<480:features.enabled('codeWrap')
    if(wrap.ariaPressed!==String(enabled))setCodeWrap(wrap,enabled)
  }
}
function syncCodeFold(body){
  const region=body.closest('.code-region'),bar=region.previousElementSibling,fold=bar.querySelector('.code-fold')
  const collapsed=fold.hasAttribute('data-override')?fold.dataset.override==='true':
    features.enabled('codeFold')&&Number(body.dataset.count)>Math.max(24,Math.round((feed.clientHeight||700)/17))
  if(collapsed)bar.dataset.lines=body.dataset.count
  else delete bar.dataset.lines
  const tail=region.nextElementSibling
  if(tail){
    tail.hidden=Number(body.dataset.count)<12
    tail.ariaLabel=collapsed?'展开完整代码':'收起代码'
    if(collapsed)tail.dataset.preview=body.querySelector('pre').textContent.slice(0,600).split('\n',3).join('\n')
    else delete tail.dataset.preview
  }
  if(fold.ariaExpanded===String(!collapsed))return
  region.inert=collapsed
  fold.ariaExpanded=String(!collapsed)
  fold.ariaLabel=collapsed?'展开代码':'折叠代码'
}
// Anchor numbers to source line starts, even inside multiline syntax tokens.
// Empty markers don't add characters to copy, search or streaming animations.
function markLineStarts(pre){
  if(pre.querySelector('.line-start'))return
  const walker=document.createTreeWalker(pre,NodeFilter.SHOW_TEXT)
  let next=walker.nextNode(),start=true,line=0
  while(next){
    let text=next
    next=walker.nextNode()
    while(text.length){
      if(start){
        const marker=el('span','line-start')
        marker.dataset.line=++line
        // Anchor the marker outside the fading text when possible.
        let anchor=text
        while(!anchor.previousSibling&&anchor.parentElement.matches('span'))anchor=anchor.parentElement
        anchor.before(marker)
      }
      const end=text.data.indexOf('\n')
      start=end!==-1
      if(!start||end===text.length-1)break
      text=text.splitText(end+1)
    }
  }
}
function setCodeWrap(button,on){
  const body=button.closest('.code-block').querySelector('.code-body')
  button.ariaPressed=String(on)
  button.dataset.tip=on?'关闭自动换行':'开启自动换行'
  body.classList.toggle('wrapped',on)
  if(on)markLineStarts(body.querySelector('pre'))
}
const deferredHighlights=new WeakSet()
// Marked adds a synthetic final newline even for an unfinished line.
function highlightPartial(code){
  if(code.childElementCount)return
  if(code.dataset.complete)return highlightCode(code)
  const text=code.textContent,end=text.lastIndexOf('\n',text.length-2)+1
  if(!end||end>32768)return
  highlightCode(code,end)
}
// Keep the scroll container and button mounted between streaming deltas, even
// when a delta arrives between pointerdown and click inside a list or quote.
function updateMarkdown(parent,next,streaming){
  const nodes=Array.from(next.childNodes)
  for(const [i,node] of nodes.entries()){
    const old=parent.childNodes[i]
    const pre=node.nodeName==='PRE'&&old?.matches?.('.code-block')&&old.querySelector('pre')
    if(!old)parent.append(node)
    else if(streaming&&old.isEqualNode(node))continue
    else if(streaming&&old.nodeName==='TABLE'&&node.nodeName==='TABLE'&&old.tHead?.isEqualNode(node.tHead)&&old.tBodies.length===1&&node.tBodies.length===1){
      updateMarkdown(old.tBodies[0],node.tBodies[0],true)
    }
    else if(pre&&pre.cloneNode(false).isEqualNode(node.cloneNode(false))){
      const code=node.firstElementChild
      // Keep completed blocks intact. Deferred highlighting needs clean code
      // without the temporary fades and line markers on the last pass.
      if((streaming||!deferredHighlights.has(pre))&&code?.matches('code[data-language]')&&node.childNodes.length===1&&
        code.dataset.language===pre.firstElementChild?.dataset.language&&code.dataset.complete===pre.firstElementChild?.dataset.complete&&pre.textContent===node.textContent&&
        !pre.querySelector('.stream-fade'))continue
      pre.replaceChildren(...node.childNodes)
      updateLineNumbers(pre)
    }else if(old.querySelector?.('.code-block')&&old.cloneNode(false).isEqualNode(node.cloneNode(false))){
      updateMarkdown(old,node,streaming)
    }else old.replaceWith(node)
  }
  while(parent.childNodes.length>nodes.length)parent.lastChild.remove()
}
function answerContent(t,renderer=answerRenderer){
  const content=DOMPurify.sanitize(marked.parse(t,{renderer}),{RETURN_DOM_FRAGMENT:true,USE_PROFILES:{html:true},FORBID_TAGS:['style','form','input','button','img','textarea'],FORBID_ATTR:['id','name','style','class']})
  for(const node of content.querySelectorAll('[title]')){
    node.dataset.tip=node.title
    node.removeAttribute('title')
  }
  for(const link of content.querySelectorAll('a[href]')){
    const raw=link.dataset.projectLink||link.getAttribute('href')
    if(!raw||raw.startsWith('#'))continue
    if(!/^[a-z][a-z0-9+.-]*:/i.test(raw)&&!raw.startsWith('//'))link.dataset.projectLink=raw
    if(link.dataset.projectLink||/^https?:/i.test(link.href))link.dataset.tip=[link.dataset.tip,raw].filter(Boolean).join('\n')
  }
  return content
}
function markdown(n,t,renderer=answerRenderer,streaming=false){
  const content=answerContent(t,renderer)
  answerOutline.detach(n)
  if(streaming||n.querySelector('.code-block'))updateMarkdown(n,content,streaming)
  else n.replaceChildren(content)
  for(const pre of n.querySelectorAll('pre')){
    if(pre.parentElement.closest('pre'))continue
    let bar=pre.closest('.code-block')?.querySelector('.code-toolbar')
    if(!pre.parentElement.matches('.code-body')){
      const block=el('div','code-block'),body=el('div','code-body')
      const region=el('div','fold-region code-region'),clip=el('div','')
      bar=el('div','code-toolbar')
      bar.setAttribute('role','group')
      const fold=button('chevron-up','',()=>{
        const offset=region.inert?0:bar.getBoundingClientRect().top-block.getBoundingClientRect().top
        const reversing=region.inert&&body.style.marginTop&&region.getAnimations().length
        region.classList.toggle('resuming',!!reversing)
        fold.dataset.override=String(!region.inert)
        syncCodeFold(body)
        // Keep the visible code under the sticky toolbar while it fades away.
        body.style.marginTop=offset>1?'-'+offset+'px':''
        if(offset>1)block.scrollIntoView({block:'start'})
      })
      fold.className='code-fold'
      const wrap=button('wrap-text','',()=>{
        wrap.dataset.override=''
        setCodeWrap(wrap,wrap.ariaPressed!=='true')
      })
      wrap.className='code-wrap'
      wrap.ariaLabel='自动换行'
      const copy=copyButton('复制代码',()=>pre.textContent.replace(/\n$/,''))
      copy.className='code-copy'
      bar.append(contentTools.code(pre),fold,wrap,copy)
      pre.replaceWith(block)
      body.append(pre)
      clip.append(body)
      region.append(clip)
      const tail=button('chevron-up','',()=>{
        const expanded=!region.inert
        fold.click()
        if(expanded)block.scrollIntoView({block:'start'})
      })
      tail.className='code-tail'
      block.append(bar,region,tail)
      contentTools.attach(pre,bar.firstElementChild)
      updateLineNumbers(pre)
    }
    const code=pre.querySelector(':scope > code')
    if(streaming){
      deferredHighlights.add(pre)
      if(code)highlightPartial(code)
    }
    else{
      deferredHighlights.delete(pre)
      if(code)highlightCode(code)
    }
    const wrap=bar.querySelector('.code-wrap')
    syncCodeLayout(wrap)
    if(wrap.ariaPressed==='true')markLineStarts(pre)
    const lang=code?.dataset.language||'纯文本'
    bar.ariaLabel=languageNames.get(lang.toLowerCase())||lang
  }
  if(!streaming)contentTools.tables(n)
  if(renderer===answerRenderer){
    if(streaming)answerMedia.progress(n)
    else answerMedia.render(n)
  }
  if(renderer===answerRenderer)answerOutline.render(n,t)
  if(!streaming&&renderer===answerRenderer&&n.classList.contains('answer')){
    const refs=new Map()
    for(const a of n.querySelectorAll('a[href]')){
      if(!/^https?:/i.test(a.href))continue
      if(!refs.has(a.href))refs.set(a.href,a)
    }
    if(refs.size){
      const list=el('details','answer-sources')
      list.append(el('summary','','来源 · '+refs.size))
      for(const [href,a] of refs){
        const b=button('book-open',a.textContent||a.hostname,()=>window.piWorkspace.showSource(a))
        b.dataset.tip=href
        list.append(b)
      }
      n.append(list)
    }
  }
}
let pausedFollow=false
const jumpLatest=button('arrow-down','回到最新',()=>{
  pausedFollow=false
  bottom()
  updateJump()
})
jumpLatest.id='jump-latest';jumpLatest.hidden=true;by('center').prepend(jumpLatest)
function distanceToEnd(){return feed.scrollHeight-feed.scrollTop-feed.clientHeight}
function following(){
  const selection=getSelection()
  return preferencesUI.active().follow!=='never'&&!pausedFollow&&distanceToEnd()<90&&!(selection&&!selection.isCollapsed&&feed.contains(selection.anchorNode))
}
function updateJump(){
  const far=distanceToEnd()>24
  const mode=preferencesUI.active().follow
  if(!busy||mode==='never')pausedFollow=false
  else if(far)pausedFollow=true
  else if(mode==='smart')pausedFollow=false
  const hidden=!chat?.title||!far&&!pausedFollow
  const label=pausedFollow&&mode==='manual'?'继续跟随':'回到最新'
  if(jumpLatest.hidden!==hidden)jumpLatest.hidden=hidden
  if(jumpLatest.lastChild.textContent!==label)jumpLatest.lastChild.textContent=label
}
feed.addEventListener('scroll',updateJump,{passive:true})
function bottom(){feed.scrollTop=feed.scrollHeight}
// Accumulate every delta synchronously in stream. Only rendering is throttled.
// A single timer belongs to one answer and must never paint a different chat.
function streamOutput(node,restored=false){
  const fade=motion.streamFade()
  let timer,last=-Infinity,interval=50
  if(restored){
    markdown(node,stream,answerRenderer,true)
    fade(node,true)
  }
  function paint(final=false){
    clearTimeout(timer)
    timer=null
    if(node!==live||!node.isConnected)return
    last=performance.now()
    const follow=following()
    markdown(node,stream,answerRenderer,!final)
    fade(node)
    if(follow)bottom()
    // Leave the main thread time for typing and Stop even with heavy tables.
    // A final paint never waits for the adaptive interval.
    interval=Math.min(150,Math.max(50,2*(performance.now()-last)))
  }
  function schedule(){
    if(timer)return
    const wait=interval-(performance.now()-last)
    if(wait<=0)paint()
    else timer=setTimeout(paint,wait)
  }
  function cancel(){
    clearTimeout(timer)
    output=null
  }
  function finish(){
    // Even without a pending delta, code still needs its final syntax highlighting.
    if(timer||node.querySelector('pre,table,span[data-equation]'))paint(true)
    cancel()
  }
  return {schedule,cancel,finish}
}
// Match across inline Markdown elements without modifying links, code or copy text.
function messageRanges(message,pattern){
  const nodes=[]
  let text=''
  function collect(node){
    if(node.nodeType===Node.TEXT_NODE){
      nodes.push({node,start:text.length})
      text+=node.data
    }else if(node.nodeType===Node.ELEMENT_NODE&&node.nodeName!=='BUTTON'&&!node.matches('.message-actions,.media-bar,.code-toolbar')){
      for(const child of node.childNodes)collect(child)
      if(node.matches('br,p,li,pre,td,th,h1,h2,h3,h4,h5,h6'))text+=' '
    }
  }
  collect(message)
  const ranges=[]
  let i=0
  for(const match of text.matchAll(pattern)){
    const end=match.index+match[0].length
    while(nodes[i+1]?.start<=match.index)i++
    const range=new Range()
    range.setStart(nodes[i].node,match.index-nodes[i].start)
    while(nodes[i+1]?.start<end)i++
    range.setEnd(nodes[i].node,end-nodes[i].start)
    ranges.push(range)
  }
  return ranges
}
function revealSearchCode(region){
  const body=region.querySelector('.code-body')
  if(region.inert){
    region.previousElementSibling.querySelector('.code-fold').dataset.override='false'
    body.style.marginTop=''
    syncCodeFold(body)
  }
  // Search must measure the final layout, including a just-opened block.
  for(const a of [...region.getAnimations(),...body.getAnimations()])a.finish()
}
function locateMessage(query,hit){
  codeColors.clearSearch()
  historyPages.ensure(hit?m=>messageIdentity.key(m)===hit.key:null)
  const pattern=new RegExp(query.split(/\s+/).map(RegExp.escape).join('\\s+'),'giu')
  const messages=Array.from(article.querySelectorAll('.question,.answer')).reverse()
  for(const message of messages){
    if(hit&&message.dataset.messageKey!==hit.key)continue
    const ranges=messageRanges(message,pattern)
    if(!ranges.length)continue
    revealMessage(message)
    const highlight=new Highlight()
    const regions=new Set()
    for(const range of ranges){
      const file=range.startContainer.parentElement.closest('.sent-file')
      if(file){file.open=true;file.getAnimations({subtree:true}).forEach(a=>a.finish())}
      const region=range.startContainer.parentElement.closest('.code-region')
      if(region)regions.add(region)
      highlight.add(range)
    }
    for(const region of regions)revealSearchCode(region)
    CSS.highlights.set('search-hit',highlight)
    const range=ranges[0],inside=range.startContainer.parentElement.closest('.sent-file pre')
    if(inside){
      const target=range.getBoundingClientRect(),box=inside.getBoundingClientRect()
      inside.scrollTop+=target.top-box.top-inside.clientHeight/2
    }
    const rect=range.getClientRects()[0]
    if(!rect)return
    const viewport=feed.getBoundingClientRect()
    feed.scrollTop+=rect.top+rect.height/2-viewport.top-viewport.height/2
    const scroll=range.startContainer.parentElement.closest('pre,table')
    if(scroll)scroll.scrollLeft+=rect.left-scroll.getBoundingClientRect().left-scroll.clientWidth/2
    return
  }
  if(hit)note('当前会话中未找到这条消息')
  else bottom()
}
async function changeVersion(operation,anchor){
  if(!ready||busy||opening||submitting||insights.working||chat.unlinked)return
  const sending=operation.action==='retry'||operation.action==='edit'&&operation.role==='user'
  if(sending&&!model)return note('请先选择模型')
  if(sending&&assistantUI.missing())return assistantUI.show()
  const source=chat
  const mark=historyPages.questionAnchor(anchor)
  opening=true;ready=false;update()
  let result
  try{
    const request={...operation,id:source.id}
    result=await call('messageVersion',request)
    if(result.confirm){
      if(!await ask('retryTools',source.title)||chat!==source)return
      result=await call('messageVersion',{...request,confirmed:true})
    }
    if(result.reload)throw Error(result.error)
    if(result.chat?.id!==source.id||chat!==source)throw Error('会话已切换')
    output?.cancel();live=status=null;stream=''
    ;({chat,model,models,info}=result)
    preferencesUI.load(info.preferences)
    note();showModel()
    render(result.messages,false,null,null,!!mark)
    const q=mark&&historyPages.questionAt(mark.index)
    if(q){
      feed.scrollTop+=q.getBoundingClientRect().top-mark.top
      motion.reveal(operation.role==='assistant'?q.nextElementSibling?.nextElementSibling||q:q,3,155)
    }
    insights.refresh()
  }catch(e){
    // Validation errors leave the original editor and its file objects intact.
    if((result?.reload||result?.chat)&&chat?.id===source.id){
      opening=false
      await openChat(source.id,source.mode,source.folder,true,false)
      if(!ready)return
    }
    fail(e)
    return
  }finally{if(opening){opening=false;ready=true;update()}}
  if(result.replay)await submit(result.replay)
  return result
}
async function branchMessage(m,action,text,images,attachmentLayout,fork=false){
  if(!ready||busy||opening||chat.unlinked)return
  if(!fork&&(action==='retry'||action==='edit')){
    const anchor=[...article.querySelectorAll('[data-entry]')].find(n=>n.dataset.entry===m.entryId)
    return changeVersion({role:m.role,timestamp:m.timestamp,entryId:m.entryId,action,text,images,attachmentLayout},anchor)
  }
  if(fork&&(submitting||insights.working||!model||assistantUI.missing()))return note('请等待会话空闲并选择可用的助手和模型')
  const source=chat
  opening=true;ready=false;update()
  let result
  try{
    const request={id:source.id,role:m.role,timestamp:m.timestamp,entryId:m.entryId,action,text,images,attachmentLayout,fork}
    result=await call('messageBranch',request)
    if(result.confirm){
      if(!await ask('retryTools',source.title)||chat!==source){ready=true;return}
      result=await call('messageBranch',{...request,confirmed:true})
    }
  }catch(e){ready=true;fail(e);return}
  finally{opening=false;update()}
  await openChat(result.id,source.mode,source.folder,true)
  if(result.replay&&chat?.id===result.id&&ready&&!busy&&!submitting)await submit(result.replay)
}
function editMessage(n,bar,m,text){
  if(!ready||busy||chat.unlinked)return
  const existing=article.querySelector('.message-editor')
  if(existing)return existing.querySelector('textarea').focus()
  const user=m.role==='user'
  const form=el('form','message-editor'),field=el('textarea',''),footer=el('div','edit-actions')
  field.value=text
  field.ariaLabel=user?'编辑消息':'编辑回答'
  function close(){
    form.remove();n.hidden=bar.hidden=false
    bar.querySelector('.edit-message:not([hidden]),.message-more')?.focus({preventScroll:true})
  }
  const cancel=button(null,'取消',close),save=button(null,user?'发送':'保存')
  cancel.type='button';save.type='submit';save.classList.add('primary')
  footer.append(el('span','','原版本会保留'),cancel,save)
  form.append(field,footer)
  const send=user?sentAttachments.editor(m,text,form,field,save):()=>branchMessage(m,'edit',field.value)
  if(user){
    const choices=el('select','edit-destination')
    choices.ariaLabel='发送位置'
    choices.add(new Option('当前会话','current'))
    choices.add(new Option('在新会话中发送','fork'))
    footer.insertBefore(choices,cancel)
    save.textContent='保存并发送'
    form.onsubmit=e=>{e.preventDefault();if(!save.disabled)send(choices.value==='fork')}
  }else form.onsubmit=e=>{e.preventDefault();if(!save.disabled)send()}
  if(!user){
    field.oninput=()=>{save.disabled=!field.value.trim()||field.value===text}
    field.oninput()
  }
  field.onkeydown=e=>{
    if(e.isComposing)return
    if(e.key==='Escape'){e.preventDefault();close()}
    if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();form.requestSubmit()}
  }
  n.before(form);n.hidden=bar.hidden=true
  field.focus();field.setSelectionRange(field.value.length,field.value.length)
  field.scrollIntoView({block:'nearest'});motion.reveal(form,4,150)
}
function copyButton(label,readText){
  let reset
  const copy=button('copy','',async()=>{
    await call('copy',readText())
    clearTimeout(reset)
    copy.replaceChildren(icon('check'));copy.ariaLabel='已复制'
    reset=setTimeout(()=>{copy.replaceChildren(icon('copy'));copy.ariaLabel=label},1400)
  })
  copy.ariaLabel=label
  return copy
}
let errorSequence=0
function errorDisclosure(issue,prefix='',open=false){
  const box=el('div','request-error'),head=el('div','error-heading')
  const toggle=button(null,'',()=>expand(toggle.ariaExpanded!=='true',true))
  toggle.className='error-toggle'
  const label=el('span','',prefix+issue.message+' · ')
  label.append(el('span','error-code',issue.codes))
  toggle.append(label,icon('chevron-right'))
  const raw=el('div','error-original')
  raw.id='error-original-'+(++errorSequence)
  raw.ariaLabel='原始报错信息'
  toggle.setAttribute('aria-controls',raw.id)
  head.append(toggle)
  box.append(head,raw)
  function expand(show,interactive=false){
    toggle.ariaExpanded=String(show)
    raw.hidden=!show
    if(show&&!raw.firstChild){
      // Never interpret provider output as Markdown or HTML.
      const pre=el('pre','',issue.raw||'未收到原始报错信息')
      const copy=copyButton('复制错误信息',()=>prefix+issue.text+(issue.raw?'\n\n'+issue.raw:''))
      copy.className='copy-error'
      raw.append(pre,copy)
    }
    if(show&&interactive){
      raw.scrollIntoView({block:'nearest'})
      motion.reveal(raw,3,155)
    }
  }
  expand(open)
  return box
}
function copyMessage(text,label){
  const copy=copyButton(label,()=>text)
  copy.className='copy-message'
  return copy
}
messageLayout.init()
function messageActions(n,m,text){
  const user=m.role==='user'
  const bar=el('div','message-actions'+(user?' user-actions':''))
  if(m.entryId)bar.dataset.entry=m.entryId
  for(const v of m.versions||[]){
    const pager=el('span','message-versions')
    const label=v.role==='user'?'问题':'回答'
    function arrow(step){
      const b=button(step<0?'chevron-left':'chevron-right','',()=>changeVersion({
        action:'switch',role:v.role,user:v.user,version:v.version,step
      },bar))
      b.disabled=v.at+step<0||v.at+step>=v.count
      b.ariaLabel=(step<0?'上一版':'下一版')+label
      return b
    }
    const count=el('span','version-count',(v.at+1)+' / '+v.count)
    count.dataset.tip=[label+'版本',m.model,m.timestamp&&new Date(m.timestamp).toLocaleString()].filter(Boolean).join(' · ')
    pager.append(arrow(-1),count,arrow(1))
    bar.append(pager)
  }
  function add(glyph,label,fn){
    const b=button(text?null:glyph,'',fn)
    b.actionGlyph=glyph
    b.ariaLabel=label;bar.append(b)
    return b
  }
  if(text){
    bar.append(copyMessage(text,user?'复制消息':'复制回答'))
    if(user){
      const refs=messageCitations(m.attachmentLayout),id=chat.id
      if(refs.length)add('book-open','知识库引用 · '+refs.length,()=>showCitations(id,refs))
    }
    const excerpt=()=>{
      const s=getSelection()
      return n&&s&&n.contains(s.anchorNode)&&n.contains(s.focusNode)&&s.toString().trim()||text
    }
    add('quote','引用消息',()=>{
      const chosen=excerpt()
      attachmentUI.quoteMessage(chat,n?.dataset.favoriteVersion||n?.dataset.messageKey,user&&chosen===text?n?.authored??text:chosen,m.role)
      input.focus()
    })
    if(m.entryId)n.sideAnchor={entryId:m.entryId,role:m.role,timestamp:m.timestamp,text:n.authored??text}
    add('messages-square','在侧边聊天中打开',()=>{
      const chosen=excerpt(),body=n.authored??text
      return window.piWorkspace.side(user&&chosen===text?body:chosen,n.sideAnchor)
    })
    if(m.entryId&&(!user||n.authored?.trim()))add('pin','压缩时保留原文',()=>{
      const selected=excerpt()
      window.piWorkspace.preserve(m.entryId,user&&selected===text?n.authored:selected)
    })
    if(user&&n.authored?.trim())add('brain','保存为记忆',()=>memorySuggestions.suggest(n,n.authored,true))
    add('pencil',user?'编辑消息':'编辑回答',()=>editMessage(n,bar,m,text)).className='edit-message'
  }
  add(user?'send':'refresh-cw',user?'重新发送':'重新生成',()=>branchMessage(m,'retry'))
  if(!user&&text&&m.entryId)add('bot','使用其他模型重新生成',()=>{
    const owner=chat.id,d=insights.dialog('使用其他模型重新生成','usage-dialog temporary-model')
    d.append(el('small','work-muted','仅此回答使用所选模型。原问题、上下文和附件将发送给所选服务。'))
    const choices=preferencesUI.visible().filter(t=>t.id!==model?.id||t.provider!==model?.provider)
    if(!choices.length)d.append(el('p','','当前模式没有其他可用模型。'))
    for(const t of choices){
      d.append(button('bot',(t.group||t.provider)+' · '+(t.name||t.id),()=>{
        d.close()
        if(chat.id!==owner||!bar.isConnected)return
        changeVersion({role:m.role,timestamp:m.timestamp,entryId:m.entryId,action:'retry',temporaryModel:{provider:t.provider,id:t.id}},bar).catch(fail)
      }))
    }
    d.showModal()
  })
  if(!user&&text)add('refresh-cw','在新会话中重新生成',()=>branchMessage(m,'retry',undefined,undefined,undefined,true))
  if(!user&&text)add('git-branch','创建分支',()=>branchMessage(m,'branch'))
  if(m.entryId){
    const children=info.library.chats.filter(c=>c.parentChat===chat.id&&c.parentEntry===m.entryId)
    if(children.length)add('git-fork','查看分支 · '+children.length,()=>{
      const d=insights.dialog('从这条消息创建的分支','usage-dialog')
      for(const child of children)d.append(button('git-branch',child.title,()=>{d.close();openChat(child.id)}))
      d.showModal()
    })
  }
  if(text){navigation.actions(bar,m,n);messageLayout.setup(bar,m.role,chat.mode)}
  return bar
}
function elapsedLabel(ms){
  const tenths=Math.round(ms/100)
  if(tenths<1)return '用时不足 0.1 秒'
  if(tenths<600)return '用时 '+(tenths/10).toFixed(1)+' 秒'
  const seconds=Math.round(ms/1000)
  return '用时 '+Math.floor(seconds/60)+' 分 '+seconds%60+' 秒'
}
function timeNode(cls,stamp,prefix=''){
  const node=el('time',cls,prefix+chatTurns.clock(stamp))
  node.dateTime=new Date(stamp).toISOString()
  return node
}
function setSentTime(bar,stamp){
  if(!chatTurns.clock(stamp))return
  bar.querySelector('time')?.remove()
  bar.prepend(timeNode('sent-time',stamp))
}
function finalActions(n,m,text,time){
  const bar=messageActions(n,m,text)
  if(time?.elapsed!=null){
    const duration=el('span','turn-duration',elapsedLabel(time.elapsed))
    duration.prepend(icon('clock'));bar.append(duration)
  }
  if(time?.end!=null)bar.append(timeNode('finished-time',time.end,'完成于 '))
  return bar
}
function revealMessage(message){
  for(let d=message?.closest('details');d;d=d.parentElement?.closest('details'))d.open=true
}
function retryDetails(log,attempt){
  if(!log){
    log=el('details','retry-log')
    const summary=el('summary','answer-time')
    summary.append(icon('refresh-cw'),el('span',''))
    log.append(summary)
  }
  log.firstChild.lastChild.textContent='此前请求失败 '+attempt+' 次'
  return log
}
function failurePrefix(attempt){
  return attempt===1?'首次请求 · ':'第 '+(attempt-1)+' 次重试 · '
}
function foldProcess(work,turn,previous,out){
  if(!work.childElementCount)return
  const id=messageIdentity.key(turn.final.m)
  const process=el('details','turn-process')
  process.dataset.turnKey=id
  const label=turn.time?.elapsed==null?'用时未知':elapsedLabel(turn.time.elapsed)
  const summary=el('summary','answer-time')
  summary.append(icon('clock'),el('span','',label))
  process.append(summary,work)
  const saved=previous.get(id)
  if(saved){
    process.open=saved.open
    process.querySelectorAll('details').forEach((d,i)=>{if(saved.rows[i]!=null)d.open=saved.rows[i]})
  }else if(process.querySelector('.retry-log[open]')||!features.enabled('foldTools')||preferencesUI.active().log==='full')process.open=true
  out.append(process)
}
let transcript
historyPages.init()
function render(messages,follow=true,completed=null,running=null,positioned=false){
  historyPages.disconnect()
  codeColors.clearSearch()
  // The changed suffix may include a compacted or revised turn. Restore its
  // manual choices even when we cannot reuse the original DOM.
  const previous=new Map()
  const expandedRetries=new Set()
  if(completed)for(const log of article.querySelectorAll('.retry-log[open][data-first-error]'))
    expandedRetries.add(log.dataset.firstError)
  const expandedErrors=new Set()
  if(completed)for(const row of article.querySelectorAll('[data-error-key]:has(.error-toggle[aria-expanded=true])'))
    expandedErrors.add(row.dataset.errorKey)
  if(completed)for(const d of article.querySelectorAll('.turn-process')){
    previous.set(d.dataset.turnKey,{open:d.open,rows:Array.from(d.querySelectorAll('details'),r=>r.open)})
  }
  const overrides=new Map()
  if(completed)for(const answer of article.querySelectorAll('.answer[data-message-key],.answer[data-live-id]')){
    if(answer.querySelector('.code-toolbar [data-override]')){
      overrides.set(answer.dataset.messageKey||answer.dataset.liveId,Array.from(answer.querySelectorAll('.code-toolbar'),bar=>({
        wrap:bar.querySelector('.code-wrap[data-override]')?.ariaPressed,
        fold:bar.querySelector('.code-fold')?.dataset.override
      })))
    }
  }
  const parent=chat?.parentChat&&info.library.chats.find(c=>c.id===chat.parentChat)
  latestPoint=messages.findLast(m=>m.resumePoint?.latest)?.resumePoint
  pausedPoint=latestPoint?.paused?latestPoint:undefined
  navigation.prepare(messages)
  insights.render(messages)
  const turns=chatTurns.plan(messages,running,chat.fallbacks||{})
  const identity=JSON.stringify([chat.id,chat.mode,chat.assistantHistory,chat.fallbacks,parent?.id,parent?.title,
    chat.parentEntry,info.library.chats.filter(c=>c.parentChat===chat.id).map(c=>[c.id,c.title,c.parentEntry])])
  const records=[]
  if(completed&&transcript?.identity===identity&&!article.querySelector('.message-editor')){
    for(const old of transcript.records){
      const turn=turns[records.length]
      // Compaction can move an old placeholder into the always-visible tail.
      if(old.gap&&!historyPages.canPage(old.gap.start,turns.length))break
      if(!chatTurns.reusable(old.turn,turn)||old.last?.parentNode!==article)break
      records.push({...old,turn})
    }
    // An invalidated message halfway through a gap invalidates the whole page.
    const gap=records.at(-1)?.gap
    if(gap&&transcript.records[records.length]?.gap===gap)records.length=gap.start
  }
  const boundary=records.at(-1)?.last
  if(boundary){
    while(article.lastChild!==boundary)article.lastChild.remove()
  }else article.replaceChildren()
  const batch=document.createDocumentFragment()
  if(parent&&!boundary){
    const back=button('corner-left-up','来自 '+parent.title,async()=>{
      const entry=chat.parentEntry
      await openChat(parent.id)
      if(chat.id!==parent.id||!entry)return
      historyPages.ensure(m=>m.entryId===entry)
      const anchor=[...article.querySelectorAll('[data-entry]')].find(n=>n.dataset.entry===entry)
      if(anchor)anchor.scrollIntoView({block:'center'})
      else note('原消息不在当前版本中')
    })
    back.className='branch-origin'
    batch.append(back)
  }
  const state={messages,completed,previous,overrides,expandedErrors,expandedRetries}
  historyPages.append(turns,records,batch,state,follow||positioned||!!boundary)
  state.completed=null
  article.append(batch)
  transcript={identity,records,state}
  insights.metrics()
  memorySuggestions.refresh()
  changeUI.summary()
  by('directory').hidden=!messages.length
  if(follow)bottom()
  historyPages.watch()
}
function renderTurn(turn,{messages,completed,previous,overrides,expandedErrors,expandedRetries},out,activity=insights.activity){
  activity.reset()
  const work=document.createDocumentFragment()
  let parent=turn.final?work:out,retries
  for(const step of turn.steps){
    const {m,text,fallback,tools}=step
    const interrupted=m.role==='interruption'||m.role==='assistant'&&(m.errorMessage||['aborted','error'].includes(m.stopReason))
    if(fallback||m.role==='compaction'||m.role==='assistant'&&text.trim())activity.boundary()
    if(fallback){
      parent.append(el('div','status','备用模型 · '+chat.fallbacks[text]))
      continue
    }
    if(m.role==='user'){
      const question=sentAttachments.render(m,text)
      question.dataset.messageKey=messageIdentity.key(m)
      question.authored=uxRules.split(text,m.attachmentLayout).question
      const bar=messageActions(question,m,text)
      setSentTime(bar,m.timestamp)
      out.append(question,bar)
      continue
    }
    if(step.retryIndex){
      if(step.retryIndex===1){
        retries=retryDetails(null,1)
        retries.dataset.firstError=messageIdentity.key(m)
        retries.open=expandedRetries.has(retries.dataset.firstError)||expandedRetries.has(m.liveId)
        parent.append(retries)
      }else retryDetails(retries,step.retryIndex)
    }
    let target=step.retryIndex?retries:parent
    insights.beforeMessage(m,target)
    const final=step===turn.final
    if(final){
      foldProcess(work,turn,previous,out)
      target=parent=out
    }
    if(m.role==='assistant'&&text){
      // Keep the last delta fading while the completed reply gains its actions.
      const reuse=completed&&m===messages.at(-1)&&text===stream&&!completed.querySelector('.message-actions')
      const n=reuse?completed:el('div','answer')
      n.dataset.messageKey=messageIdentity.key(m)
      if(final){
        n.authored=text
        const author=chat?.assistantHistory?.find(a=>m.timestamp<=a.until)
        if(author)n.dataset.originalAuthor=author.name
        else delete n.dataset.originalAuthor
      }
      if(!reuse)markdown(n,text)
      const choices=overrides.get(n.dataset.messageKey)||overrides.get(m.liveId)
      if(choices)n.querySelectorAll('.code-toolbar').forEach((bar,i)=>{
        const {wrap,fold}=choices[i]||{}
        if(wrap!=null){
          const b=bar.querySelector('.code-wrap')
          b.dataset.override=''
          setCodeWrap(b,wrap==='true')
        }
        if(fold!=null){
          bar.querySelector('.code-fold').dataset.override=fold
          syncCodeFold(bar.nextElementSibling.querySelector('.code-body'))
        }
      })
      n.className='answer '+(final?'final-answer':'progress-answer')
      if(final){
        if(turn.complete)n.classList.add('complete-answer')
        n.append(finalActions(n,m,text,turn.time))
      }
      target.append(n)
    }
    for(const tool of tools.values())activity.register(tool,node=>target.append(node),turn.active&&turn.last===step&&!interrupted)
    if(interrupted){
      activity.boundary()
      const issue=chatError(m,{paused:m.resumePoint?.paused})
      const key=messageIdentity.key(m)
      const error=errorDisclosure(issue,step.retryIndex?failurePrefix(step.retryIndex):'',expandedErrors.has(key)||expandedErrors.has(m.liveId))
      error.classList.add('status')
      error.dataset.errorKey=key
      const actions=el('div','error-actions')
      if(!step.retryIndex&&m.resumePoint&&!m.resumePoint.paused)actions.append(continueButton(()=>continueTask(m.resumePoint)))
      // A stopped tool call can have progress text but no final-answer toolbar.
      if(!final&&step===turn.last&&!turn.active&&m.role==='assistant')actions.append(messageActions(null,m,''))
      if(actions.childElementCount)error.append(actions)
      target.append(error)
      if(issue.auth)target.append(button('key-round','打开登录与模型设置',settings))
    }
  }
}
async function finish(checkThreshold=true,predictionId,resuming=false,scanMemory=false){
  const owner=chat.id,turnChat=chat
  let entryId
  try{
    // Start independent reads together, without holding up rendering or
    // starting a paid prediction before queue and compaction checks.
    const history=call('history')
    const metadata=predictionId&&features.enabled('predictions')?call('info').catch(()=>null):null
    const messages=await history
    if(owner!==chat.id||opening)return
    const follow=following()
    const prior=scanMemory?[...article.querySelectorAll('.question[data-message-key]')].at(-1)?.dataset.messageKey:null
    render(messages,follow,live)
    if(scanMemory)void memorySuggestions.scan(prior)
    // A fast reply can finish while the newly saved row is still unfolding.
    const alreadyFirst=info.library.chats[0]?.id===chat.id
    const latest=(await metadata)??await call('info')
    if(owner!==chat.id||opening)return
    info=latest
    if(!alreadyFirst||info.library.chats[0]?.id!==chat.id)recent()
    entryId=messages.at(-1)?.entryId
  }
  finally{
    if(owner===chat.id&&!opening){
      busy=false
      const recovered=resuming?null:navigation.recover()
      update()
      const refreshed=insights.refresh(checkThreshold)
      syncHistory()
      // Let queue recovery and any automatic compaction take precedence.
      if(entryId&&predictionId&&features.enabled('predictions')){
        void Promise.all([recovered,refreshed]).then(()=>{
          if(chat===turnChat)return composerPrediction.start(predictionId,entryId)
        }).catch(()=>{})
      }
    }
  }
}
window.pi.listen(async e=>{
  if(e.type==='profile-sync-notice')return note(e.message)
  if(e.type==='mode-preferences')return preferencesUI.load(e.snapshot)
  if(e.type==='primary-restored'){if(!e.chatId||e.chatId===chat?.id){model=e.model;showModel()}return}
  if(e.type==='cu-enabled'&&e.id===chat?.id)return computerUI.sync()
  if(e.type==='cu-settings'){computerUI.sync();return pluginStore.refreshSettings()}
  if(e.type==='plugin-state'||e.type==='plugin-progress')return pluginStore.receive(e)
  if(e.type==='attachment-settled'){void window.piAsk?.settle(e.id,e.failed||e.aborted);return attachmentUI.recover(e.id,e.failed)}
  if(e.type==='prediction-clear')return composerPrediction.invalidate(e.chatId)
  if(e.chatId&&e.chatId!==chat?.id)return
  if(e.type==='cu-progress'){
    showComputerProgress(e.budget)
    if(busy&&slashMenu.mode()!=='btw')by('send').ariaLabel=e.budget?'停止生成':'停止生成 Esc'
    return
  }
  if(e.type==='cu-takeover'){
    try{await remindersUI.play({tone:'system',volume:e.volume})}
    catch(error){console.warn('无法播放系统接管提示音',error)}
    return
  }
  if(e.type==='freefall-progress')return freefallUI.progress(e)
  if(e.type==='cu-state'&&status){status.textContent=e.message;return}
  if(e.type==='cu-retry'&&status){status.textContent='模型连接中断，正在重试当前请求，保留已完成的操作…';return}
  // Tools and retries may move the live node or reset stream in their handlers.
  if(output&&(['answer-end','answer-start','done','failure','fallback'].includes(e.type)||
    e.type==='run-phase'&&e.phase==='auto_retry_start'))output.finish()
  navigation.event(e)
  insights.event(e)
  changeUI.event(e)
  if(e.type==='session-created'){
    if(e.chat.id!==chat?.id||info.library.chats.some(c=>c.id===e.chat.id))return
    if(!chat.title){personal.clear(personal.key(chat),input.value);chat.title=e.chat.title;active(chat.title);personal.keep()}
    info.library.chats.unshift(e.chat)
    recent({createdId:e.chat.id})
    return
  }
  if(e.type==='assistants-changed'){
    await refreshLibrary()
    assistantUI.sync()
    return
  }
  if(e.type==='account-changed'){
    if(info)showAccount(e.account)
    return
  }
  if(e.type==='backup-progress')return backupProgress(e.progress)
  if(e.type==='backup-imported'){
    composerPrediction.invalidate()
    navigation.event({type:'tasks',...await call('taskState')})
    if(e.ui)applyBackupUI(e.ui)
    if(e.settings)remindersUI.sync(e.settings)
    const next=await call('info')
    if(e.kind==='config'){
      info.attachmentLimit=next.attachmentLimit
      by('attachment-summary')?.sync(true)
    }
    const entry=next.library.chats.find(c=>c.id===chat?.id)
    const folder=next.library.folders.includes(chat?.folder)?chat.folder:next.root
    await openChat(entry?.id||null,next.mode,folder,true,false)
    if(modal.open&&modal.classList.contains('library'))renderLibrary()
    return
  }
  if(e.type==='reminder-settings')return remindersUI.sync(e.settings)
  if(e.type==='reminder-sound'){
    try{await remindersUI.play(e)}
    catch(error){console.warn('提示音播放失败',error);await remindersUI.play({...e,tone:'soft'})}
    return
  }
  if(e.type==='settings-synced'){
    applyBackupUI(e.ui)
    info.attachmentLimit=e.limit
    by('attachment-summary')?.sync(true)
    navigation.event({type:'limit',limit:e.concurrency})
    return
  }
  if(e.type==='attachment-limit'){
    if(info)info.attachmentLimit=e.limit
    by('attachment-summary')?.sync()
    return
  }
  if(e.type==='providers-changed'){providersChanged=true;syncHistory();return}
  if(e.type==='title-model-changed')return by('title-model-settings')?.sync(await call('titlePreference'))
  if(e.type==='update-status'){showUpdateStatus(e.state);return}
  if(e.type==='library-changed'){
    // Rebuilding the sidebar closes its menu and would discard a rename in progress.
    if(e.generatedTitle&&by('session-menu')){
      by('session-menu').addEventListener('beforetoggle',()=>queueMicrotask(()=>refreshLibrary()),{once:true})
      return
    }
    await refreshLibrary()
    if(e.reload&&(opening||e.reload===chat?.id)){
      pendingReload=e.reload
      syncHistory()
    }
    return
  }
  if(e.type==='purged'){personal.purge(e.ids);return}
  if(e.type==='trash-changed'){refreshLibrary();return}
  if(e.type==='failure'){
    void window.piAsk?.settle(chat.id,true)
    attachmentUI.recover(chat.id,true)
    const issue=chatError(e.error,{local:'PI_ENGINE_EXIT'})
    const inline=busy&&status?.isConnected
    if(inline){
      const error=errorDisclosure(issue)
      if(e.resumeId){
        const owner=chat.id
        const reconnect=continueButton(async()=>{
          if(chat.id!==owner||busy||opening||submitting)return
          await openChat(owner,chat.mode,chat.folder,true)
          if(ready&&chat.id===owner)await continueTask({id:e.resumeId,latest:true})
        })
        reconnect.dataset.reconnect=''
        error.append(reconnect)
      }
      status.classList.remove('thinking');status.replaceChildren(error)
    }
    busy=ready=false;navigation.recover();update()
    if(!inline&&!sessionStatus.preparing)note(errorDisclosure(issue))
    return
  }
  if(!busy)return
  if(e.type==='fallback'){
    model=e.model;chat.fallbacks=e.fallbacks
    if(chat.id!==e.chatId)return
    showModel();if(status)status.textContent='主模型请求失败，正在切换到备用模型 · '+model.name;return
  }
  if(e.type==='turn-start'){
    if(e.queued){
      const question=sentAttachments.render({content:[]},e.queued)
      const bar=el('div','message-actions user-actions')
      bar.append(copyMessage(e.queued,'复制消息'))
      status.before(question,bar)
      insights.start()
    }
    const bar=[...article.querySelectorAll('.user-actions')].at(-1)
    if(bar)setSentTime(bar,e.timestamp)
    return
  }
  if(e.type==='answer-start'){
    if(live.dataset.liveId&&live.dataset.liveId!==e.liveId){
      live=el('div','answer progress-answer')
      status.before(live)
    }
    stream=''
    live.dataset.liveId=e.liveId
    return
  }
  if(e.type==='answer-end'&&e.calls?.length&&!stream)live.remove()
  if(e.type==='done'){
    void window.piAsk?.settle(chat.id,e.aborted||e.failed||e.budgetError)
    attachmentUI.recover(chat.id,!e.aborted&&(e.failed||e.budgetError))
    const owner=chat.id,success=!e.failed&&!e.aborted&&!e.budgetError
    const source=chat
    await finish(success&&!e.skipThreshold,success&&!e.paused?e.predictionId:null,!!e.autoResume,success&&!e.paused&&!e.autoResume)
    if(e.autoResume&&chat===source&&!busy&&!opening&&!submitting&&ready){
      note('服务暂时不可用，正在从中断处继续…')
      await continueTask({...e.autoResume,latest:true})
    }
    if(e.budgetError&&chat.id===owner&&!busy)attachmentUI.warn(e.budgetError)
    return
  }
  if(e.type==='text'){
    if(!e.delta)return
    if(e.liveId&&live.dataset.liveId&&live.dataset.liveId!==e.liveId)return
    if(!output){
      status.classList.remove('thinking')
      if(e.liveId)live.dataset.liveId=e.liveId
      output=streamOutput(live)
    }
    const label=features.enabled('runStatus')?'正在生成…':''
    if(status.textContent!==label)status.textContent=label
    stream+=e.delta
    output.schedule()
  }
})
function continueButton(run){
  const b=button('play','继续',()=>Promise.resolve().then(run).catch(fail))
  b.className='continue-task'
  b.disabled=busy||submitting||continuing||!ready
  return b
}
function startStream(assistant){
  pausedFollow=false;jumpLatest.hidden=true
  output?.cancel()
  stream='';live=el('div','answer progress-answer')
  status=el('div','status thinking',(assistant?assistant+' ':'')+'正在思考…')
}
async function continueTask(point=pausedPoint){
  if(!point||!ready||busy||submitting||continuing||opening||chat.unlinked)return
  if(!model)return note('请先选择已启用的模型')
  if(assistantUI.missing())return assistantUI.show()
  if(model.tools===false&&point.needsTools)return note('请切回支持工具的模型后继续任务')
  const source=chat
  continuing=true;update()
  let versionToken
  try{
    if(!point.latest){
      if(!await ask('continueBranch',source.title)||chat!==source||busy||opening)return
      const result=await changeVersion({entryId:point.id,action:'continue',confirmed:true})
      if(!result||!ready||chat.id!==source.id)return
      versionToken=result.versionToken
    }
    const owner=chat.id
    startStream(assistantUI.current()?.name||assistantName(model))
    try{
      busy=submitting=true;update();note()
      article.append(live,status)
      insights.start();bottom()
      await call('prompt',{owner,resumeId:point.id,autoToken:point.token,versionToken,cuMotion:features.enabled('motion'),
        warmPrediction:features.enabled('predictions')})
    }catch(e){
      output?.cancel()
      live.remove();status.remove()
      busy=false
      if(versionToken){
        submitting=false
        await openChat(owner,chat.mode,chat.folder,true,false)
        return fail(e)
      }
      const error=errorDisclosure(chatError(e,{local:'PI_SEND_FAILED'}))
      error.append(continueButton(()=>continueTask({id:point.id,latest:true})))
      note(error)
    }finally{submitting=false}
  }catch(e){fail(e)}
  finally{continuing=false;update()}
}
async function dispatchDraft(action){
  if(busy&&attachmentUI.retrieval.has(chat?.id))return note('请等待当前回答结束，或取消本次资料限定后再排队')
  if(window.piAsk?.pending().length){
    if(busy)return note('请等当前任务结束后再发送网页标注')
    if(slashMenu.mode()||slashMenu.tags.length)return note('请单独发送网页标注或斜杠指令')
  }
  const mode=slashMenu.mode(),tags=slashMenu.tags,owner=chat,draft=input.value
  if(!ready||submitting||!owner)return
  if(attachmentUI.retrieval.get(owner.id)?.only&&(mode||tags.length||window.piAsk?.pending().length))return note('限定资料提问请移除斜杠指令、标签和网页标注')
  const command=!mode&&draft.match(/^[/／](?:compact|压缩)(?:\s+([\s\S]*))?$/i)
  if(command){
    slashMenu.close()
    if(tags.length||files.length)return note('请单独使用压缩指令，附件和标签不会随压缩发送')
    if(await insights.runCompact(command[1]?.trim()||'')&&owner===chat&&draft===input.value){
      input.value='';input.dispatchEvent(new Event('input',{bubbles:true}))
    }
    return
  }
  if(slashMenu.guardSend())return
  if(mode==='goal'){
    if(!draft.trim())return note('请描述目标和完成条件')
    return slashMenu.setGoal(draft.trim())
  }
  if(busy&&mode!=='btw'){
    if(tags.length||owner.goal)return note('请等当前任务结束后发送带标签的消息，或使用旁问')
    if(files.length||mode)return note('排队和追加仅支持纯文字，请保留附件至本轮结束')
    return inlineQueue.send(draft,action||preferencesUI.active().during)
  }
  if(!mode&&!tags.length&&!owner.goal)return submit()
  if(!draft.trim()&&!slashMenu.optional&&!files.length&&!window.piAsk?.pending().length)return input.focus()
  if(!model)return by('model').click()
  if(!attachmentUI.validate()||exceedsLimit(attachmentSize(files)))return
  if(mode&&!slashActions.available(mode))return note('当前会话不可使用该指令')
  const selected=[...files],extra=[]
  const same=()=>owner===chat&&draft===input.value&&selected.length===files.length&&selected.every((f,i)=>f===files[i])&&
    tags.length===slashMenu.tags.length&&tags.every((t,i)=>t===slashMenu.tags[i])
  const add=(name,body)=>{
    const payload='\n\n附件 '+name+'\n'+body
    extra.push({name,body,payload,size:new TextEncoder().encode(payload).length})
  }
  if(owner.goal&&!attachmentUI.retrieval.get(owner.id)?.only)add('会话目标.md',owner.goal)
  const skills=tags.filter(t=>t.skill)
  if(skills.length){
    const enabled=await call('resources',{op:'slashSkills',id:owner.id,value:skills.map(t=>t.skill)})
    if(!same()||submitting)return
    for(const t of skills){
      const skill=enabled.find(v=>v.id===t.skill)
      if(!skill)return note('技能已停用或移除，请检查标签 · '+t.name)
      add('技能 · '+skill.title+'.md','请在本次任务中应用以下技能。\n'+skill.body)
    }
  }
  if(extra.length+files.length>32)return note('技能、目标和附件合计最多 32 项')
  if(exceedsLimit(attachmentSize([...files,...extra])))return
  if(['btw','plan','review'].includes(mode)){
    if(files.some(f=>f.originalTarget))return note('原文件请在主对话发送，或先转换为文字或图片')
    const question=draft.trim()||(mode==='review'?'请审查全部变更。':'请分析附件。')
    const {message,attachmentLayout}=uxRules.compose(question,[...files,...extra],draft)
    const images=files.filter(f=>f.image).map(f=>({type:'image',mimeType:f.image.slice(5,f.image.indexOf(';')),data:f.image.split(',')[1]}))
    return slashActions.side(mode,message,images,attachmentLayout.files.filter(f=>f.path&&!f.pathOnly),plan=>{
      if(!same()||!ready||busy||submitting)return note('会话或草稿已变化，请重新确认计划')
      return submit(null,extra,'请按已确认的计划执行。\n任务：'+draft.trim()+'\n计划：\n'+plan)
    },()=>{
      if(!same())return
      input.value='';files=[];slashMenu.restore();attachments();personal.keep()
    })
  }
  if(!busy&&!submitting)return submit(null,extra,mode==='init'?
    '请检查当前项目及已有开发规范，生成或补充项目根目录的 AGENTS.md，保留已有约定。\n'+draft.trim():null)
}
async function submit(replay,extra=[],instruction){
  if(busy)return replay?.webReport||replay?.retrieval?.downloadBatch?undefined:call('abort')
  if(chat?.unlinked)return note('请先右键项目关联文件夹')
  const draftId=chat&&personal.key(chat)
  const draft=input.value
  if(!replay&&!instruction&&!attachmentUI.retrieval.get(chat?.id)?.only&&freefallUI.route(draft))return
  const originalTags=slashMenu.tags
  if(!replay&&window.piAsk?.staleReference())return note('引用的网页已关闭或发生变化，请移除后重新引用')
  const web=replay?undefined:window.piAsk?.prepare()
  if(web?.ids.length)extra=[...extra,...web.parts]
  if(!replay&&extra.length+files.length>32)return note('网页标注和附件合计最多 32 项')
  const raw=replay?.message??[instruction??draft.trim(),web?.question].filter(Boolean).join('\n\n')
  if(!ready||(!raw&&!(replay?replay.images.length:files.length)))return
  const attachmentBytes=replay?.attachmentBytes??attachmentSize([...files,...extra])
  if(exceedsLimit(attachmentBytes))return
  if(!model){
    if(models.length)return by('model').click()
    note('尚未发送，草稿已保留。请先连接模型。')
    return connectProvider()
  }
  if(assistantUI.missing())return assistantUI.show()
  if(!replay&&!attachmentUI.validate())return
  const assistant=assistantUI.current()?.name||assistantName(model)
  const selected=replay?[]:[...files],images=replay?.images??[]
  let message=raw||'请分析附件。'
  const title=((replay?.attachmentLayout?.plain??raw)||selected[0]?.name||replay?.attachmentLayout?.files?.[0]?.name||'图片').slice(0,42)
  const owner=chat.id,originalTitle=chat.title
  let optimistic=[],request
  const submission={saved:!!originalTitle,mode:chat.mode,detached:false}
  if(!replay)personal.keep()
  submitting=true;busy=true;update();note()
  try{
    if(selected.length||extra.length)await call('attachmentBudget',{id:owner,total:attachmentUI.estimate(raw).total+Math.ceil(attachmentSize(extra)*.4)})
    const originals=selected.some(f=>f.originalTarget)?await attachmentUI.originals(selected):undefined
    if(!replay&&(chat.id!==owner||selected.length!==files.length||selected.some((f,i)=>f!==files[i])))throw Error('草稿已变化，请重新核对附件')
    let originalIndex=0
    const outgoing=selected.map(f=>f.originalTarget?{...f,path:originals[originalIndex++].path}:f)
    const composed=replay||uxRules.compose(message,[...outgoing,...extra],draft)
    const attachmentLayout=composed.attachmentLayout
    if(!replay)message=composed.message
    if(!raw&&attachmentLayout){
      if(replay)attachmentLayout.question=message.length
      attachmentLayout.implicitPrompt=true
    }
    for(const f of [...selected,...extra]){
      if(f.image)images.push({type:'image',mimeType:f.image.slice(5,f.image.indexOf(';')),data:f.image.split(',')[1]})
    }
    const first=!chat.title
    chat.title ||= title
    startStream(assistant)
    const question=sentAttachments.render({content:images,attachmentLayout},message)
    const pendingBar=el('div','message-actions user-actions')
    pendingBar.append(copyMessage(message,'复制消息'))
    setSentTime(pendingBar,Date.now())
    active(chat.title)
    optimistic=[question,pendingBar,live,status]
    article.append(...optimistic)
    insights.start()
    if(!replay){attachmentUI.remember(owner,input.value,selected,originalTags);input.value='';files=[];slashMenu.restore();attachments()}
    bottom()
    motion.reveal(question,first?16:7,first?240:165)
    request={message,images,originals,title,cuMotion:features.enabled('motion'),attachmentBytes,attachmentLayout,owner,webReport:replay?.webReport,webFiles:selected.filter(f=>f.allowBrowser&&!f.pathOnly&&!f.originalTarget&&f.chosen?.size===f.rows?.length).map(f=>f.path).filter(p=>p&&!p.startsWith('pi-attachment:/')),annotationIds:replay?.annotationIds??web?.ids}
    if(request.annotationIds?.length)window.piAsk.start(request.annotationIds)
    if(replay?.forkReplay)request.forkReplay=true
    if(replay?.forkRisk)request.forkRisk=true
    if(replay?.versionToken)request.versionToken=replay.versionToken
    if(!replay)request.freefallToken=freefallUI.take(owner)
    request.searchChoice=replay?replay.searchChoice:attachmentUI.searchChoice(owner)
    request.searchOnce=request.searchChoice?.key
    request.retrieval=replay?replay.retrieval:attachmentUI.retrieval.get(owner)
    request.warmPrediction=features.enabled('predictions')
    if(!replay&&!request.freefallToken&&!request.annotationIds?.length)pendingSubmissions.set(owner,submission)
    const r=await call('prompt',request)
    if(submission.switching)await submission.switching
    attachmentUI.consumeSearch(owner,request.searchChoice)
    if(!replay){personal.clear(draftId,draft);attachmentUI.retrieval.delete(owner);attachmentUI.displayScope()}
    if(submission.detached){
      if(r?.disposition==='handled')attachmentUI.recover(owner,false)
      return true
    }
    if(r?.disposition==='handled'){void window.piAsk?.settle(owner,false);output?.finish();attachmentUI.recover(owner,false);await finish()}
    return true
  }catch(e){
    if(submission.switching)await submission.switching
    if(submission.detached){
      attachmentUI.recover(owner,false)
      note('后台消息未发送，已保留原草稿 · '+providerError(e))
      return
    }
    output?.finish()
    if(request?.freefallToken)await call('freefallClose').catch(()=>{})
    if(request?.annotationIds?.length)void window.piAsk.settle(owner,true)
    if(!replay){attachmentUI.recover(owner,false);if(optimistic.length){input.value=draft;files=features.enabled('attachments')?selected:[];slashMenu.restore(originalTags);attachments()}}
    busy=false;update();syncHistory()
    if(replay?.versionToken){
      submitting=false
      await openChat(owner,chat.mode,chat.folder,true,false)
      return fail(e)
    }
    const reason=providerError(e)
    if(/已取消排队/.test(reason)&&!replay?.forkReplay){
      for(const n of optimistic)n.remove()
      by('pending-slot')?.remove()
      chat.title=originalTitle;active(originalTitle)
      insights.draw()
      if(!replay)personal.keep()
      return note(replay?'已取消排队':'已取消排队，草稿已保留')
    }
    const unsaved=!originalTitle&&!info.library.chats.some(c=>c.id===owner)
    const budgetFailure=/可用窗口|上下文上限|无法估算上下文|最大输出/.test(reason)
    const error=errorDisclosure(chatError(e,{local:budgetFailure?'PI_CONTEXT_LIMIT':'PI_SEND_FAILED'}))
    if(request?.originals?.length)error.append(el('small','','请核对 PDF 原件后从输入框重新发送。'))
    else if(request?.retrieval?.only)error.append(el('small','','请核对所选资料后从输入框重新发送。'))
    else if(request&&!request.freefallToken&&ready)error.append(continueButton(()=>{
      if(chat.id!==owner||!ready||submitting||busy||opening)return
      for(const n of optimistic)n.remove()
      return submit(request)
    }))
    if(unsaved||budgetFailure){
      for(const n of optimistic)n.remove()
      chat.title=originalTitle;active(chat.title)
      insights.draw()
      if(budgetFailure)attachmentUI.warn(error)
      else note(error)
    }else if(optimistic.length&&status?.isConnected){
      status.classList.remove('thinking')
      status.replaceChildren(error)
    }else note(error)
  }finally{
    if(pendingSubmissions.get(owner)===submission)pendingSubmissions.delete(owner)
    if(!submission.detached){submitting=false;update()}
  }
}
by('send').onclick=e=>{
  if(by('send').dataset.glyph==='play')return continueTask()
  if(busy&&slashMenu.mode()!=='btw'){
    if(e.detail<2&&!continuing)return submit()
    return
  }
  dispatchDraft().catch(fail)
}
function followAnswerLink(e){
  const a=e.target.closest('a')
  if(!a)return
  e.preventDefault()
  if(e.target.closest('button'))return
  if(a.dataset.projectLink)return window.piWorkspace.openProjectLink(a.dataset.projectLink,e.ctrlKey)
  if(/^https?:/i.test(a.href))preferencesUI.link(a.href,e)
}
article.onclick=followAnswerLink
function revealInputEnd(){
  if(input.selectionStart!==input.value.length)return
  const bottom=input.scrollHeight-input.clientHeight
  if(bottom-input.scrollTop>1)input.scrollTop=bottom
}
// Capture a character before the first reflow. A collapsed range at a soft
// wrap can report the end of the preceding line, so track the glyph itself.
function lineAt(root,x,y){
  const point=document.caretPositionFromPoint(x,y)
  if(!point||!root.contains(point.offsetNode))return
  const {offsetNode:node,offset}=point
  const range=document.createRange()
  range.setStart(node,offset)
  if(node.nodeType===Node.TEXT_NODE&&offset<node.length)range.setEnd(node,offset+1)
  const rect=range.getBoundingClientRect()
  if(rect.height&&rect.bottom>=y-12&&rect.top<=y+12)return {range,top:rect.top}
}
function readResizeAnchor(view){
  const messages=view===feed
  const box=view.getBoundingClientRect()
  if(!box.height)return
  if(messages&&view.scrollHeight-view.scrollTop-view.clientHeight<=1)return {view,end:true}
  let line
  if(messages){
    const column=article.getBoundingClientRect()
    // Skip the gap between turns. User bubbles can start well to the right.
    for(let dy=10;!line&&dy<Math.min(100,box.height);dy+=20){
      line=lineAt(article,column.left+1,box.top+dy)||lineAt(article,column.right-18,box.top+dy)
    }
  }else{
    const selection=getSelection()
    if(selection.isCollapsed&&selection.rangeCount&&view.contains(selection.focusNode)){
      const caret=selection.getRangeAt(0).getBoundingClientRect()
      const y=caret.top+caret.height/2
      if(caret.height&&y>=box.top+4&&y<box.bottom-4)line=lineAt(view,box.left+4.5,y)
    }
    if(!line)line=lineAt(view,box.left+4.5,box.top+14)
  }
  if(line)return {view,range:line.range,offset:line.top-box.top}
}
function restoreResizeAnchor(mark){
  if(!mark)return
  const {view,range,offset,end}=mark
  if(end){view.scrollTop=view.scrollHeight;return}
  if(!view.contains(range.startContainer))return
  const rect=range.getBoundingClientRect()
  if(!rect.height)return
  const box=view.getBoundingClientRect()
  // With a shorter window the original row can fall below the last visible
  // line. Keep it on that line (24px line height, 4px bottom padding).
  const target=view===feed?offset:Math.min(offset,box.height-4-(24+rect.height)/2)
  const delta=rect.top-box.top-target
  if(Math.abs(delta)>=0.5)view.scrollTop+=delta
}
function watchComposerSize(){
  const area=by('input-area')
  let height,feedWidth,timer,draft,conversation,pendingDraft,pendingFeed,correctedTop,correctedDraft
  // Hit-test after edits and scrolling, never on the resize path. Scroll
  // events from our own corrections must not replace the original glyph.
  function rememberDraft(){
    if(timer||pendingDraft)return
    if(draft?.view===input&&input.contains(draft.range.startContainer)&&
       correctedDraft?.top===input.scrollTop&&correctedDraft.caret===input.selectionStart&&
       correctedDraft.end===input.selectionEnd)return
    pendingDraft=requestAnimationFrame(()=>{
      pendingDraft=0
      if(!timer){draft=input.value?readResizeAnchor(input):null;correctedDraft=null}
    })
  }
  function rememberFeed(){
    // A pause between drag events can outlast the transition timer. Keep
    // tracking the original glyph until the reader actually scrolls.
    if(pendingFeed||conversation?.range&&feed.contains(conversation.range.startContainer)&&
      (timer||feed.scrollTop===correctedTop))return
    pendingFeed=requestAnimationFrame(()=>{
      pendingFeed=0
      if(!timer||!conversation?.range||!feed.contains(conversation.range.startContainer)){
        conversation=readResizeAnchor(feed)
        correctedTop=undefined
      }
    })
  }
  onComposer('scroll',rememberDraft)
  onComposer('input',()=>{draft=null;rememberDraft()})
  document.addEventListener('selectionchange',()=>{
    if(document.activeElement===input)rememberDraft()
  })
  feed.addEventListener('scroll',rememberFeed)
  const sizes=new ResizeObserver(entries=>{
    let nextHeight=height
    for(const entry of entries){
      if(entry.target===feed){
        // Docking or dragging a panel reflows the same text without a
        // window resize event. Preserve the pre-reflow glyph (or the end).
        const width=entry.borderBoxSize[0].inlineSize
        if(!width)continue
        if(timer||feedWidth&&feedWidth!==width){
          restoreResizeAnchor(conversation)
          correctedTop=feed.scrollTop
        }else rememberFeed()
        feedWidth=width
      }else if(entry.target===input){
        if(timer&&draft?.view===input){
          restoreResizeAnchor(draft)
          correctedDraft={top:input.scrollTop,caret:input.selectionStart,end:input.selectionEnd}
        }
        else{
          if(document.activeElement===input&&draft?.view!==input)revealInputEnd()
          rememberDraft()
        }
        nextHeight=entry.borderBoxSize[0].blockSize
      }
    }
    // Finish geometry reads for both scrollers before changing styles.
    if(height!==nextHeight){
      height=nextHeight
      area.style.setProperty('--input-height',height+'px')
    }
  })
  for(const field of [plainInput,refInput,feed])sizes.observe(field,{box:'border-box'})
  // Only suspend transitions. The same editable nodes stay in flow throughout.
  window.addEventListener('resize',()=>{
    if(!timer)document.body.classList.add('window-resizing')
    clearTimeout(timer)
    timer=setTimeout(()=>{
      timer=0
      document.body.classList.remove('window-resizing')
      rememberDraft()
      rememberFeed()
    },100)
  })
}
watchComposerSize()
plainInput.oninput=refInput.oninput=()=>{update();revealInputEnd();personal.keep()}
onComposer('keyup',e=>{if(e.key==='End')revealInputEnd()})
onComposer('keydown',e=>{
  if(e.defaultPrevented||e.target!==input||input.closest('#draft-dialog'))return
  if(slashMenu.key(e)||e.isComposing||e.keyCode===229||slashMenu.composing)return
  if(composerPrediction.key(e))return
  if(e.key==='Enter'&&!e.shiftKey&&!e.altKey&&!e.metaKey){
    const action=modeSettings.sendKey(preferencesUI.active(),busy&&slashMenu.mode()!=='btw',e.ctrlKey)
    if(action==='newline')return
    e.preventDefault()
    if(!e.repeat)dispatchDraft(action).catch(fail)
  }
})
document.onkeydown=e=>{
  if(e.defaultPrevented||e.isComposing||e.keyCode===229||slashMenu.composing)return
  // Let Chromium dismiss the topmost menu first. Manual tooltips are not menus.
  if($('dialog[open],[popover="auto"]:popover-open')||by('popconfirm')||by('session-menu'))return
  if(e.key==='Escape'){
    if(e.repeat)return
    if(window.piWorkspace?.escape()){e.preventDefault();return}
    if(busy)call('abort','escape')
    return
  }
  preferencesUI.key(e)
}
async function init(){
  sessionStatus.start()
  let last
  try{
    remindersUI.sync(await call('reminderSettings'))
    showUpdateStatus(await call('updateStatus'))
    info=await call('info')
    const drafts=localStorage.getItem('saveDrafts')
    preferencesUI.load(await call('migratePreferences',{values:features.legacy(),drafts:drafts===null?undefined:drafts!=='0'}))
    computerUI.init()
    call('pluginList',false).then(state=>pluginStore.receive({type:'plugin-state',state})).catch(()=>{})
    await personal.init()
    if(info.portable)document.title='Pi Desktop Portable'
    showAccount({name:info.user,avatar:info.avatar})
    last=await call('startup')
  }catch(e){return sessionStatus.failed(e,init)}
  if(last?.id)return openChat(last.id,0,info.root,false,false)
  if(last?.unavailable){
    await openChat(null,0,info.root,false,false)
    if(ready)note('上次的工作目录不可用，已暂时切换至聊天模式')
    return
  }
  await openChat(null,last?.mode,last?.folder)
}
// The first session also needs the menus registered by scripts after ui.js.
// On slow storage IPC can finish before those files have even been read.
document.addEventListener('DOMContentLoaded',()=>{
  navigation.init()
  init()
},{once:true})
