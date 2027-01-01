// Keep the conversation and work tabs mounted when their positions change.
window.arrangeWorkspace=({panel,layout,glyph,detach})=>{
  const panes=by('panes'),conversation=by('chat-pane')
  const full=panel.querySelector('[data-op=full]'),divider=panel.querySelector('.wb-divider')
  const vertical=()=>['top','bottom'].includes(panel.dataset.dock)
  const leading=()=>['top','left'].includes(panel.dataset.dock)
  const filled=()=>panel.classList.contains('wb-full')
  const detached=()=>panel.ownerDocument!==document
  panel.dataset.dock='right'
  const menu=el('div','action-layout-menu')
  menu.id='wb-layout'
  menu.popover='auto'
  menu.role='dialog'
  menu.ariaLabel='工作面板布局'
  full.setAttribute('aria-haspopup','dialog')
  full.setAttribute('aria-controls',menu.id)
  full.ariaExpanded='false'
  const choices=new Map()
  function group(title,options){
    const row=el('div','')
    row.role='group';row.ariaLabel=title
    for(const [key,name] of Object.entries(options)){
      const b=button(null,'',()=>place(key))
      b.dataset.place=key
      b.ariaLabel=b.dataset.tip=name
      b.append(el('span','wb-shape'))
      choices.set(key,b);row.append(b)
    }
    menu.append(el('small','',title),row)
  }
  group('移动',{left:'移到左侧',right:'移到右侧',top:'移到上方',bottom:'移到下方'})
  group('填充并排列',{fill:'填满工作区',equal:'均分聊天和工作面板'})
  const pop=button('app-window','在新窗口中打开',()=>{closeMenu();detach()})
  pop.dataset.place='window'
  menu.append(document.createElement('hr'),pop)
  document.body.append(menu)

  let timer,move,resizePointer=null,placement=0
  const menuOpen=()=>menu.matches(':popover-open')
  function closeMenu(){
    clearTimeout(timer)
    if(menuOpen())menu.hidePopover()
    full.ariaExpanded='false'
  }
  function showMenu(keyboard=false){
    clearTimeout(timer)
    if(panel.hidden||detached()||resizePointer!==null||!full.getClientRects().length)return
    if(!menuOpen()){
      if(document.querySelector('dialog[open],[popover=auto]:popover-open'))return
      const a=full.getBoundingClientRect()
      const equal=vertical()?Math.abs(panel.offsetHeight-conversation.offsetHeight)<=1:
        Math.abs(panel.offsetWidth-conversation.offsetWidth)<=1
      for(const [key,b] of choices)b.ariaPressed=String(key==='fill'?filled():key==='equal'?!filled()&&equal:key===panel.dataset.dock)
      full.ariaExpanded='true'
      menu.showPopover({source:full})
      const above=a.bottom+6+menu.offsetHeight>innerHeight-8
      menu.dataset.above=String(above)
      menu.style.top=(above?a.top-6-menu.offsetHeight:a.bottom+6)+'px'
      menu.style.left=Math.max(8,a.right-menu.offsetWidth)+'px'
    }
    if(keyboard)choices.get(panel.dataset.dock).focus()
  }
  function leave(){
    clearTimeout(timer)
    if(!menu.contains(document.activeElement))timer=setTimeout(closeMenu,190)
  }
  full.addEventListener('pointerenter',e=>{
    if(e.pointerType==='touch'||e.buttons||detached())return
    clearTimeout(timer)
    timer=setTimeout(showMenu,180)
  })
  full.addEventListener('pointerleave',leave)
  full.addEventListener('pointerdown',closeMenu)
  full.addEventListener('keydown',e=>{
    if(e.key==='ArrowDown'){e.preventDefault();showMenu(true)}
  })
  menu.onpointerenter=()=>clearTimeout(timer)
  menu.onpointerleave=leave
  menu.onbeforetoggle=e=>{if(e.newState==='closed')full.ariaExpanded='false'}
  menu.onkeydown=e=>{
    const keys={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}
    if(!Object.hasOwn(keys,e.key))return
    const all=[...choices.values(),pop]
    e.preventDefault()
    all[(all.indexOf(document.activeElement)+keys[e.key]+all.length)%all.length].focus()
  }
  menu.onfocusout=e=>{if(!menu.contains(e.relatedTarget))closeMenu()}

  // Animate from the old on-screen rectangles to the new layout without changing
  // DOM order, reloading a web page, or disturbing unsaved text and selections.
  const pair=[conversation,panel]
  function finishMove(){
    if(!move)return
    move.skipTransition?.()
    move=null
    pair.forEach(motion.cancel)
    panes.classList.remove('wb-moving')
    layout()
  }
  function track(animation){
    move=animation
    panes.classList.add('wb-moving')
    const done=()=>{if(move===animation)finishMove()}
    animation.finished.then(done,done)
  }
  function applyPlacement(key){
    if(key!=='fill'){
      if(!filled()||key!==panel.dataset.dock)panel.classList.add('wb-split')
      if(key==='equal')panel.classList.add('wb-equal')
      else panel.dataset.dock=key
    }
    const fill=key==='fill'
    panel.classList.toggle('wb-full',fill)
    glyph('full',fill?'minimize-2':'maximize-2',fill?'恢复工作面板分屏':'全屏显示工作面板')
    divider.ariaOrientation=vertical()?'horizontal':'vertical'
    divider.ariaLabel=vertical()?'调整工作面板高度，双击恢复默认':'调整工作面板宽度，双击恢复默认'
    conversation.inert=fill&&!panel.hidden
  }
  function place(key){
    closeMenu()
    const request=++placement,before=pair.map(n=>n.getBoundingClientRect())
    const animate=!filled()&&key!=='fill'&&key!==panel.dataset.dock&&document.body.classList.contains('motion')
    const reflow=key==='equal'||vertical()!==['top','bottom'].includes(key)
    finishMove()
    if(animate&&reflow&&document.startViewTransition){
      // Text wraps differently after changing axes. Crossfade the two rendered
      // layouts instead of stretching glyphs to the opposite aspect ratio.
      const transition=document.startViewTransition(()=>{
        if(request===placement)applyPlacement(key)
      })
      transition.ready.catch(()=>{}) // A minimized window may skip the transition.
      track(transition)
    }else{
      applyPlacement(key)
    }
    if(animate&&!reflow){
      const after=pair.map(n=>n.getBoundingClientRect())
      const animations=[]
      for(const [i,node] of pair.entries()){
        const a=before[i],b=after[i]
        if(!a.width||!b.width||!a.height||!b.height)continue
        const x=a.left-b.left,y=a.top-b.top
        if(!x&&!y)continue
        const frames=[{transform:'translate('+x+'px,'+y+'px)'},{transform:'none'}]
        const animation=motion.play(node,frames,320)
        if(animation)animations.push(animation.finished)
      }
      if(animations.length)track({finished:Promise.allSettled(animations)})
    }
    layout()
  }
  function reset(){
    closeMenu()
    finishMove()
    endResize()
    document.querySelector('main>header').classList.toggle('with-panel',!panel.hidden&&!detached())
    conversation.inert=!panel.hidden&&!detached()&&filled()&&!document.body.classList.contains('summary-docked')
  }
  window.addEventListener('resize',reset)
  window.addEventListener('blur',closeMenu)
  new MutationObserver(reset).observe(panel,{attributeFilter:['hidden']})
  new MutationObserver(()=>{
    if(document.body.classList.contains('summary-docked')||conversation.inert!==(!panel.hidden&&!detached()&&filled()))reset()
  }).observe(document.body,{attributeFilter:['class']})

  function resize(size){
    const col=vertical(),r=panes.getBoundingClientRect()
    const variable=col?'--wb-height':'--wb-width'
    const key=col?'pi.workspace.height':panel.dataset.page&&panel.dataset.page!=='web'?'pi.workspace.width.'+panel.dataset.page:'piBrowserWidth'
    panel.classList.remove('wb-equal')
    if(size===null){
      panel.style.removeProperty(variable)
      localStorage.removeItem(key)
    }else{
      const px=Math.round(col?Math.max(200,Math.min(r.height-240,size)):Math.max(360,Math.min(r.width-340,size)))
      panel.style.setProperty(variable,px+'px')
      localStorage.setItem(key,String(px))
    }
    layout()
  }
  for(const [key,variable] of [['piBrowserWidth','--wb-width'],['pi.workspace.height','--wb-height']]){
    const value=Number(localStorage.getItem(key))
    if(Number.isFinite(value)&&value>0)panel.style.setProperty(variable,value+'px')
  }
  divider.onpointerdown=e=>{
    if(e.button!==0||resizePointer!==null)return
    closeMenu()
    divider.setPointerCapture(e.pointerId)
    resizePointer=e.pointerId
    panel.classList.add('wb-resizing');layout()
  }
  // Detaching the native page can drop capture and emit a buttonless move.
  window.addEventListener('pointermove',e=>{
    if(e.pointerId!==resizePointer||!(e.buttons&1))return
    if(!divider.hasPointerCapture(e.pointerId))divider.setPointerCapture(e.pointerId)
    const r=panes.getBoundingClientRect()
    resize(vertical()?(leading()?e.clientY-r.top:r.bottom-e.clientY):(leading()?e.clientX-r.left:r.right-e.clientX))
  },true)
  function endResize(e){
    if(resizePointer===null||e&&e.type!=='blur'&&e.pointerId!==resizePointer)return
    if(divider.hasPointerCapture(resizePointer))divider.releasePointerCapture(resizePointer)
    resizePointer=null
    panel.classList.remove('wb-resizing')
    layout()
  }
  window.addEventListener('pointerup',endResize,true)
  window.addEventListener('pointercancel',endResize,true)
  window.addEventListener('blur',endResize)
  divider.ondblclick=()=>resize(null)
  divider.onkeydown=e=>{
    const step=(vertical()?{ArrowUp:-24,ArrowDown:24}:{ArrowLeft:-24,ArrowRight:24})[e.key]
    if(e.key==='Home')resize(null)
    else if(step)resize((vertical()?panel.offsetHeight:panel.offsetWidth)+(leading()?step:-step))
    else return
    e.preventDefault()
  }
  return {toggle:()=>place(filled()?panel.dataset.dock:'fill'),reset}
}
