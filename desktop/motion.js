// The live layout always owns the final position. Interrupting a move never
// needs a timeout or a callback to restore focus, visibility or input.
const motion = (() => {
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  const running=new Map()
  const settle='cubic-bezier(.2,.78,.2,1)'
  function sync(){
    const on=features.enabled('motion')&&!reduced.matches
    document.body.classList.toggle('motion',on)
    if(!on){
      for(const animation of running.values())animation.cancel()
      running.clear()
    }
  }
  reduced.addEventListener('change',sync)
  sync()
  function cancel(node){
    running.get(node)?.cancel()
    running.delete(node)
  }
  function play(node,frames,duration,delay=0){
    if(!document.body.classList.contains('motion')||!node?.getClientRects().length)return
    cancel(node)
    const animation=node.animate(frames,{duration,delay,easing:settle,fill:'backwards'})
    running.set(node,animation)
    animation.onfinish=animation.oncancel=()=>{if(running.get(node)===animation)running.delete(node)}
    return animation
  }
  function rollLabel(button,text,direction){
    const previous=button.firstElementChild
    const label=document.createElement('span')
    label.textContent=text
    const roll=direction&&previous&&document.body.classList.contains('motion')
    const resize=roll&&measure(button)
    for(const child of button.children)cancel(child)
    button.replaceChildren(label)
    if(!roll)return
    resize()
    previous.setAttribute('aria-hidden','true')
    button.append(previous)
    const distance=direction*button.clientHeight
    const center={translate:'0 0',opacity:1}
    const away=y=>({translate:'0 '+y+'px',opacity:0})
    play(label,[away(-distance),center],205)
    const exit=play(previous,[center,away(distance)],205)
    if(!exit)return previous.remove()
    const remove=()=>previous.remove()
    exit.finished.then(remove,remove)
  }
  function reveal(node,y=8,duration=185,delay=0){
    play(node,[{opacity:0,translate:'0 '+y+'px'},{opacity:1,translate:'0 0'}],duration,delay)
  }
  function home(initial=false){
    const find=id=>document.getElementById(id)
    play(find('greeting-mark'),[
      {opacity:0,rotate:'-26deg',scale:.76},
      {opacity:1,rotate:'2deg',scale:1.035,offset:.72},
      {opacity:1,rotate:'0deg',scale:1}
    ],360)
    reveal(find('greeting'),8,265,35)
    if(initial)reveal(find('box'),12,285,65)
    if(!find('tips').hidden){
      Array.from(find('tips').children).forEach((node,i)=>reveal(node,6,190,115+i*24))
    }
  }
  function layout(change){
    if(!document.body.classList.contains('motion'))return change()
    const box=document.getElementById('box')
    const top=box.getBoundingClientRect().top
    cancel(box)
    change()
    const dy=top-box.getBoundingClientRect().top
    if(Math.abs(dy)>1)play(box,[{translate:'0 '+dy+'px'},{translate:'0 0'}],285)
  }
  function page(direction){
    const list=document.getElementById('list')
    list.scrollTop=0
    play(list,[{opacity:.2,translate:(direction*18)+'px 0'},{opacity:1,translate:'0 0'}],195)
  }
  // Measure before a synchronous render. A second render starts at the current
  // animated dimensions, while the content always uses its natural font size.
  function measure(node,position){
    if(!document.body.classList.contains('motion')||!node?.offsetWidth||node.open===false)return position||(()=>{})
    const width=node.offsetWidth,height=node.offsetHeight,left=node.offsetLeft,top=node.offsetTop
    return ()=>{
      cancel(node)
      if(!node.offsetWidth||node.open===false)return
      const from={},to={}
      const dimensions=[['width',width,node.offsetWidth],['height',height,node.offsetHeight]]
      if(position){
        position()
        dimensions.push(['left',left,node.offsetLeft],['top',top,node.offsetTop])
      }
      for(const [key,start,end] of dimensions){
        if(Math.abs(start-end)<2)continue
        from[key]=start+'px'
        to[key]=end+'px'
      }
      if(Object.keys(from).length)play(node,[from,to],235)
    }
  }
  function selection(group){
    const active=group?.querySelector('[aria-pressed=true]')
    if(!active||!document.body.classList.contains('motion'))return ()=>{}
    const rect=active.querySelector('.option-marker').getBoundingClientRect()
    const x=rect.left-group.getBoundingClientRect().left
    return next=>{
      const target=next.querySelector('[aria-pressed=true]')
      if(!target||target===active||!rect.width||!target.offsetWidth)return
      const dx=x-target.offsetLeft
      if(Math.abs(dx)<1)return
      const marker=target.querySelector('.option-marker')
      play(marker,[{translate:dx+'px 0',scale:(rect.width/target.offsetWidth)+' 1'},{translate:'0 0',scale:'1 1'}],205)
    }
  }
  async function afterClose(dialog,cleanup){
    const exits=dialog.getAnimations().filter(a=>a.transitionProperty==='display'||a.transitionProperty==='overlay')
    if(exits.length)await Promise.allSettled(exits.map(a=>a.finished))
    if(!dialog.open)cleanup()
  }
  return {sync,home,layout,reveal,page,measure,selection,afterClose,rollLabel}
})()
