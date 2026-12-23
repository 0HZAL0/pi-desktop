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
    const label=document.createElement('span')
    label.textContent=text
    rollContent(button,label,direction)
  }
  function rollContent(button,label,direction,travel){
    const previous=button.firstElementChild
    const roll=direction&&previous&&document.body.classList.contains('motion')
    const resize=roll&&!travel?measure(button):null
    for(const child of button.children)cancel(child)
    button.replaceChildren(label)
    if(!roll)return
    resize?.()
    previous.setAttribute('aria-hidden','true')
    button.append(previous)
    const distance=direction*(travel||button.clientHeight)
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
  function liftPicker(node,top,height,lift){
    return play(node,[
      {top:(top+lift)+'px',height:(height-lift)+'px'},
      {top:top+'px',height:height+'px'}
    ],235)
  }
  const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'})
  function streamFade(){
    // Markdown replaces the DOM on every delta. Keep the original start time
    // for each still-fading range, measured in rendered text, not Markdown.
    const duration=260,stagger=24,maxDelay=300
    const pending=new Set()
    let length=0,ranges=[]
    return node=>{
      // The previous spans are detached. Don't keep animating discarded DOM.
      for(const span of pending)cancel(span)
      pending.clear()
      // Marked adds a trailing newline after blocks. It must not consume the
      // first character of the next delta, especially for one-character tokens.
      const now=performance.now(),content=node.textContent,next=content.trimEnd().length
      if(!document.body.classList.contains('motion')){
        length=next;ranges=[]
        return
      }
      ranges=ranges.filter(r=>now-r.time<duration&&r.start<next)
      if(next>length){
        // A delta may complete the preceding emoji or combining character.
        const tail=length&&graphemes.segment(content).containing(length-1)
        const offset=tail?tail.index+tail.segment.length:0
        const starts=Array.from(graphemes.segment(content.slice(offset,next)),s=>offset+s.index)
        // Compress the stagger on bursts rather than building a long queue.
        const last=ranges.at(-1)?.time??now-stagger
        const step=Math.min(stagger,(now+maxDelay-Math.max(last,now))/Math.max(1,starts.length))
        const first=Math.max(now,last+step)
        for(const [i,start] of starts.entries()){
          ranges.push({start,time:first+i*step})
        }
      }
      length=next
      if(!ranges.length)return
      // Walk only the tail, keeping inline formatting and code blocks intact.
      const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT)
      let text=walker.lastChild()
      let end=content.length,i=ranges.length-1
      while(text&&i>=0){
        const previous=walker.previousNode()
        const start=end-text.length
        if(start>=next){end=start;text=previous;continue}
        while(i>=0&&end>start){
          const range=ranges[i],from=Math.max(start,range.start)
          const part=from===start?text:text.splitText(from-start)
          if(from===range.start)i--
          end=from
          if(!part.data.trim())continue
          const span=document.createElement('span')
          part.replaceWith(span);span.append(part)
          const fade=span.animate([{opacity:0},{opacity:1}],{
            duration,delay:Math.max(0,range.time-now),fill:'backwards',easing:'ease-out'
          })
          fade.currentTime=Math.max(0,now-range.time)
          pending.add(span)
          running.set(span,fade)
          fade.onfinish=fade.oncancel=()=>{pending.delete(span);running.delete(span);span.replaceWith(part)}
        }
        text=previous
      }
    }
  }
  function home(initial=false){
    const find=id=>document.getElementById(id)
    play(find('assistant-hero').hidden?find('greeting-mark'):find('assistant-hero'),[
      {opacity:0,rotate:'-26deg',scale:.76},
      {opacity:1,rotate:'2deg',scale:1.035,offset:.72},
      {opacity:1,rotate:'0deg',scale:1}
    ],360)
    reveal(find('greeting'),8,265,35)
    if(initial)play(find('box'),[{opacity:0},{opacity:1}],285,65)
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
  // Synchronous menus are populated and positioned by their opening handlers.
  // Measure once before paint, after the native popover has entered the top layer.
  const openings=new WeakMap()
  document.addEventListener('beforetoggle',event=>{
    const menu=event.target
    if(!menu.matches('[popover="auto"]:not(.action-confirm)'))return
    if(openings.has(menu))cancelAnimationFrame(openings.get(menu))
    openings.delete(menu)
    if(event.newState==='closed'){
      // Reversing during expansion must not keep growing the fading menu.
      const size=running.get(menu)
      if(size){
        size.pause()
        menu.addEventListener('toggle',()=>afterClose(menu,()=>{
          if(running.get(menu)===size)cancel(menu)
        }),{once:true})
      }
      return
    }
    cancel(menu)
    // Checkpoints have a real empty shell, measured when the request settles.
    if(menu.id==='changes-menu'||!document.body.classList.contains('motion'))return
    openings.set(menu,requestAnimationFrame(()=>{
      openings.delete(menu)
      if(!menu.matches(':popover-open')||running.has(menu)||!menu.firstElementChild)return
      const height=menu.offsetHeight
      const list=menu.querySelector(':scope > :is(#model-list,#assistant-list,.slash-options,.attachment-options)')
      // Keep search / fixed actions visible. A menu without a heading
      // starts with its first row, including the attachment menu's first action.
      const row=list?.matches('.attachment-options,.slash-options')?list.firstElementChild:null
      const meter=menu.id==='context-card'
      const first=meter?menu.firstElementChild:menu.querySelector('button')||menu.firstElementChild
      const base=list?height-list.offsetHeight+(row?.offsetHeight||0):
        first.offsetHeight+height-menu.clientHeight+2*parseFloat(getComputedStyle(menu).paddingTop)
      if(height-base<2)return
      // The meter's inline editor can expand during the same frame as the card.
      const from={height:base+'px'},to={height:meter?'auto':height+'px'}
      if(menu.dataset.above==='true'){
        from.top=menu.offsetTop+height-base+'px'
        to.top=menu.offsetTop+'px'
      }
      play(menu,[from,to],235)
    }))
  },true)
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
    // Include ::backdrop, whose fade can outlast the panel.
    const exits=dialog.getAnimations({subtree:true}).filter(a=>a.effect?.target===dialog&&(
      a.transitionProperty==='display'||a.transitionProperty==='overlay'||a.effect.pseudoElement==='::backdrop'
    ))
    if(exits.length)await Promise.allSettled(exits.map(a=>a.finished))
    if(!dialog.open)cleanup()
  }
  // Keep the live page visible while its successor loads. If a second
  // selection interrupts the fade, only the newest request may commit.
  async function swapPage(dialog,body,panel,direction,current,commit){
    const old=body.firstElementChild
    if(old&&direction){
      const fade=play(old,[{opacity:getComputedStyle(old).opacity},{opacity:.22}],105)
      if(fade)await fade.finished.catch(()=>{})
    }
    if(!current())return
    const resize=old?measure(dialog):null
    body.replaceChildren(panel)
    if(direction)body.scrollTop=0
    commit()
    resize?.()
    if(old&&direction)play(panel,[{opacity:.22,translate:direction*14+'px 0'},
      {opacity:1,translate:'0 0'}],155)
  }
  function disposeDialog(dialog){
    dialog.addEventListener('beforetoggle',e=>{
      dialog.inert=e.newState==='closed'
      if(!dialog.inert)return
      for(const field of dialog.querySelectorAll('input[type=password]'))field.value=''
      // Retire editor IDs before another instance can claim them during exit.
      if(dialog.matches('.provider-dialog,.confirmation')){
        if(dialog.classList.contains('confirmation'))dialog.removeAttribute('id')
        for(const n of dialog.querySelectorAll('[id]'))n.removeAttribute('id')
      }
    })
    dialog.addEventListener('close',()=>{
      if(!dialog.open)afterClose(dialog,()=>dialog.remove())
    })
  }
  // Fade only the previous labels, without cloning interactive controls or IDs.
  function crossfade(node,direction){
    node.querySelector('.window-ghost')?.remove()
    if(!document.body.classList.contains('motion')||!node.offsetWidth)return
    const rect=node.getBoundingClientRect()
    const ghost=el('div','window-ghost')
    ghost.inert=true
    for(const item of node.querySelectorAll('button,.number-tick:not(.covered),.number-thumb')){
      if(!item.offsetWidth)continue
      const pos=item.getBoundingClientRect(),label=el('span','',item.textContent)
      Object.assign(label.style,{left:pos.left-rect.left+'px',top:pos.top-rect.top+'px',width:pos.width+'px',height:pos.height+'px'})
      ghost.append(label)
    }
    node.append(ghost)
    const fade=play(ghost,[{opacity:1},{opacity:0}],105)
    const remove=()=>ghost.remove()
    if(fade)fade.finished.then(remove,remove)
    else remove()
    node.classList.remove('window-enter')
    node.style.setProperty('--shift',14*direction+'px')
    void node.offsetWidth
    node.classList.add('window-enter')
    const enter=node.getAnimations({subtree:true}).find(a=>a.animationName==='window-enter')
    const finish=()=>{if(!node.getAnimations({subtree:true}).some(a=>a.animationName==='window-enter'))node.classList.remove('window-enter')}
    if(enter)enter.finished.then(finish,finish)
    else finish()
  }
  return {crossfade,swapPage,disposeDialog,sync,home,reveal,liftPicker,streamFade,page,measure,cancel,selection,afterClose,rollLabel,rollContent}
})()
