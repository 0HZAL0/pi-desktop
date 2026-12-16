const $=s=>document.querySelector(s), by=id=>document.getElementById(id)
const call=window.pi.call, input=by('input'), modal=$('dialog'), feed=by('feed'), article=$('article')
const modes=[['聊天','message-circle','仅对话，不使用工具'],['查阅','book-open','可读取和搜索本机文件'],['编程','square-terminal','可读写文件、运行命令，权限不限于项目目录']]
const modeSwitch=by('mode'),modeButtons=Array.from(modeSwitch.querySelectorAll('button'))
let info,chat,models=[],model,ready=false,busy=false,files=[],live,fadeOutput,status,stream='',opening=false
let hold
const el=(name,cls,text)=>{const n=document.createElement(name);n.className=cls;n.textContent=text||'';return n}
function icon(name){
  return lucide.createElement(lucide.icons[name.split('-').map(w=>w[0].toUpperCase()+w.slice(1)).join('')])
}
function button(name,text,fn){
  const b=el('button','')
  if(name==='trash-2'&&!text)b.ariaLabel='删除会话'
  if(name)b.append(icon(name))
  if(text)b.append(el('span','',text))
  b.onclick=fn
  return b
}
function note(t=''){by('notice').textContent=t}
function fail(e){note(e.message||e)}
window.onunhandledrejection=e=>fail(e.reason)
lucide.createIcons()
// Trim the empty sides of the Lucide chevrons so the visible strokes align.
$('#profile svg').setAttribute('viewBox','6 0 12 24')
function alignRail(){
  const scale=window.devicePixelRatio
  const snap=value=>Math.round(value*scale)/scale
  const root=document.documentElement
  root.style.setProperty('--rail-pad',snap(5)+'px')
  // Snap the right edge from the same origin as the avatar's left edge.
  root.style.setProperty('--rail-end',(snap(9)-snap(5))+'px')
  matchMedia('(resolution: '+scale+'dppx)').addEventListener('change',alignRail,{once:true})
}
alignRail()
const actions=[
  ['pen-line','写作','帮我起草一篇文章，主题是'],
  ['graduation-cap','学习','用简单的例子帮我理解'],
  ['code-xml','编程','请帮我编写一段代码，实现'],
  ['coffee','生活','帮我制定一份计划，目标是'],
  ['lightbulb','头脑风暴','围绕这个主题，给我一些不同角度的创意：']
]
for(const [ico,label,prompt] of actions)by('tips').append(button(ico,label,()=>{
  input.value+=prompt;input.focus();update()
}))
function update(){
  article.classList.toggle('actions-locked',busy||!ready||!!chat?.unlinked)
  by('send').disabled=!busy&&(!ready||chat?.unlinked||(!input.value.trim()&&!files.length))
  const glyph=busy?'square':'arrow-up'
  if(by('send').dataset.glyph!==glyph){
    by('send').dataset.glyph=glyph
    by('send').replaceChildren(icon(glyph))
  }
  by('send').ariaLabel=busy?'停止生成 Esc':features.enabled('enter')?'发送 Enter':'发送 Ctrl + Enter'
  by('model').disabled=!ready||busy||!!chat?.unlinked
  by('effort').disabled=!ready||busy||!model
  if(!ready||busy)endQuickPick()
  if(by('effort').disabled&&$('#effort-menu:popover-open'))by('effort-menu').hidePopover()
  if(by('model').disabled&&$('#model-menu:popover-open'))by('model-menu').hidePopover()
  for(const button of modeButtons)button.disabled=!ready||busy
}
function dialog(title,rows,placeholder=''){
  const resized=motion.measure(modal)
  const dynamic=typeof rows==='function'
  by('back').hidden=by('feature-footer').hidden=true
  modal.classList.remove('managing','library')
  modal.classList.toggle('chat-search',dynamic)
  by('heading').textContent=title
  const q=by('filter'),list=by('list')
  q.hidden=!placeholder;q.value='';q.placeholder=placeholder
  let timer,revision=0
  function render(){
    clearTimeout(timer)
    const token=++revision
    list.replaceChildren()
    const query=q.value.trim()
    list.scrollTop=0
    if(dynamic){
      if(!query)return
      const update=rows(query,list)
      const current=()=>modal.open&&q.oninput===filterRows&&token===revision
      timer=setTimeout(async()=>{
        if(!current())return
        try{
          const hits=await call('search',query)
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
      const b=button(ico,label,()=>{if(![manageAccount,manageFeatures,manageUpdates,manageProviders,projectSettings,trashSettings,configBackup,chatBackup].includes(fn))modal.close();fn()})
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
function visibleChats(){
  return info.library.chats.filter(c=>!c.archivedAt)
}
function sessionRow(c){
  const row=el('div','recent-row')
  const b=button(null,c.title,()=>openChat(c.id))
  b.setAttribute('aria-haspopup','menu')
  row.oncontextmenu=e=>showSidebarMenu(e,row,{session:c})
  b.classList.toggle('selected',chat?.id===c.id)
  b.dataset.tip=c.pinnedAt&&c.folder!==info.root?projectName(c.folder)+' · '+c.title:c.title
  const archive=sessionAction(c,'archive',true)
  archive.className='archive-action'
  const pin=button(c.pinnedAt?'pin-off':'pin','',async()=>{
    await call('pin',{id:c.id,pinned:!c.pinnedAt})
    await refreshLibrary()
  })
  pin.className='pin-action'
  pin.ariaLabel=c.pinnedAt?'取消置顶':'置顶'
  row.append(b,pin,archive)
  return row
}
function projectGroup(folder,chats){
  const group=el('div','project-group')
  const header=el('div','project-row')
  const list=el('div','project-sessions')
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
  const unpinned=chats.filter(c=>!c.pinnedAt)
  if(unpinned.length)list.append(...unpinned.map(sessionRow))
  else list.append(el('div','project-empty',chats.length?'会话均已置顶':'暂无会话'))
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
function recent(){
  by('session-menu')?.hidePopover()
  syncHistoryFolds()
  by('unarchive').hidden=!info.library.chats.some(c=>c.id===chat?.id&&c.archivedAt)
  const chats=visibleChats()
  const pinned=chats.filter(c=>c.pinnedAt).sort((a,b)=>b.pinnedAt-a.pinnedAt)
  by('pinned-group').hidden=!pinned.length
  by('pinned').replaceChildren(...pinned.map(sessionRow))
  const groups=by('project-groups')
  const folders=info.library.folders.filter(folder=>folder!==info.root).sort((a,b)=>projectPin(b)-projectPin(a))
  const sessions=Map.groupBy(chats,c=>c.folder)
  groups.hidden=!folders.length
  groups.replaceChildren(...folders.map(folder=>projectGroup(folder,sessions.get(folder)||[])))
  by('recent').replaceChildren(...chats.filter(c=>!c.pinnedAt).map(sessionRow))
}
by('unarchive').onclick=()=>setArchived(chat.id,false)
function showModel(direction=0){
  updatePlaceholder()
  motion.rollLabel(by('model'),model?.name||model?.id||'选择模型',direction)
  by('model').dataset.tip=model?.group||'选择模型'
  showEffort()
}
function showEffort(){
  const levels=model?.levels||[]
  const labels=Object.fromEntries(Object.entries(effortLabels()).reverse().filter(([key])=>!model||levels.includes(key)))
  const value=model?.thinkingLevel||'off'
  const trigger=by('effort')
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
  updatePlaceholder()
}
function updatePlaceholder(){
  const name=assistantName(model)
  input.placeholder=chat.title?(name?'回复 '+name+'…':'回复…'):
    ['今天想聊些什么？','想了解这个项目的哪些内容？','描述你想实现的功能…'][chat.mode]
}
let pendingReload,providersChanged=false
function syncHistory(){
  if(busy||opening)return
  if(providersChanged){
    providersChanged=false
    return openChat(chat?.title?chat.id:null,chat?.mode,chat?.folder,true,false)
  }
  if(!pendingReload)return
  const id=pendingReload
  pendingReload=null
  if(chat?.id===id)return openChat(id,0,info.root,true,false)
}
async function openChat(id=null,mode=0,folder=info.root,keep=false,remember=true,slot){
  closeWheelPick()
  if(busy||opening)return note('请等待当前操作完成，或按 Esc 停止生成')
  if(confirmation.open&&!(keep&&!remember))return
  if(!id)modeSwitch.style.setProperty('--index',mode)
  ready=false;opening=true;note();update()
  try{
    const result=await call('open',{id,mode,folder,remember,resume:slot?.id,slotFolder:slot?.folder})
    ;({chat,models,model,info}=result)
    const returning=document.body.classList.contains('active')&&!chat.title
    motion.layout(()=>{
      if(!keep){
        const draft=slot?.folder===chat.folder&&(!slot.id||slot.id===chat.id)?slot:null
        input.value=draft?.text??''
        files=features.enabled('attachments')?draft?.files??[]:[]
        attachments()
      }
      active(chat.title)
    })
    if(returning)motion.home()
    syncMode()
    recent();showModel();render(result.messages)
    if(result.warning)note(result.warning)
    if(chat.title)motion.reveal(feed,9,205)
    ready=true;input.focus()
  }catch(e){if(chat)syncMode();fail(e)}
  finally{opening=false;update();syncHistory()}
}
function searchChats(){
  dialog('搜索会话',searchResults,'搜索标题、会话内容、项目名或路径')
}
function searchResults(query,list){
  const pattern=new RegExp(RegExp.escape(query),'giu')
  function highlight(node,text){
    let start=0
    for(const match of text.matchAll(pattern)){
      node.append(text.slice(start,match.index),el('mark','',match[0]))
      start=match.index+match[0].length
    }
    node.append(text.slice(start))
    return node
  }
  const shown=new Map()
  const hitsById=new Map()
  function add(c){
    const row=el('div','row')
    const b=button(modes[c.mode][1],'',async()=>{
      const hit=hitsById.get(c.id)
      modal.close()
      if(chat?.id!==c.id||!ready)await openChat(c.id)
      if(ready&&chat.id===c.id)locateMessage(query,hit)
    })
    const title=highlight(el('span',''),c.title)
    const project=projectName(c.folder)
    const detail=project===folderName(c.folder)?c.folder:project+' · '+c.folder
    title.append(highlight(el('em',''),detail))
    b.append(title)
    row.append(b)
    list.append(row)
    shown.set(c.id,title)
    return title
  }
  const matches=[]
  for(const c of visibleChats()){
    const index=c.title.search(pattern)
    let rank
    if(index===0)rank=c.title.length===query.length?0:1
    else if(index>0)rank=2
    else if(projectName(c.folder).search(pattern)>=0)rank=3
    else if(c.folder.search(pattern)>=0)rank=4
    else continue
    matches.push({rank,c})
  }
  for(const {c} of matches.sort((a,b)=>a.rank-b.rank))add(c)
  const status=el('p','','正在搜索会话内容…')
  list.append(status)
  return hits=>{
    if(!hits){status.textContent='无法搜索会话内容';return}
    status.remove()
    for(const [id,hit] of hits)hitsById.set(id,hit)
    for(const c of visibleChats()){
      const hit=hitsById.get(c.id)
      if(!hit)continue
      const title=shown.get(c.id)||add(c)
      title.append(highlight(el('div','search-snippet'),hit.snippet))
    }
    if(!shown.size)list.append(el('p','','暂无结果'))
  }
}
function projectSettings(){manageLibrary('project')}
function trashSettings(){manageLibrary('trash')}
function settings(){
  dialog('设置',[
    ['user-round','本地账户',info.user,manageAccount],
    ['key-round','模型服务','GPT、Claude、Gemini · 接口地址、密钥与模型',manageProviders],
    ['puzzle','插件与功能','管理桌面功能开关',manageFeatures],
    attachmentDrawer,
    remindersUI.render,
    ['folder-kanban','项目与会话管理','查看项目、管理会话和归档',projectSettings],
    ['trash-2','回收站','还原、永久删除和自动清理',trashSettings],
    ['settings-2','软件配置备份','导入或导出设置、提供商与 API 密钥',configBackup],
    ['archive','聊天记录备份','按模式、项目或会话导入导出聊天记录',chatBackup],
    ['refresh-cw','刷新模型配置','登录后重新连接 Pi',()=>openChat(chat?.title?chat.id:null,chat?.mode,chat?.folder,true)],
    ['moon',localStorage.theme==='dark'?'浅色外观':'深色外观','',()=>theme(localStorage.theme!=='dark')],
    ['download','检查更新',updateSummary(),manageUpdates],
    ['keyboard','快捷键','Ctrl N 新对话 · Ctrl K 搜索 · Ctrl B 侧栏 · '+by('send').ariaLabel,()=>input.focus()]
  ])
}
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
  by('greeting').textContent=(h<6?'夜深了':h<12?'早上好':h<14?'中午好':h<18?'下午好':'晚上好')+'，'+name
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
  panel.append(line,label,status,el('small','','头像和名称仅在本机的 Pi Desktop 中显示，不会更改 Windows 账户。'),login,footer)
  refresh();resize();motion.page(1);field.select()
}
function settingsDrawer(parent,key,glyph,label){
  const row=el('div','row settings-drawer')
  const fold=el('div','fold-region'),inner=el('div',''),panel=el('div','drawer-panel')
  fold.id='options-'+key
  fold.inert=true
  const expand=button(glyph,label,()=>{
    fold.inert=!fold.inert
    expand.ariaExpanded=String(!fold.inert)
  })
  expand.ariaExpanded='false'
  expand.setAttribute('aria-controls',fold.id)
  const summary=el('em','')
  summary.id='summary-'+key
  expand.lastChild.append(summary)
  expand.append(icon('chevron-down'))
  row.append(expand)
  inner.append(panel)
  fold.append(inner)
  parent.append(row,fold)
  return {row,summary,panel}
}
function attachmentDrawer(list){
  const {panel,summary}=settingsDrawer(list,'attachment','paperclip','附件大小限制')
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
    if(field.validity.valid&&!slider.classList.contains('dragging'))slider.setValue(field.valueAsNumber)
    reset.disabled=field.valueAsNumber===defaultMB&&info.attachmentLimit.mb===defaultMB
    status.textContent=field.validity.valid?'':'请输入 1 至 '+maxMB+' 之间的整数'
  }
  async function persist(value){
    try{await call('setAttachmentLimit',value)}
    catch(e){field.value=info.attachmentLimit.mb;refresh();status.textContent=providerError(e)}
  }
  summary.sync=()=>{
    summary.textContent='每条消息的附件合计不超过 '+info.attachmentLimit.mb+' MB'
    if(document.activeElement!==field&&!slider.classList.contains('dragging')){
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
  motion.sync()
  by('tips').hidden=!features.enabled('tips')
  by('history-list').hidden=!features.enabled('recent')
  by('add').hidden=!features.enabled('attachments')
  document.body.classList.toggle('hide-copy',!features.enabled('copy'))
  update()
}
function manageFeatures(){
  const resized=motion.measure(modal)
  modal.classList.remove('chat-search')
  modal.classList.add('managing')
  by('back').hidden=by('feature-footer').hidden=false
  by('filter').hidden=true
  by('heading').textContent='插件与功能'
  by('back').onclick=settings
  const list=by('list'), summary=by('feature-status')
  list.replaceChildren()
  const switches=new Map()
  function refresh(){
    let count=0
    for(const [id,b] of switches){
      const on=features.enabled(id)
      b.setAttribute('aria-checked',String(on))
      if(on)count++
    }
    summary.textContent='已开启 '+count+' / '+switches.size+' · 自动保存在本机'
    by('reset-features').disabled=features.catalog.every(f=>features.enabled(f.id)===f.defaultOn)
  }
  function change(save){
    try{save()}catch{summary.textContent='无法保存，请检查本机存储';return}
    applyFeatures()
    refresh()
  }
  for(const {id,name,detail,icon:ico} of features.catalog){
    const b=button(ico,name,()=>{
      const on=!features.enabled(id)
      if(id==='attachments'&&!on&&(files.length||[...modeSlots.values()].some(s=>s.files.length))){
        summary.textContent='请先移除或发送各模式的待发附件，再关闭此功能'
        return
      }
      change(()=>features.set(id,on))
    })
    b.id='feature-'+id
    b.setAttribute('role','switch')
    b.setAttribute('aria-label',name)
    b.lastChild.append(el('em','',detail))
    b.append(el('span','toggle'))
    switches.set(id,b)
    list.append(b)
  }
  by('reset-features').onclick=()=>change(features.reset)
  refresh()
  if(!modal.open)modal.showModal()
  resized()
  motion.page(1)
  by('back').focus()
}
applyFeatures()
motion.home(true)
by('new').onclick=()=>openChat(null,chat?.mode,chat?.unlinked?info.root:chat?.folder)
by('new-recent').onclick=()=>openChat(null,chat?.mode,info.root)
function syncMode(){
  modeSwitch.style.setProperty('--index',chat.mode)
  modeButtons.forEach((button,i)=>{
    button.setAttribute('aria-checked',String(i===chat.mode))
    button.tabIndex=i===chat.mode?0:-1
    button.setAttribute('aria-description',modes[i][2])
  })
}
const modeSlots=new Map()
async function switchMode(index,keyboard=false){
  if(!ready||busy||opening||confirmation.open)return
  if(chat.mode!==index){
    const folder=chat.folder
    modeSlots.set(chat.mode,{folder,id:chat.title?chat.id:null,text:input.value,files})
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
by('search').onclick=searchChats
by('profile').onclick=settings
by('show').onclick=by('hide').onclick=()=>{
  const collapsed=document.body.classList.toggle('collapsed')
  $('aside').inert=collapsed
  if(document.activeElement!==input)by(collapsed?'show':'hide').focus({preventScroll:true})
}
const modelMenu=by('model-menu'),modelFilter=by('model-filter'),modelList=by('model-list')
const quickMenu=by('quick-menu')
let wheelPick
function startQuickPick(h){
  const pickingModel=h.trigger===by('model')
  const options=pickingModel?models:[...by('effort-track').querySelectorAll('button')]
  if(!options.length||h.trigger.disabled||by('effort-track').firstChild?.inert)return
  const selected=options.findIndex(o=>pickingModel?
    o.provider===model?.provider&&o.id===model.id:o.ariaPressed==='true')
  h.index=h.start=Math.max(0,selected)
  h.commit=(i,direction=0)=>pickingModel?chooseModel(options[i],direction):
    options[i].parentElement.selectOption(options[i].value,direction)
  for(const menu of [modelMenu,by('effort-menu')])if(menu.matches(':popover-open'))menu.hidePopover()
  h.track=el('div','segments vertical dragging')
  h.track.style.setProperty('--count',options.length)
  h.track.style.setProperty('--index',h.start)
  for(const o of options){
    const row=el('span','')
    row.append(el('span','',pickingModel?o.name||o.id:o.textContent))
    h.track.append(row)
  }
  if(!h.wheel)h.trigger.classList.add('dragging')
  quickMenu.classList.remove('wheel')
  quickMenu.classList.toggle('models',pickingModel)
  quickMenu.style.width=''
  if(pickingModel)h.track.classList.add('measuring')
  quickMenu.replaceChildren(h.track)
  quickMenu.showPopover()
  const button=h.trigger.getBoundingClientRect()
  const width=quickMenu.getBoundingClientRect().width
  // Measure every name at the selected weight once, then keep the frame steady.
  if(pickingModel){
    quickMenu.style.width=width+'px'
    h.track.classList.remove('measuring')
  }
  quickMenu.style.left=Math.max(6,Math.min(innerWidth-width-6,button.left+(button.width-width)/2))+'px'
  h.step=h.track.firstChild.getBoundingClientRect().height
  h.origin=button.top+button.height/2-h.start*h.step
  h.inset=(h.track.getBoundingClientRect().height-options.length*h.step)/2+parseFloat(getComputedStyle(quickMenu).borderTopWidth)
  if(h.wheel){
    // The highlighted slot stays over the original trigger for the whole gesture.
    const center=button.top+button.height/2
    const half=h.step/2+h.inset
    const style=quickMenu.style
    style.top=style.height=''
    style.setProperty('--slot-top',center-half+'px')
    style.setProperty('--slot-height',2*half+'px')
    style.setProperty('--above-limit',Math.min(3*h.step,center-half-6)+'px')
    style.setProperty('--below-limit',Math.min(3*h.step,innerHeight-center-half-6)+'px')
    style.setProperty('--travel',(options.length-1)*h.step+'px')
    style.setProperty('--wheel-offset',h.start*h.step+'px')
    quickMenu.scrollTop=0
    h.track.children[h.start].classList.add('current')
    // Set the initial offset before enabling transitions for subsequent steps.
    quickMenu.getBoundingClientRect()
    quickMenu.classList.add('wheel')
    return
  }
  previewQuickPick(button.top+button.height/2)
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
      if(e.target.closest('#model,#effort'))return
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
  if(!row||by('effort-track').firstChild?.inert)return
  h.track.children[h.index].classList.remove('current')
  quickMenu.style.setProperty('--wheel-offset',next*h.step+'px')
  h.index=next
  row.classList.add('current')
  h.commit(next,direction)
}
for(const event of ['pointerdown','keydown','blur','resize'])window.addEventListener(event,closeWheelPick)
function previewQuickPick(y){
  const {track,index,origin,step,inset}=hold
  const last=track.childElementCount-1
  const value=Math.max(0,Math.min(last,(y-origin)/step))
  track.style.setProperty('--index',value)
  track.children[index].classList.remove('current')
  hold.index=Math.round(value)
  track.children[hold.index].classList.add('current')
  // Clip the list, never shift the row under the pointer to fit the window.
  const first=Math.max(0,Math.min(last-6,hold.index-3))
  if(first===hold.first&&origin===hold.renderedOrigin)return
  hold.first=first
  hold.renderedOrigin=origin
  const start=origin-step/2-inset
  const top=Math.max(6,start+first*step)
  const bottom=Math.min(innerHeight-6,start+Math.min(first+7,last+1)*step+2*inset)
  quickMenu.style.top=top+'px'
  quickMenu.style.height=(bottom-top)+'px'
  quickMenu.scrollTop=top-start
}
function endQuickPick(commit=false){
  if(!hold)return
  const h=hold
  hold=null
  clearTimeout(h.timer)
  clearInterval(h.repeat)
  if(!h.track)return
  h.trigger.classList.remove('dragging')
  quickMenu.hidePopover()
  if(commit&&!h.trigger.disabled&&h.index!==h.start)h.commit(h.index)
}
for(const trigger of [by('model'),by('effort')]){
  let suppressClick=false
  let delta=0,lastWheel=0
  trigger.onwheel=e=>{
    if(trigger.disabled||hold||e.buttons||e.ctrlKey||e.metaKey||e.shiftKey||!e.deltaY||
      Math.abs(e.deltaX)>Math.abs(e.deltaY)||$('#model-menu:popover-open,#effort-menu:popover-open'))return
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
    if(e.button!==0||!e.isPrimary||hold)return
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
    h.y=Math.max(12,Math.min(innerHeight-12,e.clientY))
    previewQuickPick(h.y)
    // Keep long lists reachable even when the composer is at the window bottom.
    const edge=h.y<=12?-1:h.y>=innerHeight-12?1:0
    if(edge===h.edge)return
    clearInterval(h.repeat)
    h.edge=edge
    if(edge)h.repeat=setInterval(()=>{
      if(h.index+edge<0||h.index+edge>=h.track.childElementCount)return
      h.origin-=edge*h.step
      previewQuickPick(h.y)
    },180)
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
async function chooseModel(m,direction=0){
  modelMenu.hidePopover()
  opening=true;ready=false;update()
  try{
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
  for(const m of models){
    if(![m.group,m.name,m.id].some(t=>t?.toLowerCase().includes(query)))continue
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
    ;(modelList.querySelector('[aria-current]')||buttons[0])?.click()
  }
  if(!['ArrowDown','ArrowUp'].includes(e.key))return
  e.preventDefault()
  const index=buttons.indexOf(e.target)
  const next=e.key==='ArrowDown'?index+1:index===-1?buttons.length-1:index-1
  ;(buttons[next]||modelFilter).focus()
}
function attachments(){
  by('attachments').replaceChildren(...files.map((f,i)=>{
    const b=button('x',f.name,()=>{files.splice(i,1);attachments()})
    b.ariaLabel='移除附件 · '+f.name
    return b
  }))
  update()
}
const attachmentSize=items=>items.reduce((sum,f)=>sum+f.size,0)
function exceedsLimit(bytes){
  if(bytes<=info.attachmentLimit.bytes)return false
  note('附件总大小不能超过 '+info.attachmentLimit.mb+' MB，请减少附件或在设置中调整限制')
  return true
}
function addFiles(items){
  if(!features.enabled('attachments'))return note('附件已关闭，可在设置的「插件与功能」中开启')
  for(const f of items){
    if(exceedsLimit(attachmentSize(files)+f.size))return
    if(!/^image\/(png|jpeg|gif|webp)$/.test(f.type)&&(!f.type.startsWith('text/')&&!/\.(txt|md|json|py|js|ts|jsx|tsx|rs|css|html|yaml|yml|xml|log|csv|java|go|cpp|c|toml)$/i.test(f.name))) {
      note('仅支持文本、源代码和 PNG、JPEG、GIF、WebP 图片');continue
    }
    files.push(f);attachments()
  }
}
by('add').onclick=async()=>{
  if(!features.enabled('attachments'))return
  const picked=await call('attachments',attachmentSize(files))
  if(picked?.length)addFiles(picked.map(f=>new File([f.bytes],f.name,{type:f.type})))
}
document.ondragover=e=>e.preventDefault()
document.ondrop=e=>{e.preventDefault();if(!modal.open)addFiles(e.dataTransfer.files)}
input.onpaste=e=>{if(e.clipboardData.files.length){e.preventDefault();addFiles(e.clipboardData.files)}}
function markdown(n,t){
  n.innerHTML=DOMPurify.sanitize(marked.parse(t),{USE_PROFILES:{html:true},FORBID_TAGS:['style','form','input','button','img','textarea'],FORBID_ATTR:['id','name','style','class']})
  for(const node of n.querySelectorAll('[title]')){
    node.dataset.tip=node.title
    node.removeAttribute('title')
  }
}
function bottom(){feed.scrollTop=feed.scrollHeight}
// Match across inline Markdown elements without modifying links, code or copy text.
function messageRanges(message,pattern){
  const nodes=[]
  let text=''
  function collect(node){
    if(node.nodeType===Node.TEXT_NODE){
      nodes.push({node,start:text.length})
      text+=node.data
    }else if(node.nodeType===Node.ELEMENT_NODE&&node.nodeName!=='BUTTON'){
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
function locateMessage(query,hit){
  CSS.highlights.delete('search-hit')
  const pattern=new RegExp(query.split(/\s+/).map(RegExp.escape).join('\\s+'),'giu')
  const messages=Array.from(article.children).filter(n=>n.matches('.question,.answer')).reverse()
  for(const message of messages){
    if(hit&&message.dataset.messageKey!==hit.key)continue
    const ranges=messageRanges(message,pattern)
    if(!ranges.length)continue
    const highlight=new Highlight()
    for(const range of ranges)highlight.add(range)
    CSS.highlights.set('search-hit',highlight)
    const range=ranges[0],rect=range.getClientRects()[0]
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
async function branchMessage(m,action,text){
  if(!ready||busy||opening||chat.unlinked)return
  if((action==='retry'||m.role==='user')&&!model)return note('请先选择模型')
  opening=true;ready=false;update()
  let result
  try{
    result=await call('messageBranch',{id:chat.id,role:m.role,timestamp:m.timestamp,action,text})
  }catch(e){ready=true;fail(e);return}
  finally{opening=false;update()}
  await openChat(result.id,chat.mode,chat.folder,true)
  if(!ready||chat.id!==result.id)return
  if(result.replay){
    if(!model)return note('请先选择模型，再从原会话重试')
    await submit(result.replay)
  }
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
    bar.querySelector('.edit-message').focus({preventScroll:true})
  }
  const cancel=button(null,'取消',close),save=button(null,user?'发送':'保存')
  cancel.type='button';save.type='submit'
  footer.append(el('span','','将在新分支中'+(user?'发送':'保存')),cancel,save)
  form.append(field,footer)
  form.onsubmit=e=>{
    e.preventDefault()
    if(field.value.trim()&&field.value!==text)branchMessage(m,'edit',field.value)
  }
  field.oninput=()=>{save.disabled=!field.value.trim()||field.value===text}
  field.oninput()
  field.onkeydown=e=>{
    if(e.isComposing)return
    if(e.key==='Escape'){e.preventDefault();close()}
    if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();form.requestSubmit()}
  }
  n.before(form);n.hidden=bar.hidden=true
  field.focus();motion.reveal(form,4,150)
}
function copyMessage(text,label){
  const copy=button('copy','',async()=>{
    await call('copy',text)
    copy.replaceChildren(icon('check'));copy.ariaLabel='已复制'
    setTimeout(()=>{copy.replaceChildren(icon('copy'));copy.ariaLabel=label},1400)
  })
  copy.ariaLabel=label
  copy.className='copy-message'
  return copy
}
function messageActions(n,m,text){
  const user=m.role==='user'
  const bar=el('div','message-actions'+(user?' user-actions':''))
  function add(glyph,label,fn){
    const b=button(glyph,'',fn)
    b.ariaLabel=label;bar.append(b)
    return b
  }
  if(text){
    bar.append(copyMessage(text,user?'复制消息':'复制回答'))
    add('pencil',user?'编辑消息':'编辑回答',()=>editMessage(n,bar,m,text)).className='edit-message'
  }
  add(user?'send':'refresh-cw',user?'重新发送':'重新生成',()=>branchMessage(m,'retry'))
  if(!user&&text)add('git-branch','创建分支',()=>branchMessage(m,'branch'))
  return bar
}
function elapsedLabel(ms){
  const tenths=Math.round(ms/100)
  if(tenths<1)return '用时不足 0.1 秒'
  if(tenths<600)return '用时 '+(tenths/10).toFixed(1)+' 秒'
  const seconds=Math.round(ms/1000)
  return '用时 '+Math.floor(seconds/60)+' 分 '+seconds%60+' 秒'
}
function answerTime(ms){
  const row=el('div','answer-time')
  row.append(icon('clock'),el('span','',elapsedLabel(ms)))
  return row
}
let answerTimer
function startAnswerTimer(startedAt){
  const start=Number.isFinite(startedAt)?startedAt:Date.now()
  const elapsed=()=>Math.max(0,Date.now()-start)
  const row=answerTime(elapsed())
  live.before(row)
  const tick=setInterval(()=>{row.lastChild.textContent=elapsedLabel(elapsed())},100)
  answerTimer={tick,row}
}
function stopAnswerTimer(durationMs){
  if(!answerTimer)return
  clearInterval(answerTimer.tick)
  if(Number.isFinite(durationMs)&&durationMs>=0)answerTimer.row.lastChild.textContent=elapsedLabel(durationMs)
  answerTimer=null
}
function render(messages,follow=true,completed=null){
  CSS.highlights.delete('search-hit')
  article.replaceChildren()
  for(const m of messages){
    const parts=Array.isArray(m.content)?m.content:[{type:'text',text:m.content}]
    const text=parts.filter(p=>p.type==='text').map(p=>p.text).join('\n')
    if(m.role==='user'){
      const question=el('div','question',text+(parts.some(p=>p.type==='image')?'\n[图片]':''))
      question.dataset.messageKey=m.role+':'+m.timestamp
      article.append(question,messageActions(question,m,text))
    }
    if(m.role!=='assistant')continue
    if(text){
      if(Number.isFinite(m.durationMs)&&m.durationMs>=0)article.append(answerTime(m.durationMs))
      // Keep the last delta fading while the completed reply gains its actions.
      const reuse=completed&&m===messages.at(-1)&&text===stream
      const n=reuse?completed:el('div','answer')
      n.dataset.messageKey=m.role+':'+m.timestamp
      if(!reuse)markdown(n,text)
      n.append(messageActions(n,m,text));article.append(n)
    }
    for(const p of parts)if(p.type==='toolCall')article.append(el('div','status','使用工具 · '+p.name))
    if(m.errorMessage){
      const error=el('div','status',m.errorMessage)
      if(!text)error.append(messageActions(null,m,''))
      article.append(error)
      if(/401|403|api key|authentication|unauthorized/i.test(m.errorMessage))
        article.append(button('key-round','认证失败，打开登录与模型设置',settings))
    }
  }
  if(follow)bottom()
}
async function finish(){
  stopAnswerTimer()
  try{
    const messages=await call('history')
    const follow=feed.scrollHeight-feed.scrollTop-feed.clientHeight<90
    render(messages,follow,live)
    info=await call('info');recent()
  }
  finally{busy=false;update();syncHistory()}
}
window.pi.listen(async e=>{
  if(e.type==='account-changed'){
    if(info)showAccount(e.account)
    return
  }
  if(e.type==='backup-progress')return backupProgress(e.progress)
  if(e.type==='backup-imported'){
    if(e.ui)applyBackupUI(e.ui)
    if(e.settings)remindersUI.sync(e.settings)
    const next=await call('info')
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
  if(e.type==='attachment-limit'){
    if(info)info.attachmentLimit=e.limit
    by('attachment-summary')?.sync()
    return
  }
  if(e.type==='providers-changed'){providersChanged=true;syncHistory();return}
  if(e.type==='update-status'){showUpdateStatus(e.state);return}
  if(e.type==='library-changed'){
    await refreshLibrary()
    if(e.reload&&(opening||e.reload===chat?.id)){
      pendingReload=e.reload
      syncHistory()
    }
    return
  }
  if(e.type==='trash-changed'){refreshLibrary();return}
  if(e.type==='failure'){
    stopAnswerTimer()
    if(busy&&status){status.classList.remove('thinking');status.textContent='连接中断'}
    busy=ready=false;update();fail(e.error);return
  }
  if(!busy)return
  if(e.type==='answer-end')return stopAnswerTimer(e.durationMs)
  if(e.type==='done')return finish()
  if(e.type==='tool')status.textContent='使用工具 · '+e.name
  if(e.type==='text'){
    if(!e.delta)return
    status.classList.remove('thinking')
    const follow=feed.scrollHeight-feed.scrollTop-feed.clientHeight<90
    status.textContent=''
    if(!answerTimer){
      // A tool can separate multiple assistant messages in the same turn.
      if(stream){
        stream='';live=el('div','answer');fadeOutput=motion.streamFade()
        status.before(live)
      }
      startAnswerTimer(e.startedAt)
    }
    stream+=e.delta;markdown(live,stream)
    fadeOutput(live)
    if(follow)bottom()
  }
})
async function submit(replay){
  if(busy)return call('abort')
  if(chat?.unlinked)return note('请先右键项目关联文件夹')
  const raw=replay?.message??input.value.trim()
  if(!ready||(!raw&&!(replay?replay.images.length:files.length)))return
  const attachmentBytes=replay?.attachmentBytes??attachmentSize(files)
  if(exceedsLimit(attachmentBytes))return
  if(!model)return models.length?by('model').click():settings()
  const assistant=assistantName(model)
  const selected=replay?[]:[...files],images=replay?.images??[]
  let message=raw||'请分析附件。'
  const title=(raw||selected[0]?.name||'图片').slice(0,42)
  busy=true;update();note()
  try{
    for(const f of selected){
      if(f.type.startsWith('image/')){
        const data=await new Promise((resolve,reject)=>{
          const r=new FileReader()
          r.onload=()=>resolve(r.result.split(',')[1]);r.onerror=reject;r.readAsDataURL(f)
        })
        images.push({type:'image',mimeType:f.type,data})
      }else message+='\n\n附件 '+f.name+'\n'+await f.text()
    }
    const first=!chat.title
    chat.title ||= title
    stream='';live=el('div','answer');fadeOutput=motion.streamFade()
    status=el('div','status thinking',(assistant?assistant+' ':'')+'正在思考…')
    const question=el('div','question',[raw,...selected.map(f=>f.name),...(replay&&images.length?['[图片]']:[])].join('\n'))
    const pendingBar=el('div','message-actions user-actions')
    pendingBar.append(copyMessage(message,'复制消息'))
    motion.layout(()=>{
      active(chat.title)
      article.append(question,pendingBar,live,status)
      if(!replay){input.value='';files=[];attachments()}
      bottom()
    })
    motion.reveal(question,first?16:7,first?240:165)
    const r=await call('prompt',{message,images,title,attachmentBytes})
    if(r?.disposition==='handled')await finish()
  }catch(e){
    stopAnswerTimer()
    if(!replay){input.value=raw;files=features.enabled('attachments')?selected:[];attachments()}
    busy=false;update();fail(e);syncHistory()
    if(status){status.classList.remove('thinking');status.textContent='发送失败'}
  }
}
by('send').onclick=()=>submit()
article.onclick=e=>{
  const a=e.target.closest('a')
  if(!a)return
  e.preventDefault()
  if(/^https?:/i.test(a.href))call('link',a.href)
}
input.oninput=update
input.onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&(features.enabled('enter')||e.ctrlKey)){
    e.preventDefault();if(!busy)submit()
  }
}
document.onkeydown=e=>{
  if($('dialog[open],#model-menu:popover-open,#effort-menu:popover-open')||by('popconfirm')||by('session-menu'))return
  if(e.key==='Escape'&&busy)call('abort')
  const target={n:'new',k:'search',b:'hide'}[e.key.toLowerCase()]
  if(e.ctrlKey&&target){e.preventDefault();by(target).click()}
}
async function init(){
  remindersUI.sync(await call('reminderSettings'))
  showUpdateStatus(await call('updateStatus'))
  info=await call('info')
  showAccount({name:info.user,avatar:info.avatar})
  const last=await call('startup')
  if(last?.id)return openChat(last.id,0,info.root,false,false)
  if(last?.unavailable){
    await openChat(null,0,info.root,false,false)
    note('上次的工作目录不可用，已暂时切换至聊天模式')
    return
  }
  await openChat(null,last?.mode,last?.folder)
}
init()
