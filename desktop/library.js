const libraryTools=by('library-tools'),libraryStatus=by('library-status')
let libraryTab,libraryPending=false
const folderName=dir=>dir.split(/[\\/]/).filter(Boolean).pop()||dir
const duration=days=>days?days+' 天':'关闭'

async function setArchived(id,archived){
  await call('archive',{id,archived})
  await refreshLibrary()
}
async function refreshLibrary(){
  info=await call('info')
  recent()
  if(modal.open&&modal.classList.contains('library'))renderLibrary()
}
async function moveToTrash(kind,key){
  if(busy||opening)throw Error('请先结束当前操作')
  if(kind==='project'?chat?.folder===key:chat?.id===key){
    await openChat(null,0,info.root,true)
    if(!ready)throw Error('无法切换到默认工作区')
  }
  await call('remove',{kind,key})
  await refreshLibrary()
}
function manageLibrary(tab){
  libraryTab=tab
  modal.classList.remove('managing')
  modal.classList.add('library')
  by('heading').textContent=tab==='trash'?'回收站':'项目与会话管理'
  by('back').hidden=false
  by('back').onclick=settings
  by('feature-footer').hidden=true
  const filter=by('filter')
  filter.hidden=false
  filter.value=''
  filter.placeholder=tab==='trash'?'搜索已删除的项目或会话':tab==='archive'?'搜索归档会话或路径':'搜索项目、会话或路径'
  filter.oninput=renderLibrary
  renderLibrary()
  if(!modal.open)modal.showModal()
  motion.page(1)
  by('back').focus()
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
function renderLibrary(){
  const {folders,chats,trash,retention}=info.library
  const list=by('list'),query=by('filter').value.trim().toLowerCase()
  const match=text=>text.toLowerCase().includes(query)
  const bin=libraryTab==='trash'
  const archived=libraryTab==='archive'
  list.replaceChildren()
  libraryTools.replaceChildren()
  const group=el('div','library-options')
  function option(label,active,fn){
    const b=button(null,label,fn)
    b.setAttribute('aria-pressed',String(active))
    group.append(b)
    return b
  }
  if(bin){
    libraryTools.append(el('span','','自动删除'),group)
    for(const days of [0,1,7,30]){
      const b=option(duration(days),days===retention,()=>libraryAction(async()=>{
        if(days===retention)return
        const count=trash.filter(t=>Date.now()-t.deletedAt>=days*86400000).length
        if(days&&count&&!await ask('retention',duration(days)+' · '+count+' 项已到期'))return
        await call('retention',days)
        await refreshLibrary()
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
    libraryTools.append(empty)
  }else{
    libraryTools.append(group)
    const count=chats.filter(c=>c.archivedAt).length
    for(const [tab,label] of [['project','项目'],['chat','会话'],['archive','已归档 · '+count]]){
      option(label,libraryTab===tab,()=>manageLibrary(tab)).dataset.tab=tab
    }
    libraryTools.append(button('trash-2','回收站 · '+trash.length,()=>manageLibrary('trash')))
  }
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
      const title=project?folderName(t.folder)+' · '+t.chats.length+' 条会话':t.chats[0].title
      if(!match([title,t.folder,...t.chats.map(c=>c.title)].join(' ')))continue
      const time=retention?t.deletedAt+retention*86400000:t.deletedAt
      const date=new Date(time).toLocaleString('zh-CN',{hour12:false})
      const line=row(project?'folder':'message-square',title,(!project&&t.chats[0].archivedAt?'已归档 · ':'')+t.folder+' · '+date+(retention?' 到期':' 移入'))
      action(line,'undo-2','还原',async()=>{
        await call('restore',t.id)
        await refreshLibrary()
      })
      action(line,'trash-2','永久删除',async()=>{
        if(!await ask('purge',title+'\n'+t.folder))return
        await call('purge',[t.id])
        await refreshLibrary()
      })
    }
  }else if(libraryTab==='project'){
    for(const folder of folders){
      if(!match(folder))continue
      const members=chats.filter(c=>c.folder===folder)
      const count=members.length,hidden=members.filter(c=>c.archivedAt).length
      const summary=count+' 条会话'+(hidden?'（含 '+hidden+' 条已归档）':'')
      const line=row('folder',folderName(folder)+' · '+summary,folder)
      if(folder===info.root)line.append(el('span','default-workspace','默认工作区'))
      else action(line,'trash-2','删除项目',async()=>{
        if(await ask('removeProject',folder+'\n包含 '+summary))await moveToTrash('project',folder)
      })
    }
  }else{
    const sessions=chats.filter(c=>Boolean(c.archivedAt)===archived)
    if(archived)sessions.sort((a,b)=>b.archivedAt-a.archivedAt)
    for(const c of sessions){
      if(!match(c.title+' '+c.folder))continue
      const date=archived?' · '+new Date(c.archivedAt).toLocaleString('zh-CN',{hour12:false})+' 归档':''
      const line=row(modes[c.mode][1],c.title,modes[c.mode][0]+' · '+c.folder+date)
      action(line,'message-square','打开会话',()=>{
        if(busy||opening)throw Error('请先结束当前操作')
        modal.close()
        return openChat(c.id)
      })
      action(line,archived?'archive-restore':'archive',archived?'取消归档':'归档会话',()=>setArchived(c.id,!archived))
      action(line,'trash-2','删除会话',async()=>{
        if(await ask('remove',c.title))await moveToTrash('chat',c.id)
      })
    }
  }
  if(!list.children.length)list.append(el('p','',query?'没有匹配的结果':bin?'回收站为空':archived?'暂无归档会话':'暂无会话'))
  libraryStatus.textContent=bin
    ?retention?'移入 '+duration(retention)+' 后永久删除。应用关闭期间到期的内容将在下次启动时清理。':'已关闭自动删除。回收站中的内容会保留到手动删除。'
    :archived?'归档会话不参与自动清理。取消归档后会重新显示在最近对话和搜索中。'
    :'删除后可在回收站还原。磁盘上的项目文件会保留。'
}
