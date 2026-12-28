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
    anchor.syncPins=()=>{
      for(const b of buttons.values())b.remove()
      let room=scope==='code'?Math.floor(((host.clientWidth||article.clientWidth)-228)/36):Object.keys(items).length
      for(const id of read(scope)){
        const b=buttons.get(id)
        if(!b||room--<=0)continue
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
    const items={}
    for(const [id,name] of Object.entries(studio.pages))items[id]=[glyph(id),name,()=>studio.open(id)]
    attach('composer',anchor,items)
    let frame
    const sync=()=>{
      cancelAnimationFrame(frame)
      frame=requestAnimationFrame(()=>anchor.syncPins())
    }
    new ResizeObserver(sync).observe(by('tools'))
    new MutationObserver(sync).observe(by('tools'),{subtree:true,attributes:true,attributeFilter:['hidden','aria-pressed','disabled']})
    window.addEventListener('storage',e=>{if(e.key?.startsWith('pi.pins.'))apply()})
  }
  const glyph=id=>({web:'globe',mcp:'plug',skills:'zap',models:'columns-2',memory:'book-open',notes:'brain',workflows:'workflow'})[id]||'blocks'
  return {configure,attach,apply,init}
})()
window.addEventListener('DOMContentLoaded',toolPins.init)
