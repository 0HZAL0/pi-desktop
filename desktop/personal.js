// Keep file bytes, paths and slash tags in memory. Only reattach a file the user selects again.
const personal=(()=>{
  const drafts=new Map()
  const store=(mode=chat?.mode??0)=>window.preferencesUI?.restoreFor(mode)??true
  const owners=new Map(),fileVersions=new Map()
  function modeOf(id){
    if(!id.startsWith('new.'))return owners.get(id)
    try{return JSON.parse(id.slice(4))[0]}catch{return undefined}
  }
  function cleanDisabled(){
    for(const k of Object.keys(localStorage)){
      const id=/^draft(?:-files)?\.(.+)$/s.exec(k)?.[1]
      if(id&&[0,1,2].includes(modeOf(id))&&!store(modeOf(id)))localStorage.removeItem(k)
    }
    for(const id of fileVersions.keys())if(!store(modeOf(id)))fileVersions.delete(id)
    for(const [id,draft] of drafts)if(!store(modeOf(id)))draft.saved=''
  }
  function resumeMode(mode){
    // Re-enable only the chosen mode. retry preserves newer text from other windows.
    for(const [id,draft] of drafts)if(modeOf(id)===mode){
      retry(id,draft)
      if(draft.files.length||missing.has(id))rememberFiles(id,draft.files)
    }
  }
  async function syncModes(){
    cleanDisabled()
    for(const c of await call('chatInventory'))owners.set(c.id,c.mode)
    cleanDisabled()
  }
  const key=c=>c.title?c.id:'new.'+JSON.stringify([c.mode,c.assistantId||'',(chat?.folder===c.folder&&info.projectIdentity)||c.folder])
  // saved is the last text this window actually read or wrote, not a live
  // view of another window's edits. An empty value means no stored copy.
  function pending(draft){return draft&&draft.text!==draft.saved}
  function saveText(id,draft){
    try{
      localStorage.setItem('draft.'+id,draft.text)
      draft.saved=draft.text
    }catch{
      note('本地存储空间不足，文字草稿仅保留在当前窗口')
    }
  }
  function retry(id,draft){
    if(!pending(draft))return
    const current=localStorage.getItem('draft.'+id)
    if(current===draft.text)draft.saved=current
    else if(current===null||current===draft.saved)saveText(id,draft)
  }
  window.addEventListener('storage',event=>{
    if(event.newValue!==null&&/^draft(?:-files)?\./.test(event.key)){
      const id=event.key.replace(/^draft(?:-files)?\./,'')
      if(![0,1,2].includes(modeOf(id)))void syncModes().catch(fail)
      else if(!store(modeOf(id)))localStorage.removeItem(event.key)
    }
  })
  const missing=new Map(),metaKey=id=>'draft-files.'+id
  const pendingFiles=()=>chat&&missing.get(key(chat))
  let strip
  function showMissing(){
    if(!strip){strip=el('div','draft-checks');by('attachments').before(strip)}
    const list=pendingFiles()||[]
    strip.replaceChildren();strip.hidden=!list.length
    if(!list.length)return
    const inspect=button('paperclip','核对附件 · '+list.length,()=>{
      const owner=chat,id=key(chat),d=insights.dialog('核对草稿附件','pref-transfer')
      d.append(el('p','','请重新选择本地文件，内容一致后才会添加。也可移除不再需要的引用。'))
      for(const ref of list){
        const row=el('div','draft-file-check')
        const remove=()=>{
          if(owner!==chat||missing.get(id)!==list)return
          const index=list.indexOf(ref)
          if(index<0)return
          list.splice(index,1);row.remove()
          if(!list.length){missing.delete(id);writeRefs(id,null);d.close()}
          keep();showMissing()
        }
        const label=el('span','',ref.name)
        const pick=button('folder-open','重新选择',()=>{
          const field=el('input','');field.type='file'
          field.onchange=async()=>{
            const file=field.files[0]
            if(!file||!d.open||owner!==chat||!list.includes(ref))return
            pick.disabled=true
            try{
              if(file.name!==ref.name||file.size!==ref.size||file.size>info.attachmentLimit.bytes)
                throw Error('名称、大小不符或超过附件上限')
              const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))).join('.')
              if(hash!==ref.hash)throw Error('内容已变化，请移除旧引用并重新添加')
              if(!d.open||owner!==chat||!list.includes(ref))return
              const offset=Math.min(input.value.length,ref.offset)
              const added=await attachmentUI.add([file],{position:{offset,next:files.find(f=>f.offset>offset)},restoreSelection:ref.chosen,sessionOnly:ref.sessionOnly===true})
              if(added?.length&&!added[0].error)remove()
              else label.textContent=ref.name+' · 请检查文件和附件上限'
            }catch(e){label.textContent=ref.name+' · '+e.message}
            finally{pick.disabled=false}
          }
          field.click()
        })
        row.append(label,pick,button('x','移除',remove));d.append(row)
      }
      d.showModal()
    })
    strip.append(inspect,el('small','','发送前请重新选择或移除'))
  }
  function writeRefs(id,next){
    // Only replace the version this window restored or successfully wrote.
    const current=localStorage.getItem(metaKey(id))
    if(current!==(fileVersions.get(id)??null)&&current!==next)return
    if(next===null){
      localStorage.removeItem(metaKey(id))
      fileVersions.delete(id)
    }else{
      localStorage.setItem(metaKey(id),next)
      fileVersions.set(id,next)
    }
  }
  function rememberFiles(id,items=files){
    const refs=[...(missing.get(id)||[])]
    for(const f of items){
      if(f.private||f.pending||f.error||!f.hash||f.pathOnly||!f.file||!window.pi.filePath(f.file))continue
      refs.push({name:f.file.name,size:f.file.size,offset:f.offset||0,hash:f.hash,sessionOnly:f.sessionOnly===true,chosen:f.chosen?[...f.chosen]:undefined})
    }
    try{
      writeRefs(id,refs.length?JSON.stringify(refs):null)
    }catch{note('无法保存本地附件核对信息')}
  }
  function keep(){
    if(!chat||opening||submitting)return
    const id=key(chat),previous=drafts.get(id)
    owners.set(chat.id,chat.mode)
    const enabled=store()
    const draft={text:input.value,cursor:input.selectionStart,end:input.selectionEnd,files:[...files],tags:slashMenu.tags,saved:enabled?(previous?.saved??''):''}
    // Closing an idle window must not overwrite a newer draft in another window.
    if(enabled){
      if(draft.text===(previous?.text??''))retry(id,draft)
      else if(draft.text)saveText(id,draft)
      else {clear(id,previous.text,true);draft.saved=''}
    }
    if(enabled&&(files.length||previous?.files.length||missing.has(id)))rememberFiles(id)
    if(draft.text||files.length||draft.tags.length||missing.has(id))drafts.set(id,draft)
    else drafts.delete(id)
  }
  function clear(id,expected,textOnly=false){
    const draft=drafts.get(id)
    drafts.delete(id)
    // A quota failure or a programmatic edit can leave our previous revision
    // on disk. Never remove an unrelated revision written by another window.
    const current=localStorage.getItem('draft.'+id)??''
    const sameFiles=localStorage.getItem(metaKey(id))===(fileVersions.get(id)??null)
    if(expected===undefined||sameFiles&&(current===expected||current===draft?.saved)){
      localStorage.removeItem('draft.'+id)
      if(!textOnly)localStorage.removeItem(metaKey(id))
    }
    if(!textOnly){
      fileVersions.delete(id)
      missing.delete(id)
    }
  }
  function load(c){
    const id=key(c),local=drafts.get(id)
    if(!store(c.mode)||pending(local)||local?.files.length||local?.tags.length)return local
    const text=localStorage.getItem('draft.'+id)
    return text===local?.text?local:text?{text,saved:text,files:[],tags:[]}:null
  }
  function restore(c){
    const draft=load(c),id=key(c)
    if(store(c.mode)&&features.enabled('attachments')&&!draft?.files.length&&!missing.has(id)){
      try{
        const raw=localStorage.getItem(metaKey(id))
        if(raw===null)fileVersions.delete(id)
        else fileVersions.set(id,raw)
        const refs=JSON.parse(raw)
        if(Array.isArray(refs)&&refs.length&&refs.length<=32&&refs.every(r=>typeof r?.name==='string'&&typeof r.hash==='string'&&Number.isSafeInteger(r.offset)))missing.set(id,refs)
      }catch{}
    }
    showMissing()
    if(draft)drafts.set(id,draft)
    else drafts.delete(id)
    return draft
  }
  const hiddenOwner=key=>/^pi\.recent\.hidden\.([a-f0-9-]{36})\./.exec(key)?.[1]
  function purge(ids){
    for(const id of ids){
      clear(id)
      for(const prefix of ['marks.','position.','pi.paused.queue.'])localStorage.removeItem(prefix+id)
    }
    if(ids.length){
      const removed=new Set(ids)
      for(const k of Object.keys(localStorage))if(removed.has(hiddenOwner(k)))localStorage.removeItem(k)
      window.dispatchEvent(new Event('pi-marks'))
    }
  }
  async function init(){
    const chats=await call('chatInventory')
    for(const c of chats)owners.set(c.id,c.mode)
    const ids=new Set(chats.map(c=>c.id)),missingIds=new Set()
    for(const k of Object.keys(localStorage)){
      const id=hiddenOwner(k)||/^(?:marks|position|draft|draft-files|pi\.paused\.queue)\.([a-f0-9-]{36})$/.exec(k)?.[1]
      if(id&&!ids.has(id))missingIds.add(id)
    }
    purge([...missingIds])
  }
  function preferences(){
    const d=insights.dialog('快捷键与草稿','directory-dialog')
    const list=el('section','panel-stack')
    for(const [key,name] of [['Ctrl + N','新对话'],['Ctrl + K','搜索会话'],['Ctrl + F','对话目录与消息搜索'],['Ctrl + B','切换侧栏'],['Ctrl + ,','设置'],['Ctrl + S','保存工作台文件'],['Esc','关闭当前弹窗或停止生成']]){
      const line=el('div','storage-line')
      line.append(el('span','',name),el('kbd','',key))
      list.append(line)
    }
    const toggle=providerSwitch('本模式重启后恢复草稿',store(),v=>{
      keep()
      preferencesUI.save(chat.mode,{restore:v}).then(()=>toggle.ariaChecked=String(store()))
    })
    list.prepend(toggle,el('small','','按会话自动保存输入框文字，关闭窗口时仅提醒无法恢复的内容。开启后文字以明文保存在本机，关闭后清除本模式已保存的文字及附件核对信息。附件原件仅在当前窗口保留。'))
    list.classList.add('shortcut-list')
    d.append(list);d.showModal()
  }
  async function favorites(back){
    const d=insights.dialog('我的收藏','directory-dialog',back)
    d.showModal()
    await favoritesUI.panel(d,()=>d.close())
    d.querySelector('input')?.focus()
  }
  async function confirmClose(){
    if(!chat)return true
    if(submitting||opening){note('请等待当前操作完成再关闭窗口');return false}
    keep()
    const risk=uxRules.loss(drafts,(id,text)=>{
      try{return store(modeOf(id))&&localStorage.getItem('draft.'+id)===text}
      catch{return false}
    })
    const detail=[risk,window.piWorkspace?.dirtySide?.()?'未发送或正在处理的侧边聊天':'',window.piWorkspace?.dirtyMedia?.()?'未保存的文件、表格或作品修改':'',attachmentUI.hasFailed()?'后台发送失败的附件':'',article.querySelector('.message-editor')?'正在编辑的消息':''].filter(Boolean).join('、')
    if(!detail)return true
    if(confirmation.open)return false
    const exit=await ask('closeDrafts',detail)
    if(!exit&&!$('dialog[open]'))input.focus()
    return exit
  }
  window.addEventListener('beforeunload',keep)
  return {resumeMode,syncModes,confirmClose,pendingFiles,keep,load,restore,key,clear,purge,init,preferences,favorites,hasFiles:()=>[...drafts].some(([id,d])=>id!==key(chat)&&d.files.length)}
})()
