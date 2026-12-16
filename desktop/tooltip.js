// A manual popover stays above modal dialogs and outside scroll clipping.
const flashTip=(()=>{
  const tip=document.createElement('div')
  tip.id='tooltip'
  tip.popover='manual'
  tip.setAttribute('role','tooltip')
  const selector='[data-tip],button[aria-label]'
  let owner,timer,keyboard=false,message=''
  const resize=new ResizeObserver(()=>{if(message)position()})
  const observer=new MutationObserver(()=>{
    if(!owner?.isConnected||!owner.getClientRects().length)hide()
    else if(tip.matches(':popover-open')&&tip.textContent!==label(owner))show()
  })
  const label=node=>message||node.dataset.tip||node.getAttribute('aria-label')
  function hide(){
    clearTimeout(timer)
    observer.disconnect()
    resize.disconnect()
    message=''
    owner=null
    if(tip.matches(':popover-open'))tip.hidePopover()
  }
  function show(){
    if(!owner?.isConnected||!owner.getClientRects().length||owner.closest('.dragging')||!label(owner))return hide()
    tip.textContent=label(owner)
    if(!tip.matches(':popover-open')){
      document.body.append(tip)
      tip.showPopover()
    }
    position()
    observer.observe(document.body,{childList:true,subtree:true})
    observer.observe(owner,{attributes:true,attributeFilter:['data-tip','aria-label','hidden']})
    if(message)resize.observe(owner)
  }
  function position(){
    const rect=owner.getBoundingClientRect()
    const {width,height}=tip.getBoundingClientRect()
    const edge=8, gap=9
    const left=rect.left+(rect.width-width)/2
    const below=rect.bottom+gap
    const above=rect.top-gap-height
    const top=message&&above>=edge?above:below+height<=innerHeight-edge?below:above
    tip.style.left=Math.max(edge,Math.min(left,innerWidth-edge-width))+'px'
    tip.style.top=Math.max(edge,top)+'px'
  }
  function schedule(node,delay){
    if(owner===node||message)return
    hide()
    if(!node||document.querySelector('#popconfirm,#session-menu'))return
    owner=node
    timer=setTimeout(show,delay)
  }
  document.addEventListener('pointerover',e=>{
    if(e.pointerType!=='touch'&&!e.buttons)schedule(e.target.closest(selector),250)
  },true)
  document.addEventListener('pointerout',e=>{
    if(owner&&!message&&!owner.contains(e.relatedTarget))hide()
  },true)
  document.addEventListener('focusin',e=>{
    if(keyboard&&e.target.matches('button:focus-visible'))schedule(e.target.closest(selector),0)
  })
  document.addEventListener('keydown',e=>{keyboard=e.key==='Tab'||e.key.startsWith('Arrow')},true)
  document.addEventListener('pointerdown',()=>{keyboard=false},true)
  for(const event of ['pointerdown','focusout','scroll','close','keydown','dragstart']){
    document.addEventListener(event,hide,true)
  }
  window.addEventListener('resize',hide)
  window.addEventListener('blur',hide)
  return (node,text)=>{
    clearTimeout(timer)
    observer.disconnect()
    resize.disconnect()
    owner=node
    message=text
    show()
    timer=setTimeout(hide,900)
  }
})()
