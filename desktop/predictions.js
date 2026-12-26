// Suggestions stay in this window. Only keep a completed one across navigation.
const composerPrediction=(()=>{
  const overlay=document.getElementById('prediction'),label=overlay.querySelector('span')
  const saved=new Map()
  let active
  function eligible(){
    return features.enabled('predictions')&&ready&&model&&!busy&&!submitting&&!continuing&&!opening&&
      !pausedPoint&&!chat?.unlinked&&!insights.working&&!navigation.hasSaved()&&
      input===plainInput&&!input.value&&!files.length&&!window.piAsk?.pending().length&&
      !slashMenu.composing&&!slashMenu.tags.length&&!$('.skill-menu:popover-open')
  }
  function clear(){
    const old=active
    if(!old)return
    active=null
    overlay.hidden=true
    label.textContent=''
    plainInput.removeAttribute('aria-description')
    if(old.pending)void call('cancelPrediction',old.token).catch(()=>{})
  }
  function sync(){
    if(saved.size&&!features.enabled('predictions'))saved.clear()
    if(active&&(active.owner!==chat||active.model!==model||!eligible()))clear()
  }
  function invalidate(id){
    if(id)saved.delete(id)
    else saved.clear()
    if(!id||id===active?.owner.id)clear()
  }
  function show(text){
    label.textContent=text
    overlay.hidden=false
    plainInput.setAttribute('aria-description','建议输入「'+text+'」，按 Tab 填入，Esc 忽略')
  }
  function leave(){
    if(active?.entryId&&!overlay.hidden&&eligible()){
      saved.set(chat.id,{entryId:active.entryId,provider:model.provider,modelId:model.id,text:label.textContent})
      if(saved.size>16)saved.delete(saved.keys().next().value)
    }
    clear()
  }
  function restore(last){
    const previous=saved.get(chat.id)
    saved.delete(chat.id)
    if(!previous||!eligible()||last?.role!=='assistant'||last.entryId!==previous.entryId||
      model.provider!==previous.provider||model.id!==previous.modelId)return
    active={owner:chat,model,entryId:last.entryId}
    show(previous.text)
  }
  async function start(token,entryId){
    if(!token||!eligible())return
    clear()
    const job=active={owner:chat,model,token,entryId,pending:true}
    const text=await call('predict',{id:chat.id,token}).catch(()=>null)
    if(job!==active)return
    job.pending=false
    if(chat===job.owner&&!busy&&!insights.working&&text)void insights.refresh()
    if(!text||!eligible()||job.owner!==chat||job.model!==model)return clear()
    show(text)
  }
  function key(e){
    if(e.shiftKey||e.metaKey||e.ctrlKey||e.altKey||!['Tab','Escape'].includes(e.key))return false
    sync()
    if(!active||e.key==='Tab'&&overlay.hidden)return false
    e.preventDefault()
    const text=label.textContent
    clear()
    if(e.key==='Tab'){
      plainInput.setRangeText(text,0,0,'end')
      plainInput.dispatchEvent(new Event('input',{bubbles:true}))
    }
    return true
  }
  document.getElementById('input').addEventListener('compositionstart',clear)
  return {start,leave,restore,invalidate,key,sync}
})()
