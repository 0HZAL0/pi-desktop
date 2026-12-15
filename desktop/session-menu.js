function showSessionMenu(event,row,c){
  event.preventDefault()
  by('session-menu')?.hidePopover()
  const menu=el('div','')
  menu.id='session-menu'
  menu.popover='auto'
  menu.setAttribute('aria-label','会话操作')
  const {clientX:x,clientY:y}=event
  const close=()=>menu.hidePopover()
  const controller=new AbortController()
  const options={signal:controller.signal}
  menu.onbeforetoggle=e=>{
    if(e.newState!=='closed')return
    controller.abort()
    row.classList.remove('menu-open')
    menu.removeAttribute('id')
    queueMicrotask(()=>menu.remove())
  }
  function position(){
    const {offsetWidth:w,offsetHeight:h}=menu
    menu.style.left=Math.max(8,Math.min(x+2,innerWidth-w-8))+'px'
    menu.style.top=Math.max(8,y+2+h<=innerHeight-8?y+2:y-h-2)+'px'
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
    await call(action,{id:c.id,...updates})
    await refreshLibrary()
  }
  function rename(){
    menu.setAttribute('role','group')
    menu.replaceChildren()
    const form=el('form','')
    const field=el('input','')
    field.setAttribute('aria-label','会话名称')
    field.maxLength=120
    field.value=c.title
    const save=button('check','')
    save.ariaLabel='保存名称'
    field.oninput=()=>{save.disabled=!field.value.trim()}
    form.onsubmit=e=>{
      e.preventDefault()
      const title=field.value.trim()
      if(!title)return
      close()
      if(title!==c.title)change('rename',{title}).catch(fail)
    }
    form.append(field,save)
    menu.append(form)
    position()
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
    if(folder===c.folder)return
    await change('move',{folder})
    if(chat.id===c.id)await openChat(c.id,0,folder,true)
  }
  function destinations(){
    menu.replaceChildren()
    item('arrow-left','移至项目',main,true)
    menu.append(el('hr',''))
    item('folder-plus','打开本地文件夹',()=>move())
    for(const folder of info.library.folders){
      const label=folder===info.root?'默认工作区':folderName(folder)
      const b=item(folder===c.folder?'check':'folder',label,()=>move(folder))
      b.disabled=folder===c.folder
      b.lastChild.append(el('em','',folder))
    }
    position()
    menu.firstChild.focus({preventScroll:true})
  }
  function main(){
    menu.setAttribute('role','menu')
    menu.replaceChildren()
    item('pencil','重命名',rename,true)
    item(c.pinnedAt?'pin-off':'pin',c.pinnedAt?'取消置顶':'置顶',()=>change('pin',{pinned:!c.pinnedAt}))
    item('app-window','在新窗口中打开',()=>call('newWindow',c.id))
    item('folder-input','移至项目',destinations,true).append(icon('chevron-right'))
    menu.append(el('hr',''))
    item('git-branch','创建聊天分支',async()=>{
      if(busy||opening)return note('请先结束当前操作')
      const id=await call('branch',c.id)
      await refreshLibrary()
      await openChat(id,0,c.folder,true)
    })
    menu.append(el('hr',''))
    const archive=item('archive','归档',()=>confirmSessionAction(c,'archive',archive,true),true)
    const remove=item('trash-2','删除',()=>confirmSessionAction(c,'delete',remove,true),true)
    remove.className='danger'
    for(const action of [archive,remove])action.setAttribute('aria-haspopup','dialog')
    position()
    menu.firstChild.focus({preventScroll:true})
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
  menu.showPopover({source:row.firstChild})
  main()
  window.addEventListener('blur',close,options)
  window.addEventListener('resize',close,options)
  by('history-list').addEventListener('scroll',close,options)
}
