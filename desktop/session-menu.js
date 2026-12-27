function showSidebarMenu(event,row,{session,folder}){
  event.preventDefault()
  by('session-menu')?.hidePopover()
  const menu=el('div','session-menu')
  menu.id='session-menu'
  menu.popover='auto'
  const project=!!folder
  const title=project?projectName(folder):session.title
  const pinned=project?!!projectPin(folder):!!session.pinnedAt
  menu.setAttribute('aria-label',project?'项目操作':'会话操作')
  const {clientX:x,clientY:y}=event
  const close=()=>menu.hidePopover()
  const controller=new AbortController()
  const options={signal:controller.signal}
  menu.onbeforetoggle=e=>{
    if(e.newState!=='closed')return
    controller.abort()
    row.classList.remove('menu-open')
    menu.inert=true
    menu.removeAttribute('id')
    queueMicrotask(()=>motion.afterClose(menu,()=>menu.remove()))
  }
  function position(){
    const {offsetWidth:w,offsetHeight:h}=menu
    const above=y+2+h>innerHeight-8
    menu.dataset.above=String(above)
    menu.style.left=Math.max(8,Math.min(x+2,innerWidth-w-8))+'px'
    menu.style.top=Math.max(8,above?y-h-2:y+2)+'px'
  }
  function item(symbol,label,run,stay=false){
    const b=button(symbol,label,async()=>{
      if(!stay)close()
      try{await run()}catch(e){fail(e)}
    })
    b.setAttribute('role','menuitem')
    menu.append(b)
    return b
  }
  async function change(action,updates){
    if(project)await call(action+'Project',{folder,...updates})
    else await call(action,{id:session.id,...updates})
    await refreshLibrary()
  }
  function rename(){
    const resized=motion.measure(menu,position)
    menu.setAttribute('role','group')
    menu.replaceChildren()
    const form=el('form','')
    const field=el('input','')
    field.setAttribute('aria-label',project?'项目显示名称':'会话名称')
    field.maxLength=120
    field.value=title
    const save=button('check','')
    save.ariaLabel='保存名称'
    field.oninput=()=>{save.disabled=!field.value.trim()}
    form.onsubmit=e=>{
      e.preventDefault()
      const value=field.value.trim()
      if(!value)return
      close()
      if(value!==title)change('rename',{title:value}).catch(fail)
    }
    form.append(field,save)
    menu.append(form)
    resized()
    field.focus({preventScroll:true})
    field.select()
  }
  async function move(folder){
    if(busy||opening)return note('请先结束当前操作')
    if(!folder){
      folder=await call('folder')
      if(!folder)return
      await refreshLibrary()
    }
    if(folder===session.folder)return
    await change('move',{folder})
    if(chat.id===session.id)await openChat(session.id,0,folder,true)
  }
  function destinations(){
    const resized=motion.measure(menu,position)
    menu.replaceChildren()
    item('arrow-left','移至项目',main,true)
    menu.append(el('hr',''))
    item('folder-plus','打开本地文件夹',()=>move())
    for(const folder of info.library.folders){
      if(!projectShown(folder)||info.library.projectMeta[folder]?.unlinked)continue
      const label=folder===info.root?'默认工作区':projectName(folder)
      const b=item(folder===session.folder?'check':'folder',label,()=>move(folder))
      b.disabled=folder===session.folder
      b.lastChild.append(el('em','',folder))
    }
    resized()
    menu.firstChild.focus({preventScroll:true})
  }
  function main(){
    const resized=menu.childElementCount?motion.measure(menu,position):position
    menu.setAttribute('role','menu')
    menu.replaceChildren()
    item('pencil','重命名',rename,true)
    item(pinned?'pin-off':'pin',pinned?'取消置顶':'置顶',()=>project?change('pin',{pinned:!pinned}):toggleSessionPin(session))
    if(project)projectItems()
    else sessionItems(session)
    resized()
    menu.firstChild.focus({preventScroll:true})
  }
  function projectItems(){
    menu.append(el('hr',''))
    if(info.library.projectMeta[folder]?.unlinked)item('link','关联文件夹',()=>call('associate',folder))
    else item('folder-open','在资源管理器中打开',()=>call('revealProject',folder))
    const mask=info.library.visibility?.[folder]
    if(mask){
      const owner=chat.id,mode=info.mode,other=3-mode
      const apply=async(value,open=false)=>{
        if(chat.id!==owner||info.mode!==mode)return
        if(!await call('visibilityProject',{folder,mask:value,id:owner}))return
        await refreshLibrary()
        if(chat.id!==owner)return
        if(open)await openChat(null,other,folder)
        else if(!(value&mode))note('已在当前模式隐藏项目，历史会话仍保留')
      }
      item(mode===1?'terminal':'book-open',mode===1?'在编程中打开':'在查阅中打开',()=>apply(3,true))
      const names=['','仅查阅','仅编程','两者可见']
      item('eye','项目可见性 · '+names[mask],()=>{
        const resized=motion.measure(menu,position)
        menu.replaceChildren()
        item('arrow-left','返回',main,true)
        for(const value of [1,2,3])item(mask===value?'check':'folder',names[value],()=>apply(value))
        resized();menu.children[mask].focus({preventScroll:true})
      },true)
    }
    item('download','导出项目聊天记录',()=>chatBackup({folder,mode:info.mode}))
    menu.append(el('hr',''))
    const archive=item('archive','归档聊天',()=>confirmAction(archive,'archive','归档',async()=>{
      await call('archiveProject',folder)
      await refreshLibrary({removing:true})
    }),true)
    archive.disabled=!visibleChats().some(c=>c.folder===folder)
    menu.append(el('hr',''))
    if(!info.library.projectMeta[folder]?.unlinked){
      const detach=item('folder-minus','移除项目',()=>{
        const scope={...projectScope(folder),keepHistory:true}
        confirmAction(detach,'delete','移除',()=>moveToTrash('project',folder,scope),null,scope)
      },true)
      detach.setAttribute('aria-haspopup','dialog')
    }
    const remove=item('trash-2','项目和会话移入回收站',()=>{
      const scope=projectScope(folder)
      confirmAction(remove,'delete','移除',()=>moveToTrash('project',folder,scope),null,scope)
    },true)
    remove.className='danger'
    for(const action of [archive,remove])action.setAttribute('aria-haspopup','dialog')
  }
  function sessionItems(c){
    item('app-window','在新窗口中打开',()=>call('newWindow',c.id))
    if(info.mode)item('folder-input','移至项目',destinations,true).append(icon('chevron-right'))
    menu.append(el('hr',''))
    item('git-branch','创建聊天分支',async()=>{
      if(busy||opening)return note('请先结束当前操作')
      const id=await call('branch',c.id)
      await openChat(id,0,c.folder,true)
      if(!ready)await refreshLibrary()
    })
    item('download','导出会话',()=>chatBackup({id:c.id,mode:info.mode}))
    menu.append(el('hr',''))
    const archive=item('archive','归档',()=>confirmSessionAction(c,'archive',archive,true),true)
    const remove=item('trash-2','删除',()=>confirmSessionAction(c,'delete',remove,true),true)
    remove.className='danger'
    for(const action of [archive,remove])action.setAttribute('aria-haspopup','dialog')
  }
  menu.onkeydown=e=>{
    if(e.key==='Tab')return close()
    if(e.target.tagName==='INPUT')return
    const items=[...menu.querySelectorAll('[role=menuitem]:enabled')]
    const i=items.indexOf(e.target)
    const next={ArrowDown:(i+1)%items.length,ArrowUp:(i+items.length-1)%items.length,Home:0,End:items.length-1}[e.key]
    if(next!==undefined){e.preventDefault();items[next]?.focus()}
  }
  menu.oncontextmenu=e=>e.preventDefault()
  row.classList.add('menu-open')
  document.body.append(menu)
  menu.showPopover({source:project?row:row.firstChild})
  main()
  window.addEventListener('blur',close,options)
  window.addEventListener('resize',close,options)
  by('history-list').addEventListener('scroll',close,options)
}
