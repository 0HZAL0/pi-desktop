// Only the text is shared across restarts. Files and slash tags stay in this window.
const personal=(()=>{
  const drafts=new Map()
  const store=()=>localStorage.getItem('saveDrafts')!=='0'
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
  function syncPreference(enabled){
    for(const [id,draft] of drafts){
      if(enabled)retry(id,draft)
      else draft.saved=''
    }
  }
  window.addEventListener('storage',event=>{
    if(event.key==='saveDrafts')syncPreference(store())
  })
  function keep(){
    if(!chat||opening||submitting)return
    const id=key(chat),previous=drafts.get(id)
    const enabled=store()
    const draft={text:input.value,files:[...files],tags:slashMenu.tags,saved:enabled?(previous?.saved??''):''}
    // Closing an idle window must not overwrite a newer draft in another window.
    if(enabled){
      if(draft.text===(previous?.text??''))retry(id,draft)
      else if(draft.text)saveText(id,draft)
      else {clear(id,previous.text);draft.saved=''}
    }
    if(draft.text||files.length||draft.tags.length)drafts.set(id,draft)
    else drafts.delete(id)
  }
  function clear(id,expected){
    const draft=drafts.get(id)
    drafts.delete(id)
    // A quota failure or a programmatic edit can leave our previous revision
    // on disk. Never remove an unrelated revision written by another window.
    const current=localStorage.getItem('draft.'+id)
    if(expected===undefined||current===expected||current===draft?.saved)
      localStorage.removeItem('draft.'+id)
  }
  function load(c){
    const id=key(c),local=drafts.get(id)
    if(!store()||pending(local)||local?.files.length||local?.tags.length)return local
    const text=localStorage.getItem('draft.'+id)
    return text?{text,saved:text,files:[],tags:[]}:null
  }
  function restore(c){
    const draft=load(c),id=key(c)
    if(draft)drafts.set(id,draft)
    else drafts.delete(id)
    return draft
  }
  function purge(ids){
    for(const id of ids){
      clear(id)
      for(const prefix of ['marks.','position.'])localStorage.removeItem(prefix+id)
    }
  }
  async function init(){
    const chats=await call('chatInventory')
    const ids=new Set(chats.map(c=>c.id))
    for(const k of Object.keys(localStorage)){
      const id=/^(?:marks|position|draft)\.([a-f0-9-]{36})$/.exec(k)?.[1]
      if(id&&!ids.has(id))purge([id])
    }
  }
  function preferences(){
    const d=insights.dialog('快捷键与草稿','directory-dialog')
    const list=el('section','panel-stack')
    for(const [key,name] of [['Ctrl + N','新对话'],['Ctrl + K','搜索会话'],['Ctrl + F','对话目录与消息搜索'],['Ctrl + B','切换侧栏'],['Ctrl + ,','设置'],['Ctrl + S','保存工作台文件'],['Esc','关闭当前弹窗或停止生成']]){
      const line=el('div','storage-line')
      line.append(el('span','',name),el('kbd','',key))
      list.append(line)
    }
    const toggle=providerSwitch('重启后恢复文字草稿',store(),v=>{
      keep()
      localStorage.setItem('saveDrafts',v?'1':'0')
      toggle.ariaChecked=String(v)
      if(!v)for(const k of Object.keys(localStorage))if(k.startsWith('draft.'))localStorage.removeItem(k)
      syncPreference(v)
    })
    list.prepend(toggle,el('small','','按会话自动保存输入框文字，关闭窗口时不再询问。开启后文字以明文保存在本机，关闭此选项会清除本地副本，仅在当前窗口保留。附件仅在当前窗口内保留。'))
    list.classList.add('shortcut-list')
    d.append(list);d.showModal()
  }
  async function favorites(){
    const d=insights.dialog('我的收藏','directory-dialog'),q=el('input',''),list=el('section','panel-stack')
    q.placeholder='搜索会话、项目、助手或标签'
    d.append(q,list);d.showModal();q.focus()
    const chats=await call('chatInventory')
    function draw(){
      list.replaceChildren()
      for(const c of chats.filter(c=>!c.deleted)){
        const marks=JSON.parse(localStorage.getItem('marks.'+c.id)||'{}')
        for(const [id,label] of Object.entries(marks)){
          const text=[label,c.title,c.mode?c.folder:assistantTitle(c.assistantId)].join(' · ')
          if(!text.toLowerCase().includes(q.value.trim().toLowerCase()))continue
          const b=button('bookmark',text,async()=>{
            d.close()
            await openChat(c.id,0,info.root,false,true,{navigate:true})
            const target=chat?.id===c.id&&article.querySelector('[data-message-key="'+CSS.escape(id)+'"]')
            if(target)target.scrollIntoView({block:'center'})
            else note('未找到原始收藏消息')
          })
          b.dataset.tip=text;list.append(b)
        }
      }
      if(!list.childElementCount)list.append(el('p','','没有匹配的收藏'))
    }
    q.oninput=draw;draw()
  }
  async function confirmClose(){
    if(!chat)return true
    if(submitting||opening){note('请等待当前操作完成再关闭窗口');return false}
    keep()
    const risk=uxRules.loss(drafts)
    const detail=[risk,attachmentUI.hasFailed()?'后台发送失败的附件':'',article.querySelector('.message-editor')?'正在编辑的消息':''].filter(Boolean).join('、')
    if(!detail)return true
    if(confirmation.open)return false
    const exit=await ask('closeDrafts',detail)
    if(!exit&&!$('dialog[open]'))input.focus()
    return exit
  }
  window.addEventListener('beforeunload',keep)
  return {confirmClose,keep,load,restore,key,clear,purge,init,preferences,favorites,hasFiles:()=>[...drafts].some(([id,d])=>id!==key(chat)&&d.files.length)}
})()
