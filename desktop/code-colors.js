// The synchronous path still handles short snippets. For long blocks keep
// text/copy/wrap usable immediately and color a settled prefix in idle slices.
const codeColors=(()=>{
  const queue=new Map(),requests=new WeakMap(),deferred=new Set()
  const searching=new WeakSet()
  let worker,active,idle,deadline,resuming
  function current(job){
    return requests.get(job.code)===job&&job.code.isConnected
  }
  // Replacing text nodes invalidates browser selections and find ranges.
  // Keep only weak references to blocked jobs so closing a tab can free it.
  function blocked(code){
    const selection=getSelection()
    if(!selection?.isCollapsed&&selection?.containsNode(code,true))return true
    if(searching.has(code.closest('.side-log')))return true
    for(const range of CSS.highlights.get('search-hit')||[])if(range.intersectsNode(code))return true
    return false
  }
  function apply(job,commit){
    if(!current(job))return
    if(blocked(job.code)){
      job.commit=commit
      deferred.add(new WeakRef(job))
      return
    }
    requests.delete(job.code)
    commit()
  }
  function resume(){
    if(!deferred.size||resuming)return
    resuming=requestAnimationFrame(()=>{
      resuming=0
      for(const ref of deferred){
        const job=ref.deref()
        if(job&&current(job)){
          if(blocked(job.code))continue
          deferred.delete(ref)
          requests.delete(job.code)
          job.commit()
          resume()
          return
        }
        deferred.delete(ref)
      }
    })
  }
  function sideSearch(log,on){
    if(on)searching.add(log)
    else{searching.delete(log);resume()}
  }
  function clearSearch(){
    CSS.highlights.delete('search-hit')
    resume()
  }
  document.addEventListener('selectionchange',resume)
  function stop(){
    clearTimeout(deadline)
    worker?.terminate()
    worker=null
  }
  function next(){
    if(active)return
    clearTimeout(idle)
    for(const [code,job] of queue){
      queue.delete(code)
      if(!current(job))continue
      active=job
      try{
        if(!worker){
          worker=new Worker('highlight-worker.js')
          worker.onmessage=({data})=>done(data)
          worker.onerror=e=>{e.preventDefault();stop();done(null)}
        }
        worker.postMessage({source:job.source,language:job.language})
        // Never retry a timed-out grammar synchronously on the UI thread.
        deadline=setTimeout(()=>{stop();active=null;next()},10000)
      }catch{stop();done(null)}
      return
    }
    idle=setTimeout(stop,5000)
  }
  function done(tokens){
    clearTimeout(deadline)
    const job=active
    active=null
    if(job&&current(job)){
      if(tokens)paint(job,tokens)
      else apply(job,job.fallback)
    }
    next()
  }
  function paint(job,tokens){
    const {code,source,text}=job,fragment=document.createDocumentFragment()
    let i=0,offset=0,parent=fragment
    function build(budget){
      if(!current(job))return
      for(;i<tokens.length;i++){
        if(i%128===0&&!budget.didTimeout&&budget.timeRemaining()<1)return schedule()
        const token=tokens[i]
        if(token===null)parent=parent.parentNode
        else if(typeof token==='number'){
          parent.append(document.createTextNode(source.slice(offset,token)))
          offset=token
        }else{
          const span=document.createElement('span')
          span.className=token
          parent.append(span);parent=span
        }
        if(budget.didTimeout&&i%256===255){i++;return schedule()}
      }
      if(source.length<text.length)fragment.append(document.createTextNode(text.slice(source.length)))
      apply(job,()=>{
        if(code.textContent!==text)return
        const follow=article.contains(code)&&following()
        code.replaceChildren(fragment)
        if(code.closest('.wrapped'))markLineStarts(code.parentElement)
        if(follow)bottom()
      })
    }
    const schedule=()=>requestIdleCallback(build,{timeout:100})
    schedule()
  }
  function request(code,language,text,end,fallback){
    const previous=requests.get(code)
    if(previous?.text===text&&previous.language===language&&previous.source.length===end)return
    const job={code,language,text,source:text.slice(0,end),fallback}
    requests.set(code,job)
    const submit=()=>{
      if(!current(job))return
      queue.set(code,job);next()
    }
    if(end<text.length)setTimeout(submit,160)
    else queueMicrotask(submit)
  }
  return {request,clearSearch,sideSearch}
})()
