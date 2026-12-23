// Drafts stay in this window unless the user enables local text recovery.
const personal=(()=>{
  const drafts=new Map()
  const store=()=>localStorage.getItem('saveDrafts')==='1'
  const key=c=>c.title?c.id:'new.'+JSON.stringify([c.mode,c.assistantId||'',(chat?.folder===c.folder&&info.projectIdentity)||c.folder])
  function keep(){
    if(!chat||opening||submitting)return
    const id=key(chat)
    const tags=slashMenu.tags
    if(input.value||files.length||tags.length)drafts.set(id,{text:input.value,files:[...files],tags})
    else drafts.delete(id)
    try{
      if(store()&&input.value)localStorage.setItem('draft.'+id,input.value)
      else localStorage.removeItem('draft.'+id)
    }catch{note('草稿仅保留在当前窗口，存储空间不足')}
  }
  function clear(id){
    drafts.delete(id);localStorage.removeItem('draft.'+id)
  }
  function load(c){
    const id=key(c)
    return drafts.get(id)||(store()&&localStorage.getItem('draft.'+id)?{text:localStorage.getItem('draft.'+id)}:null)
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
      localStorage.setItem('saveDrafts',v?'1':'0')
      toggle.ariaChecked=String(v)
      if(!v)for(const k of Object.keys(localStorage))if(k.startsWith('draft.'))localStorage.removeItem(k)
      keep()
    })
    list.prepend(toggle,el('small','','按会话保留草稿。开启后文字以明文保存在本地，关闭时清除磁盘草稿。附件仅在当前窗口内保留。'))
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
    const risk=uxRules.loss(drafts,id=>{
      try{return store()?localStorage.getItem('draft.'+id):null}catch{return null}
    })
    const detail=[risk,attachmentUI.hasFailed()?'后台发送失败的附件':'',article.querySelector('.message-editor')?'正在编辑的消息':''].filter(Boolean).join('、')
    if(!detail)return true
    if(confirmation.open)return false
    const exit=await ask('closeDrafts',detail)
    if(!exit&&!$('dialog[open]'))input.focus()
    return exit
  }
  window.addEventListener('beforeunload',keep)
  return {confirmClose,keep,load,key,clear,purge,init,preferences,favorites,hasFiles:()=>[...drafts].some(([id,d])=>id!==key(chat)&&d.files.length)}
})()
