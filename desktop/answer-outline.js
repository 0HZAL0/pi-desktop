// Keep the original Markdown children in place so folding never resets code or tables.
const answerOutline=(()=>{
  const states=new WeakMap()
  let current,menu,links
  function detach(node){
    states.get(node)?.dock.remove()
  }
  function highlight(){
    if(!current||!menu.matches(':popover-open'))return
    if(!current.dock.isConnected){menu.hidePopover();return}
    const top=by('feed').getBoundingClientRect().top+36
    const visible=current.rows.filter(r=>!r.heading.classList.contains('section-hidden'))
    const active=visible.findLast(r=>r.heading.getBoundingClientRect().top<=top)||visible[0]
    current.rows.forEach((row,i)=>links.children[i]?.setAttribute('aria-current',row===active?'location':'false'))
  }
  function update(state){
    let hidden=false
    for(const child of state.node.children){
      const row=state.byHeading.get(child)
      if(row){
        hidden=row.parents.some(i=>state.closed.has(i))
        row.toggle.ariaExpanded=String(!state.closed.has(row.index))
        row.toggle.ariaLabel=state.closed.has(row.index)?'展开章节':'收起章节'
      }
      child.classList.toggle('section-hidden',hidden)
      if(row&&state.closed.has(row.index))hidden=true
    }
    if(current===state)highlight()
  }
  function list(state){
    const scroll=links.scrollTop
    links.replaceChildren(...state.rows.map(row=>{
      const btn=button(null,row.title,()=>{
        for(const i of [...row.parents,row.index])state.closed.delete(i)
        update(state)
        menu.hidePopover()
        row.heading.scrollIntoView({block:'start'})
      })
      btn.style.paddingInlineStart=10+row.parents.length*13+'px'
      return btn
    }))
    links.scrollTop=scroll
    highlight()
  }
  function open(state){
    if(!menu){
      menu=el('nav','answer-outline')
      menu.popover='auto'
      menu.ariaLabel='回答目录'
      const bar=el('div','')
      bar.append(el('strong','','回答目录'),button(null,'全部展开',()=>{
        current.closed.clear();update(current)
      }),button(null,'全部收起',()=>{
        current.closed=new Set(current.rows.map(r=>r.index));update(current)
      }))
      links=el('div','outline-links')
      menu.append(bar,links);document.body.append(menu)
      by('feed').addEventListener('scroll',highlight,{passive:true})
      menu.addEventListener('toggle',()=>{
        if(!menu.matches(':popover-open')){current=null;links.replaceChildren()}
      })
      window.addEventListener('resize',()=>menu.hidePopover())
    }
    if(menu.matches(':popover-open')&&current===state){menu.hidePopover();return}
    current=state
    const rect=state.dock.getBoundingClientRect()
    menu.style.left=Math.max(8,Math.min(innerWidth-296,rect.right-288))+'px'
    menu.style.top=Math.max(8,Math.min(innerHeight-Math.min(420,innerHeight*.65)-8,rect.top+32))+'px'
    menu.showPopover()
    list(state)
  }
  function render(node,text){
    const headings=Array.from(node.children).filter(h=>/^H[1-6]$/.test(h.tagName)&&h.textContent.trim())
    let state=states.get(node)
    if(headings.length<2||text.length<360){
      if(current&&current===state)menu.hidePopover()
      states.delete(node)
      return
    }
    if(!state){
      const dock=el('div','outline-dock')
      state={node,dock,closed:new Set()}
      const trigger=button('list','',()=>open(state))
      trigger.ariaLabel=trigger.dataset.tip='回答目录'
      dock.append(trigger)
      states.set(node,state)
    }
    node.prepend(state.dock)
    const stack=[]
    state.rows=headings.map((heading,index)=>{
      const depth=Number(heading.tagName[1])
      while(stack.length&&stack.at(-1).depth>=depth)stack.pop()
      const parents=stack.map(r=>r.index)
      stack.push({depth,index})
      const title=heading.textContent.trim()
      const toggle=button('chevron-down','',()=>{
        if(state.closed.has(index))state.closed.delete(index)
        else state.closed.add(index)
        update(state)
      })
      toggle.className='section-toggle'
      heading.prepend(toggle)
      return {heading,toggle,title,index,parents}
    })
    state.byHeading=new Map(state.rows.map(row=>[row.heading,row]))
    if(current===state)list(state)
    update(state)
  }
  return {render,detach}
})()
