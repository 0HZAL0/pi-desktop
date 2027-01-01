const toolPins=(()=>{
  const key=scope=>'pi.pins.'+(chat?.mode??0)+'.'+scope
  function read(scope){
    try{
      const items=JSON.parse(localStorage.getItem(key(scope)))
      if(Array.isArray(items))return [...new Set(items.filter(i=>typeof i==='string'))]
    }catch{}
    return []
  }
  function save(scope,items){
    localStorage.setItem(key(scope),JSON.stringify(items))
    apply(scope)
  }
  function toggle(scope,id){
    const list=read(scope)
    save(scope,list.includes(id)?list.filter(i=>i!==id):[...list,id])
  }
  function configure(scope,id){
    const active=read(scope).includes(id)
    const pin=button(active?'pin-off':'pin','',()=>{
      toggle(scope,id)
      pin.replaceWith(configure(scope,id))
    })
    pin.ariaLabel=pin.dataset.tip=active?'取消固定':'固定到工具栏'
    return pin
  }
  let dragging
  // Keep the original controls as the source of truth, including their hidden and disabled states.
  function fitComposer(host){
    const menu=by('tools-menu'),more=by('tools-more'),focused=document.activeElement
    const previous=host.querySelectorAll('[data-folded]')
    for(const b of previous)b.removeAttribute('data-folded')
    host.removeAttribute('data-tight')
    let excess=by('send').getBoundingClientRect().right-host.getBoundingClientRect().right
    if(excess>.5){
      // Measure once before hiding anything, including the space needed for the menu trigger.
      const gap=parseFloat(getComputedStyle(host).columnGap),fold=[]
      excess+=parseFloat(getComputedStyle(more).width)+gap
      for(const id of ['changes','studio','freefall-tool','cu-settings','attachment-count','context-ring','computer-tool','queue']){
        const b=by(id)
        if(!b||b.hidden)continue
        excess-=b.getBoundingClientRect().width+gap+parseFloat(getComputedStyle(b).marginLeft)
        fold.push(b)
        if(excess<=.5)break
      }
      for(const b of fold)b.toggleAttribute('data-folded',true)
      host.toggleAttribute('data-tight',excess>.5)
    }
    for(const id of ['changes','context-ring']){
      by(id==='changes'?'changes-menu':'context-card').toggleAttribute('data-overflow-anchor',by(id).hasAttribute('data-folded'))
    }
    if(menu.matches(':popover-open')){
      if(!more.offsetWidth)menu.hidePopover()
      else renderTools(menu)
    }
    if(focused.hasAttribute('data-folded'))more.focus({preventScroll:true})
    else if((focused===more||menu.contains(focused))&&!more.offsetWidth)previous[0]?.focus({preventScroll:true})
  }
  function renderTools(menu){
    const active=menu.contains(document.activeElement)?document.activeElement.dataset.source:null
    const rows=[]
    for(const b of by('tools').querySelectorAll('[data-folded]:not([hidden])')){
      const count=b.id==='queue'?b.lastElementChild.textContent:''
      const label=b.ariaLabel+(count?' · '+count:'')
      const existing=menu.querySelector('[data-source="'+b.id+'"]')
      if(existing&&existing.textContent===label&&existing.disabled===b.disabled){
        rows.push(existing.parentElement);continue
      }
      const item=button(null,label,()=>{
        menu.hidePopover()
        if(!b.hidden&&b.hasAttribute('data-folded'))b.click()
      })
      item.dataset.source=b.id
      item.disabled=b.disabled
      item.prepend(b.id==='context-ring'?icon('chart-pie'):b.id==='cu-settings'?icon('settings'):b.querySelector('svg').cloneNode(true))
      const row=el('div','action-row')
      row.append(item);rows.push(row)
    }
    if(rows.length===menu.childElementCount&&rows.every((row,i)=>menu.children[i]===row))return
    menu.replaceChildren(...rows)
    if(active)menu.querySelector('[data-source="'+active+'"]')?.focus({preventScroll:true})
  }
  function attach(scope,anchor,items){
    const host=anchor.parentElement
    const buttons=new Map()
    for(const [id,[glyph,label,fn]] of Object.entries(items)){
      const b=button(glyph,'',fn)
      b.dataset.tip=b.ariaLabel=label
      b.className='tool-pin'
      b.draggable=true
      b.onmousedown=e=>{if(e.button===2)e.preventDefault()}
      b.ondragstart=e=>{dragging={host,id};e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',label)}
      b.ondragover=e=>{if(dragging?.host===host)e.preventDefault()}
      b.ondrop=e=>{
        if(dragging?.host!==host)return
        e.preventDefault()
        const order=read(scope),from=order.indexOf(dragging.id),to=order.indexOf(id)
        if(from>=0&&to>=0&&from!==to){order.splice(from,1);order.splice(to,0,dragging.id);save(scope,order)}
        dragging=null
      }
      b.ondragend=()=>{dragging=null}
      b.oncontextmenu=e=>{e.preventDefault();toggle(scope,id)}
      buttons.set(id,b)
    }
    anchor.dataset.pinScope=scope
    let lastPins
    anchor.syncPins=()=>{
      const pins=read(scope).filter(id=>buttons.has(id))
      if(scope==='code'){
        const room=pins.length?Math.max(0,Math.floor(((host.clientWidth||codeColumn||article.clientWidth)-228)/36)):0
        pins.length=Math.min(pins.length,room)
        const key=pins.join(',')
        if(lastPins===key)return
        lastPins=key
      }
      for(const b of buttons.values())b.remove()
      if(scope==='composer')fitComposer(host)
      for(const id of pins){
        const b=buttons.get(id)
        host.insertBefore(b,anchor)
        if(scope==='composer'&&(host.scrollWidth>host.clientWidth+1||host.clientWidth<520||
          by('send').getBoundingClientRect().right>host.getBoundingClientRect().right+2)){
          b.remove();break
        }
      }
    }
    anchor.syncPins()
  }
  function apply(scope){
    for(const a of document.querySelectorAll('[data-pin-scope]'))if((!scope||a.dataset.pinScope===scope)&&typeof a.syncPins==='function')a.syncPins()
  }
  function init(){
    const anchor=by('studio')
    const menu=by('tools-menu')
    menu.onbeforetoggle=e=>{if(e.newState==='open')renderTools(menu)}
    const items={}
    for(const [id,name] of Object.entries(studio.pages))items[id]=[glyph(id),name,()=>studio.open(id)]
    attach('composer',anchor,items)
    let frame
    const sync=()=>{
      cancelAnimationFrame(frame)
      frame=requestAnimationFrame(()=>anchor.syncPins())
    }
    const tools=by('tools')
    const size=new ResizeObserver(entries=>{
      // Fit the toolbar before this width is painted. Child-only changes can
      // still be batched because fitting may itself change the effort label.
      if(!entries.some(entry=>entry.target===tools))return sync()
      cancelAnimationFrame(frame)
      anchor.syncPins()
    })
    size.observe(tools)
    size.observe(by('effort'))
    const changes=new MutationObserver(sync)
    changes.observe(tools,{subtree:true,attributes:true,attributeFilter:['hidden','aria-pressed','disabled']})
    for(const id of ['queue','attachment-count','permission','effort'])changes.observe(by(id),{childList:true,subtree:true})
    window.addEventListener('storage',e=>{if(e.key?.startsWith('pi.pins.'))apply()})
  }
  const glyph=id=>({web:'globe',mcp:'plug',skills:'zap',models:'columns-2',memory:'book-open',notes:'brain',workflows:'workflow'})[id]||'blocks'
  return {configure,attach,apply,init}
})()
window.addEventListener('DOMContentLoaded',toolPins.init)
