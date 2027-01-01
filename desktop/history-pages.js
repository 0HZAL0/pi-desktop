// Keep message elements direct children of the article. This preserves the
// question/action adjacency, sticky toolbars and the last-reply CSS rules.
const historyPages=(()=>{
  const size=6,tail=12
  const touched=new WeakSet()
  let observer,frame=0
  const pending=new Set()
  function disconnect(){
    observer?.disconnect()
    pending.clear()
    cancelAnimationFrame(frame);frame=0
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
  function append(turns,records,out,state,windowed){
    for(let i=records.length;i<turns.length;){
      if(windowed&&turns.length>tail+size&&i%size===0&&i+size<=turns.length-tail){
        const page=turns.slice(i,i+size)
        if(page.every(eligible)){
          const height=page.reduce((h,t)=>h+156+23*Math.min(50,Math.floor(t.final.text.length/48)),0)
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
    if(!gap.isConnected||transcript?.records[gap.start]?.gap!==gap)return
    pending.delete(gap)
    observer?.unobserve(gap)
    const {records,state}=transcript,rows=[],out=document.createDocumentFragment()
    const activity=insights.historyActivity()
    for(const {turn} of records.slice(gap.start,gap.start+size))draw(turn,state,out,rows,activity)
    records.splice(gap.start,size,...rows)
    replace(gap,gap,()=>{
      gap.replaceWith(out)
      insights.metrics()
      memorySuggestions.receipts()
    })
  }
  // Discard only untouched, off-screen pages. A selection, an open editor,
  // a manual fold, a focused control or a search result must stay alive.
  function trim(){
    const records=transcript?.records
    if(!records||records.length<=tail+size*2)return
    const selection=getSelection()
    if(!selection?.isCollapsed&&selection?.containsNode(article,true))return
    const viewport=feed.getBoundingClientRect()
    if(!viewport.height)return
    const retire=[]
    for(let i=0;i+size<=records.length-tail;i+=size){
      if(records[i].gap)continue
      const rows=records.slice(i,i+size)
      if(!rows.every(r=>eligible(r.turn)&&r.first?.parentNode===article&&r.last?.parentNode===article))continue
      const first=rows[0].first,last=rows.at(-1).last,next=last.nextElementSibling
      if(!next)continue
      const top=first.getBoundingClientRect().top,bottom=next.getBoundingClientRect().top
      if(bottom>=viewport.top-1800&&top<=viewport.bottom+1800)continue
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
      retire.push({rows,nodes,first,gap:gapFor(i,bottom-top)})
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
  function drain(){
    frame=0
    const gap=pending.values().next().value
    if(!gap)return
    pending.delete(gap)
    const rect=gap.getBoundingClientRect(),view=feed.getBoundingClientRect()
    if(gap.isConnected&&rect.top<=view.bottom+900&&rect.bottom>=view.top-900)mount(gap)
    if(pending.size)frame=requestAnimationFrame(drain)
    else trim()
  }
  function watch(){
    if(transcript.records.length<=tail+size)return
    observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        if(entry.isIntersecting&&entry.target.isConnected)pending.add(entry.target)
        else pending.delete(entry.target)
      }
      if(pending.size&&!frame)frame=requestAnimationFrame(drain)
    },{root:feed,rootMargin:'900px 0px'})
    for(const gap of article.querySelectorAll('.history-space'))observer.observe(gap)
    if(transcript.records.length>tail+size*2)frame=requestAnimationFrame(()=>{frame=0;trim();drain()})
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
    const keep=e=>{
      let n=e.target
      while(n&&n.parentNode!==article)n=n.parentNode
      if(n)touched.add(n)
    }
    for(const name of ['pointerdown','keydown','click'])article.addEventListener(name,keep,{passive:true})
    article.addEventListener('scroll',keep,{capture:true,passive:true})
    document.addEventListener('keydown',e=>{
      if(e.key==='Tab'&&article.contains(e.target)||
        (e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a'&&
          (article.contains(e.target)||article.contains(getSelection()?.anchorNode)||e.target===document.body))ensure()
    },true)
  }
  return {init,append,watch,disconnect,ensure,lookup,messages,preview,sources,sourceNode}
})()
