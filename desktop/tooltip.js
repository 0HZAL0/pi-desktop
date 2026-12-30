// A manual popover stays above modal dialogs and outside scroll clipping.
function installTooltips(window){
  const {document}=window
  const tip=document.createElement('div')
  tip.id='tooltip'
  tip.popover='manual'
  tip.setAttribute('role','tooltip')
  const selector='[data-tip],button[aria-label]'
  let owner,timer,keyboard=false
  const observer=new MutationObserver(()=>{
    if(!owner?.isConnected||!owner.getClientRects().length)hide()
    else if(tip.matches(':popover-open')&&tip.textContent!==label(owner))show()
  })
  const label=node=>node.dataset.tip||node.getAttribute('aria-label')
  function hide(){
    clearTimeout(timer)
    observer.disconnect()
    owner=null
    if(tip.matches(':popover-open'))tip.hidePopover()
  }
  function show(){
    if(!owner?.isConnected||!owner.getClientRects().length||owner.closest('.dragging')||!label(owner))return hide()
    const context=owner.id==='context-ring'
    if(owner.matches('[aria-controls="wb-layout"][aria-expanded=true]'))return hide()
    if(context&&owner.popoverTargetElement?.matches(':popover-open'))return hide()
    const rect=owner.getBoundingClientRect()
    tip.classList.toggle('context-tip',context)
    tip.textContent=label(owner)
    if(!tip.matches(':popover-open')){
      document.body.append(tip)
      tip.showPopover()
    }
    // Place the final box, independent of the entrance scale.
    const width=tip.offsetWidth,height=tip.offsetHeight
    const edge=8, gap=9
    const left=rect.left+(rect.width-width)/2
    const below=rect.bottom+gap
    const top=below+height<=window.innerHeight-edge?below:rect.top-gap-height
    tip.style.left=Math.max(edge,Math.min(left,window.innerWidth-edge-width))+'px'
    tip.style.top=Math.max(edge,top)+'px'
    observer.observe(document.body,{childList:true,subtree:true})
    observer.observe(owner,{attributes:true,attributeFilter:['data-tip','aria-label','hidden']})
  }
  function schedule(node,delay){
    if(owner===node)return
    hide()
    if(!node||document.querySelector('#popconfirm,#session-menu,#quick-menu:popover-open'))return
    owner=node
    timer=setTimeout(show,delay)
  }
  // Repainting under a stationary pointer can fire pointerover/out during
  // keyboard navigation. Only actual pointer movement takes back ownership.
  function hover(e){
    if(e.pointerType!=='touch'&&!e.buttons)schedule(e.target.closest(selector),250)
  }
  document.addEventListener('pointerover',e=>{if(!keyboard)hover(e)},true)
  document.addEventListener('pointermove',e=>{
    if(!keyboard||e.pointerType==='touch')return
    keyboard=false
    hover(e)
  },true)
  document.addEventListener('pointerout',e=>{
    if(!keyboard&&owner&&!owner.contains(e.relatedTarget))hide()
  },true)
  document.addEventListener('focusin',e=>{
    if(keyboard&&e.target.matches('button:focus-visible'))schedule(e.target.closest(selector),0)
  })
  document.addEventListener('keydown',e=>{keyboard=e.key==='Tab'||e.key==='Home'||e.key==='End'||e.key.startsWith('Arrow')},true)
  document.addEventListener('pointerdown',()=>{keyboard=false},true)
  for(const event of ['pointerdown','focusout','scroll','wheel','close','keydown','dragstart']){
    document.addEventListener(event,hide,true)
  }
  window.addEventListener('resize',hide)
  window.addEventListener('blur',hide)
  window.addEventListener('pagehide',hide)
}
installTooltips(window)
