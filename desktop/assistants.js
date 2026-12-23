function assistantTitle(id){
  return id?info.assistants.find(a=>a.id===id)?.name||'未关联助手':'默认助手'
}
function assistantAvatar(a,node=el('span','avatar')){
  if(a.avatar&&!a.avatar.startsWith('data:'))node.textContent=a.avatar
  else if(!a.id&&!a.avatar&&!a.name)node.replaceChildren(icon('user-round'))
  else paintAvatar(node,a.name||'助手',a.avatar)
  return node
}

function createAssistantPicker(){
  const trigger=by('assistant'),menu=by('assistant-menu'),list=by('assistant-list'),filter=by('assistant-filter')
  const slots=new Map()
  let switching=false,requested,loading,back
  const key=()=>chat?.mode===0?chat.assistantId||'':''
  const current=()=>key()?info.assistants.find(a=>a.id===key()):null
  const missing=()=>!!chat?.title&&!!key()&&!current()
  const options=()=>[{id:'',name:'默认助手'},...info.assistants.filter(a=>!a.deleted)]
  function remember(){
    if(chat?.mode!==0)return
    slots.set(key(),{id:chat.title?chat.id:null,folder:info.root,text:input.value,files,tags:slashMenu.tags})
  }
  function restore(c){
    const slot=slots.get(c.assistantId||'')
    return slot?.id===c.id?slot:null
  }
  function label(a,direction=0){
    const title=a?.name||'默认助手'
    trigger.dataset.tip='切换助手 · '+title
    const travel=trigger.clientHeight
    motion.rollContent(by('assistant-picture'),assistantAvatar(a?.id?a:{}),-direction,travel)
    motion.rollContent(by('assistant-label'),el('span','',title),-direction,travel)
  }
  function sync(){
    if(!chat)return
    by('assistant-divider').hidden=chat.mode!==0
    const a=current()
    if(!switching)label(missing()?{name:'选择助手'}:a)
    if(key()&&(!a||a.deleted)&&!chat.title&&!switching&&!busy&&!opening){
      openChat(null,0,info.root,true,true,{assistantId:''})
      return
    }
    by('assistant-hero').hidden=!a
    by('greeting-mark').toggleAttribute('hidden',!!a)
    if(a)assistantAvatar(a,by('assistant-hero'))
    showAccount({name:info.user,avatar:info.avatar})
    updatePlaceholder()
    if(menu.matches(':popover-open'))render()
  }
  function close(){
    if(menu.matches(':popover-open'))menu.hidePopover()
  }
  function show(){
    if(document.body.classList.contains('collapsed'))by('show').click()
    if(!trigger.disabled&&!menu.matches(':popover-open'))menu.showPopover({source:trigger})
  }
  async function choose(a,direction=0){
    close()
    if(!switching&&opening)return
    if(missing()){
      await call('bindAssistant',{id:chat.id,assistantId:a.id})
      return openChat(chat.id,0,info.root,true)
    }
    if(!switching&&a.id===key())return
    if(!direction){
      const ids=options().map(o=>o.id)
      direction=Math.sign(ids.indexOf(a.id)-ids.indexOf(key()))
    }
    requested=a
    label(a,direction)
    if(switching)return
    remember()
    switching=true
    try{
      do{
        const target=loading=requested
        const prior=slots.get(target.id)
        const chats=info.library.chats.filter(c=>!c.archivedAt&&(c.assistantId||'')===target.id)
        const saved=prior&&(!prior.id||chats.some(c=>c.id===prior.id))?prior:null
        const slot={folder:info.root,assistantId:target.id,id:chats[0]?.id,...saved}
        await openChat(null,0,info.root,false,true,slot)
        if(requested===target)break
      }while(true)
    }finally{
      switching=false
      requested=loading=null
      slots.delete(key())
      if(by('assistant-label').firstElementChild?.textContent!==assistantTitle(key()))label(current())
      update()
    }
  }
  function render(){
    const query=filter.value.trim().toLowerCase()
    list.replaceChildren()
    for(const a of options()){
      if(!a.name.toLowerCase().includes(query))continue
      const row=el('div','assistant-choice')
      const pick=button(null,'',()=>choose(a))
      pick.dataset.id=a.id
      pick.append(assistantAvatar(a.id?a:{}),el('span','assistant-name',a.name))
      if(a.id===key())pick.setAttribute('aria-current','true')
      const edit=button('pencil','',()=>editProfile(a.id))
      edit.ariaLabel='编辑'+a.name
      edit.dataset.tip='编辑助手'
      row.append(pick,edit)
      list.append(row)
    }
    if(!list.childElementCount)list.append(el('p','model-empty','没有匹配的助手'))
  }
  async function editProfile(id,imported){
    if(switching)return
    const position=list.scrollTop,query=filter.value
    close()
    try{
      const normal=id===''
      const state=normal?await call('systemPrompts'):null
      const entry=normal?{name:'默认助手',...state.entries[0]}:id?await call('assistant',id):imported
      const result=await assistantEditor(entry,state)
      await refreshLibrary()
      sync()
      if(result?.use)return choose(result.use)
      if(result?.removed===key()&&chat?.mode===0){
        if(!chat.title)return
        return choose(options()[0])
      }
    }catch(e){fail(e)}
    back={id,query,position}
    show()
  }
  menu.onbeforetoggle=e=>{
    if(e.newState!=='open')return
    if(switching){e.preventDefault();return}
    filter.value=back?.query||''
    filter.placeholder=missing()?'选择要关联的助手':'搜索助手'
    render()
    const r=trigger.getBoundingClientRect()
    menu.style.bottom=innerHeight-r.top+8+'px'
    menu.style.maxHeight=Math.min(420,r.top-52)+'px'
  }
  menu.ontoggle=()=>{
    if(!menu.matches(':popover-open'))return
    if(back){
      list.scrollTop=back.position
      const row=Array.from(list.querySelectorAll('[data-id]')).find(b=>b.dataset.id===back.id)
      ;(row?.nextElementSibling||filter).focus({preventScroll:true})
      back=null
    }else list.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'})
  }
  filter.oninput=()=>{const resize=motion.measure(menu);render();resize()}
  menu.onkeydown=e=>{
    if(e.isComposing)return
    const buttons=Array.from(list.querySelectorAll('[data-id]'))
    if(e.key==='Enter'&&e.target===filter)(list.querySelector('[aria-current]')||buttons[0])?.click()
    if(!['ArrowDown','ArrowUp'].includes(e.key))return
    e.preventDefault()
    const i=buttons.indexOf(e.target)
    ;(buttons[e.key==='ArrowDown'?i+1:i===-1?buttons.length-1:i-1]||filter).focus()
  }
  by('assistant-create').onclick=()=>editProfile()
  by('assistant-import').onclick=async()=>{
    try{
      const data=await call('importAssistant')
      if(data)await editProfile(undefined,data)
    }catch(e){fail(e)}
  }
  window.addEventListener('resize',close)
  return {current,missing,show,close,sync,remember,restore,
    matches:c=>!!c.mode||(c.assistantId||'')===key(),
    hasFiles:()=>[...slots.values()].some(s=>s.files.length),
    get switching(){return switching},
    superseded:()=>switching&&requested!==loading,
    quick:()=>{
      const rows=options()
      return {options:rows,maxRows:features.pickerRows('assistantRows'),rail:true,blocked:()=>rows.length<2||missing()||current()?.deleted,
        selected:a=>a.id===(requested?.id??key()),label:a=>a.name,
        avatar:a=>assistantAvatar(a.id?a:{}),commit:choose}
    }
  }
}

async function assistantEditor(entry,defaults){
  const d=providerDialog(entry?.id||defaults?'编辑助手':'创建助手')
  d.classList.add('assistant-editor')
  const panel=el('div','provider-fields provider-panel')
  const status=el('small','provider-status')
  status.setAttribute('role','status')
  const a={name:'',avatar:'',text:'',enabled:true,allowOverride:false,level:'',model:null,...entry}
  const original=JSON.stringify(a)
  const head=el('div','assistant-identity')
  const picture=button(null,'',upload),face=el('span','avatar')
  picture.append(face)
  picture.ariaLabel='上传助手头像'
  const name=el('input','')
  Object.assign(name,{id:'assistant-name',placeholder:'助手名称',value:a.name,ariaLabel:'助手名称',autocomplete:'off'})
  name.oninput=()=>{a.name=name.value;paint()}
  const identity=el('div','provider-fields')
  const tools=el('div','assistant-photo-tools')
  const emoji=button('smile','选择 Emoji',()=>{choices.hidden=!choices.hidden})
  const reset=button(null,'移除',()=>{a.avatar='';paint()})
  const choices=el('div','assistant-emojis')
  choices.hidden=true
  const symbols=['🦊','🐼','🐱','🐳','🐶','🐧','🦉','🐝','🍀','🌸','🌙','🪐','📚','🎓','💡','✍️','🎨','🧠','🎧','💬','📖','🌐','🚀','🤖']
  for(const value of symbols)choices.append(button(null,value,()=>{a.avatar=value;choices.hidden=true;paint()}))
  tools.append(button('image-plus','上传图片',upload),emoji,reset)
  identity.append(name,tools)
  head.append(picture,identity)
  function paint(){
    assistantAvatar(a,face)
    reset.hidden=!a.avatar
  }
  async function upload(){
    panel.inert=true
    try{
      const file=await call('chooseAvatar')
      if(!file)return
      const cropped=await cropAvatar(file)
      if(cropped&&d.open){a.avatar=cropped;choices.hidden=true;paint()}
    }catch(e){status.textContent=providerError(e)}
    finally{panel.inert=false}
  }
  const enabled=providerSwitch('系统提示词',a.enabled,on=>{
    a.enabled=on;enabled.ariaChecked=String(on);hintText();refreshOverride()
  })
  const hint=el('small','')
  function hintText(){
    hint.textContent=!a.enabled?'已关闭，保存的文字不会发送给模型。':defaults?'与「系统提示词」中的聊天模式同步。':'仅发送此助手的提示词。留空时不注入系统提示词。'
  }
  const prompt=el('textarea','')
  Object.assign(prompt,{id:'assistant-prompt',value:a.text,placeholder:'描述助手的角色、任务和回复风格…',ariaLabel:'助手系统提示词',spellcheck:false,maxLength:100000})
  prompt.oninput=()=>{a.text=prompt.value}
  const block=el('div','assistant-instructions')
  block.append(enabled,prompt,hint)
  const advanced=el('details','assistant-options')
  const config=el('div','provider-fields')
  advanced.append(settingsDisclosure(el('summary','','模型与会话设置')),config)
  const modelTitle=el('span','','默认模型'),modelRows=el('div','assistant-models')
  let effort=el('div','')
  function modelsList(){
    modelRows.replaceChildren()
    for(const m of [null,...models]){
      const match=m?m.id===a.model?.id&&m.provider===a.model.provider:!a.model
      const b=button(match?'check':null,m?m.name||m.id:'跟随聊天模式',()=>{
        a.model=m?{provider:m.provider,id:m.id}:null
        modelsList()
      })
      if(m)b.lastChild.append(el('em','',m.group))
      b.ariaPressed=String(match)
      modelRows.append(b)
    }
    const target=a.model?models.find(m=>m.id===a.model.id&&m.provider===a.model.provider):model
    const labels={auto:'跟随',...effortLabels(target)}
    const next=segments(labels,Object.hasOwn(labels,a.level)?a.level:'auto',v=>{a.level=v==='auto'?'':v})
    effort.replaceWith(next)
    effort=next
  }
  const override=providerSwitch('允许单独设置会话提示词',a.allowOverride,on=>{
    a.allowOverride=on;override.ariaChecked=String(on);refreshOverride()
  })
  const local=el('div','provider-fields')
  const initialLocal=entry?.id&&chat.assistantId===entry.id&&chat.title?
    info.library.chats.find(c=>c.id===chat.id)?.assistantPrompt:undefined
  let localValue=initialLocal
  function refreshOverride(){
    local.hidden=!(a.enabled&&a.allowOverride&&a.id&&a.id===chat.assistantId&&chat.title)
  }
  const localText=el('textarea','')
  Object.assign(localText,{value:initialLocal||'',placeholder:'输入仅用于当前会话的提示词',ariaLabel:'当前会话提示词',maxLength:100000})
  localText.hidden=!initialLocal
  localText.oninput=()=>{localValue=localText.value}
  local.append(segments({follow:'跟随助手',custom:'自定义',off:'不使用'},initialLocal==null?'follow':initialLocal?'custom':'off',v=>{
    localText.hidden=v!=='custom'
    localValue=v==='follow'?undefined:v==='off'?'':localText.value
  }),localText)
  refreshOverride()
  config.append(modelTitle,modelRows,el('span','','默认思考强度'),effort,el('small','','模型不支持所选挡位时使用模型可用的设置。'),override,local)
  const footer=el('footer','')
  const save=button(null,a.id||defaults?'保存':'创建并使用',()=>persist(()=>d.close()))
  save.className='primary';save.id='assistant-save'
  let result
  async function persist(exit,remove=false){
    if(panel.inert)return
    if(!remove&&!local.hidden&&localValue!==undefined&&!localText.hidden&&!localValue.trim()){
      status.textContent='请输入当前会话的提示词，或选择不使用。'
      return localText.focus()
    }
    panel.inert=true;footer.inert=true
    try{
      if(defaults){
        const entries=structuredClone(defaults.entries)
        entries[0]={enabled:a.enabled,text:a.text}
        await call('saveSystemPrompts',{entries,original:defaults.entries})
      }else{
        const updateLocal=!remove&&!local.hidden&&initialLocal!==localValue
        if(a.level==='off'&&!effort.querySelector('[value=off]'))a.level=''
        const id=await call('saveAssistant',{entry:a,remove,override:updateLocal?{id:chat.id,text:localValue}:undefined})
        if(remove)result={removed:id}
        else if(!a.id)result={use:{...a,id}}
        else if(updateLocal)chat.assistantPrompt=localValue
      }
      exit()
    }catch(e){status.textContent=providerError(e)}
    finally{panel.inert=false;footer.inert=false}
  }
  const dirty=()=>JSON.stringify(a)!==original||initialLocal!==localValue
  const leave=guardChanges(d,panel,dirty,persist,'助手的更改尚未保存。')
  const extra=el('div','assistant-extra')
  if(a.id){
    const copy=button('copy','',async()=>{
      try{
        const id=await call('saveAssistant',{entry:{...a,id:null,name:Array.from(a.name).slice(0,27).join('')+' · 副本'}})
        if(id)status.textContent='已创建助手副本'
      }catch(e){status.textContent=providerError(e)}
    })
    copy.ariaLabel=copy.dataset.tip='复制助手'
    const download=button('download','',async()=>{
      try{
        const file=await call('exportAssistant',a)
        if(file)status.textContent='已导出 '+file
      }catch(e){status.textContent=providerError(e)}
    })
    download.ariaLabel=download.dataset.tip='导出助手 JSON（包含提示词）'
    const remove=button('trash-2','',()=>confirmAction(remove,'delete','删除',()=>persist(()=>d.close(),true)))
    remove.ariaLabel=remove.dataset.tip='删除助手，保留历史会话'
    extra.append(copy,download,remove)
    call('dependencies',{assistant:a.id}).then(({tasks,notes,tools})=>{
      if(tasks.length||notes||tools)status.textContent='删除会影响 '+tasks.length+' 个工作流、'+notes+' 条资料、'+tools+' 项工具配置。请先调整关联。'
    }).catch(()=>{})
  }
  footer.append(extra,button(null,'取消',()=>leave(()=>d.close())),save)
  if(defaults)panel.append(el('strong','','默认助手'))
  else {paint();modelsList();panel.append(head,choices)}
  hintText()
  panel.append(block)
  if(!defaults)panel.append(advanced)
  d.append(panel,status,footer)
  const closed=new Promise(resolve=>d.addEventListener('close',()=>resolve(result),{once:true}))
  d.showModal()
  if(defaults)prompt.focus()
  else if(!a.id)name.focus()
  else d.querySelector('header button').blur()
  return closed
}
