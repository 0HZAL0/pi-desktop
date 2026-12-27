// Organizing a chat never changes its mode, assistant, project or branch.
const chatOrganizer=(()=>{
  const selected=new Set()
  let enabled=false,tag='',group='',expanded=false,draft='',target='',anchor=null
  function reset(){
    enabled=false;tag='';group='';expanded=false;draft='';target='';anchor=null;selected.clear()
  }
  function render(sessions,archived,match){
    const panel=by('organize-tools')
    const groups=info.library.chatGroups||[],expected=JSON.stringify(groups)
    const mode=info.mode
    const allTags=[...new Set(sessions.flatMap(t=>t.tags||[]))]
    if(!allTags.includes(tag))tag=''
    if(!groups.some(g=>g.id===group))group=''
    const matches=c=>match([c.title,mode?c.folder:assistantTitle(c.assistantId),...(c.tags||[])].join(' '))
    const visible=sessions.filter(c=>matches(c)&&(!tag||c.tags?.includes(tag))&&(!group||c.chatGroup===group))
    const ids=new Set(visible.map(t=>t.id))
    for(const id of selected)if(!ids.has(id))selected.delete(id)
    const execute=(action,options={})=>libraryAction(async()=>{
      const ids=[...selected]
      const args={mode,action,ids,archived,expected,...options}
      if(action==='trash'){
        if(!await ask('trashChats',ids.length+' 条会话 · '+modes[mode][0]))return
        if(ids.includes(chat.id)){
          if(busy||opening)throw Error('当前会话有任务正在运行')
          await openChat(null,mode,info.root)
          if(!ready||ids.includes(chat.id))throw Error('无法退出当前会话')
        }
      }
      if(action==='dissolve'&&!await ask('dissolveChatGroup',groups.find(g=>g.id===args.group).name))return
      await call('organizeChats',args)
      selected.clear()
      if(['tag','untag'].includes(action))draft=''
      if(action==='dissolve')group=''
      await refreshLibrary({removing:action==='archive'||action==='trash'})
    })
    const toolbar=el('div','studio-row')
    const tags=formSelect('按标签筛选',[['','全部标签'],...allTags.map(v=>[v,'#'+v])],tag)
    const filter=formSelect('按分组筛选',[['','全部分组'],...groups.map(g=>[g.id,g.name])],group)
    tags.onchange=()=>{tag=tags.value;renderLibrary()}
    filter.onchange=()=>{group=filter.value;renderLibrary()}
    const batch=button('list-checks',enabled?'完成':'多选',()=>{enabled=!enabled;selected.clear();renderLibrary()})
    toolbar.append(tags,filter,batch,button('folder','分组',()=>{expanded=!expanded;renderLibrary()}))
    panel.append(toolbar)
    if(expanded){
      const title=studio.field('分组名称')
      title.maxLength=36
      toolbar.after(studio.row(title,button('plus','新建分组',()=>execute('create',{name:title.value}))))
      const box=el('div','organize-groups')
      for(const g of groups){
        const line=el('div','studio-row'),members=sessions.filter(c=>c.chatGroup===g.id)
        const handle=button('grip-vertical','',()=>{})
        handle.ariaLabel='拖动排序';handle.draggable=true
        handle.ondragstart=e=>e.dataTransfer.setData('application/pi-group',g.id)
        line.ondragover=e=>e.preventDefault()
        line.ondrop=e=>{
          e.preventDefault()
          const from=e.dataTransfer.getData('application/pi-group')
          const id=e.dataTransfer.getData('application/pi-chat')
          if(id&&ids.has(id))return execute('group',{ids:[id],group:g.id})
          if(from===g.id||!groups.some(t=>t.id===from))return
          const order=groups.map(t=>t.id).filter(id=>id!==from)
          order.splice(order.indexOf(g.id)+(e.clientY>line.getBoundingClientRect().top+line.offsetHeight/2?1:0),0,from)
          execute('order',{order})
        }
        line.append(handle,button(g.folded?'chevron-right':'chevron-down',g.name+' · '+members.length,()=>execute('fold',{group:g.id})),
          button('pencil','重命名',()=>{
            const name=studio.field('新分组名',g.name)
            name.maxLength=36
            line.replaceChildren(name,button('check','保存',()=>execute('rename',{group:g.id,name:name.value})),button('x','取消',()=>renderLibrary()))
            name.focus()
          }),button('folder-minus','解散',()=>execute('dissolve',{group:g.id})))
        box.append(line)
        if(!g.folded)for(const c of members.filter(matches))box.append(button('message-square',c.title,()=>{
          group=g.id;renderLibrary()
        }))
      }
      panel.append(box)
    }
    const actions=el('div','studio-stack'),checks=new Map()
    panel.append(actions)
    function update(){
      actions.replaceChildren()
      if(!enabled)return
      const n=selected.size
      const all=button('check',n&&n===visible.length?'取消全选':'全选结果',()=>{
        if(selected.size===visible.length)selected.clear()
        else for(const c of visible)selected.add(c.id)
        for(const [id,b] of checks)b.checked=selected.has(id)
        update()
      })
      const first=studio.row(all,el('small','','已选 '+n+' / '+visible.length))
      actions.append(first)
      if(!n)return
      const children=new Set(selected)
      for(let size=-1;size!==children.size;){
        size=children.size
        for(const c of visible)if(children.has(c.parentChat))children.add(c.id)
      }
      if(children.size>n)actions.append(button('git-branch','包含结果中的分支（+'+(children.size-n)+'）',()=>{
        for(const id of children){selected.add(id);checks.get(id).checked=true}
        update()
      }))
      first.append(button('pin','置顶',()=>execute('pin')),button('pin-off','取消置顶',()=>execute('unpin')),
        button('archive',archived?'取消归档':'归档',()=>execute(archived?'unarchive':'archive')),
        button('download','导出',()=>chatBackup({mode,ids:[...selected]})),button('trash-2','删除',()=>execute('trash')))
      const value=studio.field('多个标签用逗号分隔',draft)
      value.oninput=()=>{draft=value.value}
      const values=()=>value.value.split(/[,，]/).map(v=>v.trim()).filter(Boolean)
      actions.append(studio.row(value,button('plus','加标签',()=>execute('tag',{values:values()})),
        button('minus','减标签',()=>execute('untag',{values:values()}))))
      if(groups.length){
        const destination=formSelect('目标分组',groups.map(g=>[g.id,g.name]),groups.some(g=>g.id===target)?target:groups[0].id)
        destination.onchange=()=>{target=destination.value}
        actions.append(studio.row(destination,button('folder-plus','加入分组',()=>execute('group',{group:destination.value})),
          button('folder-minus','移出分组',()=>execute('group',{group:null}))))
      }
    }
    update()
    return {visible,decorate(line,c){
      if(expanded){
        line.draggable=true
        line.ondragstart=e=>e.dataTransfer.setData('application/pi-chat',c.id)
      }
      if(!enabled)return
      const check=el('input','')
      check.type='checkbox';check.ariaLabel='选择 '+c.title;check.checked=selected.has(c.id)
      checks.set(c.id,check)
      function choose(checked,range){
        const keys=[...ids],start=keys.indexOf(anchor),end=keys.indexOf(c.id)
        const changed=range&&start>=0?keys.slice(Math.min(start,end),Math.max(start,end)+1):[c.id]
        for(const id of changed){
          if(checked)selected.add(id)
          else selected.delete(id)
          checks.get(id).checked=checked
        }
        anchor=c.id
        update()
      }
      check.onclick=e=>choose(check.checked,e.shiftKey)
      line.onclick=e=>{
        if(e.target.closest('button,input'))return
        choose(!selected.has(c.id),e.shiftKey)
      }
      line.prepend(check)
    }}
  }
  return {reset,render}
})()
