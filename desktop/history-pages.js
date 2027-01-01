// Keep message elements direct children of the article. This preserves the
// question/action adjacency, sticky toolbars and the last-reply CSS rules.
const historyPages=(()=>{
  const size=6,tail=12,ahead=2400
  const touched=new WeakSet()
  let observer,frame=0,measure=0,retireTimer
  const pending=new Set()
  function disconnect(){
    observer?.disconnect()
    observer=null
    feed.removeEventListener('scroll',coverJump)
    pending.clear()
    cancelAnimationFrame(frame);frame=0
    cancelAnimationFrame(measure);measure=0
    clearTimeout(retireTimer)
  }
  function gapFor(index,height){
    const gap=el('div','history-space')
    gap.style.height=height+'px'
    gap.style.overflowAnchor='none'
    gap.setAttribute('aria-hidden','true')
    gap.start=index
    return gap
  }
  function eligible(turn){
    return turn?.complete&&turn.user&&turn.steps[0].m===turn.user
  }
  // Calibrate unloaded rows from the last rendered turns at this column
  // width. Do not measure the whole history or move a reader mid-scroll.
  function shape(turn){
    const text=turn.final.text
    return [turn.steps.length,!!turn.user.attachmentLayout,
      text.includes('\n'),text.includes('```')||text.includes('~~~')].join('/')
  }
  function heightFor(turn,samples){
    // A one-character difference (e.g. 31 vs 32) need not change the line
    // count. Use the nearest comparable question and reply, across boundaries.
    let distance=32,height
    for(const sample of samples.get(shape(turn))||[]){
      const delta=Math.abs(sample.question-turn.steps[0].text.length)+Math.abs(sample.reply-turn.final.text.length)
      if(delta<distance){
        distance=delta
        height=sample.height
        if(!delta)break
      }
    }
    return height??estimate(turn)
  }
  function calibrate(){
    measure=0
    if(!observer||distanceToEnd()>1)return
    const {records}=transcript,width=article.clientWidth
    if(!width)return
    const samples=new Map()
    // Prefer the visible end of the article, where DOMRect coordinates retain
    // the most precision at fractional display scales.
    for(let i=records.length-2;i>=records.length-tail;i--){
      const {turn,first}=records[i]
      if(!eligible(turn)||!first?.isConnected||first.hidden||touched.has(first)||!records[i+1].first)continue
      const height=records[i+1].first.getBoundingClientRect().top-first.getBoundingClientRect().top
      if(height>0){
        const key=shape(turn)
        if(!samples.has(key))samples.set(key,[])
        samples.get(key).push({height,question:turn.steps[0].text.length,reply:turn.final.text.length})
      }
    }
    if(!samples.size)return
    let changed=false
    for(const gap of article.querySelectorAll('.history-space')){
      if(gap.column===width)continue
      gap.column=width
      let height=0
      for(let i=gap.start;i<gap.start+size;i++){
        const turn=records[i].turn
        height+=heightFor(turn,samples)
      }
      if(Math.abs(parseFloat(gap.style.height)-height)>0.5){
        gap.style.height=height+'px'
        changed=true
      }
    }
    if(changed)bottom()
  }
  function estimate(turn){
    return 156+23*Math.min(50,Math.floor(turn.final.text.length/48))
  }
  function resize(reset=false){
    if(!observer)return
    if(reset)for(const gap of article.querySelectorAll('.history-space'))gap.column=null
    if(!measure)measure=requestAnimationFrame(calibrate)
  }
  function canPage(start,total){
    return total>tail+size&&start%size===0&&start+size<=total-tail
  }
  function append(turns,records,out,state,windowed){
    for(let i=records.length;i<turns.length;){
      if(windowed&&canPage(i,turns.length)){
        const page=turns.slice(i,i+size)
        if(page.every(eligible)){
          const height=page.reduce((h,t)=>h+estimate(t),0)
          const gap=gapFor(i,height)
          out.append(gap)
          for(const turn of page)records.push({turn,gap,first:gap,last:gap})
          i+=size
          continue
        }
      }
      draw(turns[i++],state,out,records)
    }
  }
  function draw(turn,state,out,records,activity){
    const before=out.lastChild
    renderTurn(turn,state,out,activity)
    records.push({turn,first:before?before.nextSibling:out.firstChild,last:out.lastChild})
  }
  // Anchor to a real neighboring message. Let Chromium apply its own scroll
  // anchoring first, then correct only the remaining delta, including at zoom.
  function replace(first,last,fill){
    const rect=first.getBoundingClientRect(),next=last.nextElementSibling
    const top=feed.getBoundingClientRect().top
    const anchor=next&&next.getBoundingClientRect().top
    const above=next&&anchor<=top+1
    const inside=next&&rect.top<top&&anchor>top
    const atEnd=distanceToEnd()<=1
    const scroll=feed.scrollTop
    fill()
    if(atEnd)return bottom()
    if(above)feed.scrollTop+=next.getBoundingClientRect().top-anchor
    else if(inside){
      const change=next.getBoundingClientRect().top-anchor+feed.scrollTop-scroll
      feed.scrollTop=scroll+change*(top-rect.top)/(anchor-rect.top)
    }
  }
  function mount(gap){
    pending.delete(gap)
    if(gap.parentNode!==article||transcript?.records[gap.start]?.gap!==gap)return
    observer?.unobserve(gap)
    const {records,state}=transcript,rows=[],out=document.createDocumentFragment()
    const activity=insights.historyActivity()
    for(const {turn} of records.slice(gap.start,gap.start+size))draw(turn,state,out,rows,activity)
    insights.metrics(out)
    memorySuggestions.receipts(out)
    records.splice(gap.start,size,...rows)
    replace(gap,gap,()=>gap.replaceWith(out))
  }
  // Discard only untouched, off-screen pages. A selection, an open editor,
  // a manual fold, a focused control or a search result must stay alive.
  function trim(){
    const records=transcript?.records
    if(!observer||!records||records.length<=tail+size*2)return
    const selection=getSelection()
    if(!selection?.isCollapsed&&selection?.containsNode(article,true))return
    const viewport=feed.getBoundingClientRect(),column=article.clientWidth
    if(!viewport.height)return
    const retire=[]
    for(let i=0;i+size<=records.length-tail;i+=size){
      if(records[i].gap)continue
      const rows=records.slice(i,i+size)
      if(!rows.every(r=>eligible(r.turn)&&r.first?.parentNode===article&&r.last?.parentNode===article))continue
      const first=rows[0].first,last=rows.at(-1).last,next=last.nextElementSibling
      if(!next)continue
      const top=first.getBoundingClientRect().top,bottom=next.getBoundingClientRect().top
      if(bottom>=viewport.top-ahead*2&&top<=viewport.bottom+ahead*2)continue
      const nodes=[]
      let node=first
      for(;node&&node!==next;node=node.nextSibling){
        if(touched.has(node)||node.contains(document.activeElement)||node.matches?.('.source-hit,.message-editor')||
          node.querySelector?.('[data-override],.section-hidden,.message-editor,.source-hit'))break
        nodes.push(node)
      }
      if(node!==next)continue
      const ranges=CSS.highlights.get('search-hit')
      if(ranges&&[...ranges].some(range=>nodes.some(n=>range.intersectsNode(n))))continue
      const gap=gapFor(i,bottom-top)
      gap.column=column
      retire.push({rows,nodes,first,gap})
    }
    // Every placeholder has its page's exact measured height. Complete reads
    // for all pages before changing the DOM, even after a scrollbar jump.
    for(const {rows,nodes,first,gap} of retire){
      first.before(gap)
      for(const n of nodes)n.remove()
      for(const r of rows)r.first=r.last=r.gap=gap
      observer.observe(gap)
    }
  }
  function scheduleTrim(){
    clearTimeout(retireTimer)
    if(observer)retireTimer=setTimeout(trim,160)
  }
  let previousTop
  function coverJump(){
    // A scrollbar drag or Page Up can skip the entire prefetch margin.
    // Cover the visible target before paint, then resume nearby prefetch.
    const top=feed.scrollTop,delta=top-previousTop
    previousTop=top
    if(Math.abs(delta)<350)return
    const rect=feed.getBoundingClientRect()
    const x=rect.left+rect.width/2
    let gap=document.elementFromPoint(x,rect.top+rect.height/2)
    if(!gap?.matches('.history-space'))gap=document.elementFromPoint(x,delta<0?rect.top+1:rect.bottom-1)
    if(!gap?.matches('.history-space')||gap.parentNode!==article)return
    cancelAnimationFrame(frame);frame=0
    mount(gap)
    if(pending.size)frame=requestAnimationFrame(()=>{frame=requestAnimationFrame(drain)})
    scheduleTrim()
  }
  function drain(){
    frame=0
    if(!pending.size)return
    const view=feed.getBoundingClientRect(),center=(view.top+view.bottom)/2
    let candidate,nearest=Infinity
    for(const gap of pending){
      const rect=gap.getBoundingClientRect()
      if(!gap.isConnected||rect.top>view.bottom+ahead||rect.bottom<view.top-ahead){
        pending.delete(gap)
        continue
      }
      const distance=Math.max(rect.top-center,center-rect.bottom,0)
      if(distance<nearest){nearest=distance;candidate=gap}
    }
    if(candidate)mount(candidate)
    if(pending.size)frame=requestAnimationFrame(drain)
    scheduleTrim()
  }
  function watch(){
    if(transcript.records.length<=tail+size)return
    previousTop=feed.scrollTop
    feed.addEventListener('scroll',coverJump,{passive:true})
    observer=new IntersectionObserver((entries,source)=>{
      if(observer!==source)return
      for(const entry of entries){
        if(entry.isIntersecting&&entry.target.isConnected)pending.add(entry.target)
        else pending.delete(entry.target)
      }
      if(pending.size&&!frame)frame=requestAnimationFrame(drain)
    },{root:feed,rootMargin:ahead+'px 0px'})
    for(const gap of article.querySelectorAll('.history-space'))observer.observe(gap)
    resize()
    scheduleTrim()
  }
  function ensure(predicate){
    if(!transcript)return
    const gaps=new Set()
    for(const {gap,turn} of transcript.records){
      if(gap&&!gaps.has(gap)&&(!predicate||turn.steps.some(s=>predicate(s.m,s))))gaps.add(gap)
    }
    for(const gap of gaps)mount(gap)
  }
  function lookup(key){
    const selector='[data-message-key="'+CSS.escape(key)+'"]'
    const node=article.querySelector(selector)
    if(node)return node
    ensure(m=>messageIdentity.key(m)===key)
    return article.querySelector(selector)
  }
  // A version switch can replace the message ID. Keep its question ordinal
  // across the whole transcript, including the pages that have no DOM yet.
  function questionAnchor(node){
    if(!node||!transcript)return
    const questions=transcript.records.filter(r=>r.turn.user)
    const index=questions.findLastIndex(r=>!r.gap&&(r.first===node||
      r.first.compareDocumentPosition(node)&Node.DOCUMENT_POSITION_FOLLOWING))
    const first=questions[index]?.first
    if(!first)return
    const editor=first.previousElementSibling
    const target=first.hidden&&editor?.matches('.message-editor')?editor:first
    return {index,top:target.getBoundingClientRect().top}
  }
  function questionAt(index){
    const user=transcript?.records.filter(r=>r.turn.user)[index]?.turn.user
    return user&&lookup(messageIdentity.key(user))
  }
  // Directory, quote suggestions and source lists read the logical transcript.
  // Looking at a list should not instantiate every toolbar, image and code block.
  function* messages(){
    for(const node of article.querySelectorAll('[data-message-key],.history-space')){
      if(!node.classList.contains('history-space')){
        yield {node,key:node.dataset.messageKey,version:node.dataset.favoriteVersion,
          answer:node.classList.contains('answer'),authored:node.authored}
        continue
      }
      for(const {turn} of transcript.records.slice(node.start,node.start+size)){
        for(const step of turn.steps){
          const {m,text}=step,answer=m.role==='assistant'
          if(step.fallback||!(answer&&text||m.role==='user'))continue
          const key=messageIdentity.key(m)
          const authored=answer?step===turn.final?text:undefined:uxRules.split(text,m.attachmentLayout).question
          yield {key,answer,authored,step,version:authored!=null?favoritesUI.version(key,authored):null}
        }
      }
    }
  }
  function preview({node,answer,step}){
    if(!node){
      const {text,m}=step
      node=answer?answerContent(text):sentAttachments.render(m,text)
    }
    return [...node.childNodes].filter(c=>!c.classList?.contains('message-actions')).map(c=>c.textContent).join(' ').trim()
  }
  const links=n=>[...n.querySelectorAll('a[href]')].filter(a=>/^https?:/i.test(a.href))
  const references=new WeakMap()
  function sources(){
    const result=[]
    for(const {node,key,answer,step} of messages()){
      if(!answer)continue
      if(!node&&!/https?:|www\.|&#|&colon;|<a\b/i.test(step.text))continue
      const items=links(node||answerContent(step.text))
      for(const [index,a] of items.entries()){
        references.set(a,{key,index})
        result.push(a)
      }
    }
    // The in-progress reply has no stable entry ID until the turn settles.
    for(const node of article.querySelectorAll('.answer:not([data-message-key])'))result.push(...links(node))
    return result
  }
  function sourceNode(a){
    if(a.isConnected)return a
    const ref=references.get(a)
    const message=ref&&lookup(ref.key)
    const current=message&&links(message)[ref.index]
    if(current?.href===a.href)return current
  }
  function init(){
    feed.addEventListener('scrollend',()=>{
      scheduleTrim()
      if(observer&&distanceToEnd()<=1)resize()
    },{passive:true})
    const keep=e=>{
      let n=e.target
      while(n&&n.parentNode!==article)n=n.parentNode
      if(n)touched.add(n)
    }
    for(const name of ['pointerdown','keydown','click'])article.addEventListener(name,keep,{passive:true})
    article.addEventListener('scroll',keep,{capture:true,passive:true})
    document.addEventListener('keydown',e=>{
      if(e.key==='Tab'&&transcript&&e.target instanceof Element&&!e.target.closest('dialog,[popover]')){
        // Prepare only the adjacent page before native focus traversal.
        const item=e.target.closest('article > *')
        let neighbor
        if(item){
          neighbor=e.shiftKey?item.previousElementSibling:item.nextElementSibling
          if(e.shiftKey&&neighbor?.matches('.question'))neighbor=neighbor.previousElementSibling
        }else if(!e.shiftKey&&(e.target===feed||e.target.compareDocumentPosition(article)&Node.DOCUMENT_POSITION_FOLLOWING)){
          neighbor=article.firstElementChild
        }
        if(neighbor?.matches('.history-space'))mount(neighbor)
      }
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a'&&
          (article.contains(e.target)||article.contains(getSelection()?.anchorNode)||e.target===document.body))ensure()
    },true)
  }
  return {init,canPage,append,watch,resize,disconnect,ensure,lookup,questionAnchor,questionAt,messages,preview,sources,sourceNode}
})()
