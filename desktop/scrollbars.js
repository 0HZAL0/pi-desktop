// The browser delivers events over a native scrollbar to its scrollport.
// Listen in capture so nested scrollers don't activate their ancestors.
;(()=>{
  function align(){
    document.documentElement.style.setProperty('--bar-pixel',1/devicePixelRatio+'px')
    document.documentElement.style.setProperty('--scrollbar',Math.round(6*devicePixelRatio)/devicePixelRatio+'px')
    matchMedia('(resolution: '+devicePixelRatio+'dppx)').addEventListener('change',align,{once:true})
  }
  align()
  const timers=new WeakMap()
  let hot,held
  const scrollable=value=>value==='auto'||value==='scroll'
  function show(node,active){
    clearTimeout(timers.get(node))
    if(!node.classList.contains(active?'bar-active':'bar-scrolling')){
      node.classList.add('bar-host')
      node.classList.toggle('bar-active',active)
      node.classList.toggle('bar-scrolling',!active)
    }
    if(!active)timers.set(node,setTimeout(()=>node.classList.remove('bar-scrolling'),600))
  }
  function hover(node){
    if(hot===node)return
    if(hot)show(hot,false)
    hot=node
    if(hot)show(hot,true)
  }
  function edge(e){
    const node=e.target
    if(!(node instanceof HTMLElement))return
    const css=getComputedStyle(node)
    const y=scrollable(css.overflowY)&&node.scrollHeight>node.clientHeight
    const x=scrollable(css.overflowX)&&node.scrollWidth>node.clientWidth
    if(!x&&!y)return
    const rect=node.getBoundingClientRect()
    if(e.clientX<rect.left||e.clientX>=rect.right||e.clientY<rect.top||e.clientY>=rect.bottom)return
    const right=rect.right-parseFloat(css.borderRightWidth)-e.clientX
    const bottom=rect.bottom-parseFloat(css.borderBottomWidth)-e.clientY
    if((y&&right>=0&&right<parseFloat(css.getPropertyValue('--bar-track')))||
       (x&&bottom>=0&&bottom<parseFloat(css.getPropertyValue('--scrollbar'))))return node
  }
  document.addEventListener('scroll',e=>{
    const node=e.target
    if(!(node instanceof HTMLElement)||node===hot||node.tagName==='INPUT')return
    if(!node.classList.contains('bar-host')){
      const css=getComputedStyle(node)
      if(!scrollable(css.overflowX)&&!scrollable(css.overflowY))return
    }
    show(node,false)
  },true)
  document.addEventListener('pointermove',e=>{
    if(!held&&!e.buttons&&e.pointerType!=='touch')hover(edge(e))
  },true)
  document.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button!==0||e.pointerType==='touch')return
    hover(edge(e))
    if(hot)held=e.pointerId
  },true)
  document.addEventListener('pointerup',e=>{
    if(held!==e.pointerId)return
    held=null
    hover(edge(e))
  },true)
  function clear(){held=null;hover(null)}
  window.addEventListener('blur',clear)
  document.addEventListener('pointercancel',clear,true)
  document.addEventListener('pointerout',e=>{
    if(!held&&e.target===hot)hover(null)
  },true)
})()
