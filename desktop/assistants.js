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
  let switching=false,requested,loading,back
  const key=()=>chat?.mode===0?chat.assistantId||'':''
  const current=()=>key()?info.assistants.find(a=>a.id===key()):null
  const missing=()=>!!chat?.title&&!!key()&&!current()
  const options=()=>[{id:'',name:'默认助手'},...assistantSections().flatMap(s=>s.items)]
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
    switching=true
    try{
      do{
        const target=loading=requested
        await openChat(null,0,info.root,false,true,{assistantId:target.id})
        if(requested===target)break
      }while(true)
    }finally{
      switching=false
      requested=loading=null
      if(by('assistant-label').firstElementChild?.textContent!==assistantTitle(key()))label(current())
      update()
    }
  }
  function render(){
    const query=filter.value.trim().toLowerCase()
    list.replaceChildren()
    for(const section of [{title:'',items:[options()[0]]},...assistantSections()]){
      const matches=section.items.filter(a=>a.name.toLowerCase().includes(query))
      if(!matches.length)continue
      if(section.title)list.append(assistantGroupHeading(section.title,render))
      if(!query&&collapsedAssistants.has(section.title))continue
      for(const a of matches){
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
  return {current,missing,show,close,sync,
    matches:c=>!!c.mode||(c.assistantId||'')===key(),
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

async function assistantEditor(entry,defaults,managing=false){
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
    if(!defaults&&a.includeChat){
      hint.textContent=a.enabled?'先使用已启用的聊天系统提示词，再追加此角色说明。':'仅使用已启用的聊天系统提示词。'
      return
    }
    hint.textContent=!a.enabled?'已关闭，保存的文字不会发送给模型。':defaults?'与「系统提示词」中的聊天模式同步。':'仅发送此助手的提示词。留空时不注入系统提示词。'
  }
  const prompt=el('textarea','')
  Object.assign(prompt,{id:'assistant-prompt',value:a.text,placeholder:'描述助手的角色、任务和回复风格…',ariaLabel:'助手系统提示词',spellcheck:false,maxLength:100000})
  prompt.oninput=()=>{a.text=prompt.value}
  const block=el('div','assistant-instructions')
  block.append(enabled,prompt,hint)
  if(!defaults){
    const inherit=providerSwitch('同时使用聊天模式系统提示词',!!a.includeChat,on=>{
      a.includeChat=on;inherit.ariaChecked=String(on);hintText()
    })
    block.append(inherit)
  }
  const advanced=el('details','assistant-options')
  const config=el('div','provider-fields')
  advanced.append(settingsDisclosure(el('summary','','模型与会话设置')),config)
  const modelTitle=el('span','','默认模型'),modelRows=el('div','assistant-models')
  let effort=el('div','')
  function modelsList(){
    modelRows.replaceChildren()
    const last=button(a.rememberModel?'check':null,'记住此助手上次选择的模型',()=>{
      a.rememberModel=true;a.model=null;modelsList()
    })
    last.ariaPressed=String(!!a.rememberModel)
    modelRows.append(last)
    for(const m of [null,...preferencesUI.chatModels()]){
      const match=m?m.id===a.model?.id&&m.provider===a.model.provider:!a.model&&!a.rememberModel
      const b=button(match?'check':null,m?m.name||m.id:'跟随聊天模式',()=>{
        a.rememberModel=false
        a.model=m?{provider:m.provider,id:m.id}:null
        modelsList()
      })
      if(m)b.lastChild.append(el('em','',m.group))
      b.ariaPressed=String(match)
      modelRows.append(b)
    }
    const choices=preferencesUI.chatModels()
    const target=a.model?choices.find(m=>m.id===a.model.id&&m.provider===a.model.provider):choices.find(m=>m.id===model?.id&&m.provider===model?.provider)||choices[0]
    if(a.model&&!target)modelRows.append(el('small','','指定模型已隐藏或不可用，请重新选择。'))
    const labels={auto:'跟随',...effortLabels(target)}
    const next=segments(labels,Object.hasOwn(labels,a.level)?a.level:'auto',v=>{a.level=v==='auto'?'':v})
    next.inert=!!a.rememberEffort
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
  const rememberEffort=providerSwitch('记住此助手上次选择的思考强度',!!a.rememberEffort,on=>{
    a.rememberEffort=on;rememberEffort.ariaChecked=String(on);effort.inert=on
  })
  config.append(modelTitle,modelRows,el('span','','默认思考强度'),rememberEffort,effort,el('small','','模型不支持所选挡位时使用模型可用的设置。'),override,local)
  if(!defaults)config.append(samplingFields(a.sampling||{},values=>{a.sampling=values}))
  const footer=el('footer','')
  const save=button(null,a.id||defaults?'保存':managing?'创建':'创建并使用',()=>persist(()=>d.close()))
  save.className='primary';save.id='assistant-save'
  let result
  async function persist(exit,remove=false,operation=null){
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
        const id=operation?await call('removeAssistantSessions',operation):await call('saveAssistant',{entry:a,remove,override:updateLocal?{id:chat.id,text:localValue}:undefined})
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
        const field=el('select')
        field.ariaLabel='助手关联的资料库'
        for(const [value,label] of [['none','不关联资料库'],['share','关联原资料库'],['clone','创建独立资料库副本']])field.add(new Option(label,value))
        if(!await ask('copyAssistant',a.name,{field})||!d.open)return
        const id=await call('copyAssistant',{entry:a,bases:field.value})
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
    const remove=button('trash-2','',async()=>{
      try{
        const plan=await call('assistantRemovalPlan',a.id)
        if(!d.open)return
        if(plan.revision!==a.revision)throw Error('助手已变化，请重新打开')
        const count=plan.ids.length,detail=a.name+' · '+count+' 条'
        const field=el('select','')
        field.ariaLabel='关联会话处理方式'
        field.add(new Option('保留原归属，沿用原角色','keep'))
        const targets=[{id:'',name:'默认助手'},...info.assistants.filter(t=>!t.deleted&&t.id!==a.id)]
        if(count){
          for(const t of targets)field.add(new Option('转交给 '+t.name,'to:'+t.id))
          field.add(new Option('同时将 '+count+' 条会话和分支移入回收站','trash'))
        }
        if(!await ask('removeAssistant',detail,{field:count?field:null})||!d.open)return
        if(field.value==='keep')return persist(()=>d.close(),true)
        const trash=field.value==='trash'
        if(trash&&(!await ask('recycleAssistantChats',detail)||!d.open))return
        const target=targets.find(t=>'to:'+t.id===field.value)
        await persist(()=>d.close(),true,{...plan,id:a.id,action:trash?'trash':'transfer',target:target?.id,targetRevision:target?.revision})
      }catch(e){status.textContent=providerError(e)}
    })
    remove.ariaLabel=remove.dataset.tip='删除助手'
    extra.append(copy,download,remove)
    call('dependencies',{assistant:a.id}).then(({tasks,notes,tools})=>{
      if(tasks.length){
        remove.disabled=true
        status.textContent='请先到工作流与任务中处理引用助手的工作流（'+tasks.join('、')+'）'
      }else if(notes||tools)status.textContent='移入回收站后保留历史会话、'+notes+' 条资料和 '+tools+' 项工具配置。'
    }).catch(()=>{})
  }
  footer.append(extra,button(null,'取消',()=>leave(()=>d.close())),save)
  if(defaults)panel.append(el('strong','','默认助手'))
  else {
    paint();modelsList()
    const group=studio.field('分组名称 · 留空则不分组',a.group||'')
    group.maxLength=32;group.oninput=()=>{a.group=group.value.trim()}
    const description=studio.field('简介',a.description||'')
    description.maxLength=500;description.oninput=()=>{a.description=description.value}
    panel.append(head,choices,description,group)
  }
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

const collapsedAssistants=new Set()
function assistantSections(){
  const groups=new Map([['已置顶',[]]])
  for(const a of info.assistants){
    if(a.deleted)continue
    const k=a.pinned?'已置顶':a.group||'未分组'
    if(!groups.has(k))groups.set(k,[])
    groups.get(k).push(a)
  }
  const rows=[...groups].filter(([,items])=>items.length)
  return rows.map(([title,items])=>({title:title==='未分组'&&rows.length===1?'':title,items}))
}
function assistantGroupHeading(title,draw){
  const folded=collapsedAssistants.has(title)
  const b=button(folded?'chevron-right':'chevron-down',title,()=>{
    if(folded)collapsedAssistants.delete(title)
    else collapsedAssistants.add(title)
    draw()
  })
  b.ariaExpanded=String(!folded)
  b.classList.add('assistant-group-title')
  return b
}
function manageAssistants(back){
  const panel=providerPanel('助手管理',back)
  const status=el('small','provider-status')
  let dragging,busy=false
  async function change(fn){
    if(busy)return
    busy=true
    try{
      await fn()
      await refreshLibrary()
      if(panel.isConnected)draw()
    }catch(e){status.textContent=providerError(e)}
    finally{busy=false}
  }
  function draw(){
    const order=info.assistants.filter(a=>!a.deleted).map(a=>a.revision)
    const organize=arg=>change(()=>call('organizeAssistants',{order,...arg}))
    const add=button('plus','新建助手',()=>change(()=>assistantEditor(null,null,true)))
    const standard=button('scroll-text','默认助手 · 聊天系统提示词',()=>manageSystemPrompts(0))
    const receive=button('upload','导入',()=>change(()=>assistantTransfer(true)))
    const share=button('download','导出',()=>change(()=>assistantTransfer(false)))
    share.disabled=!order.length
    panel.replaceChildren(studio.row(add,standard),studio.row(receive,share),status)
    status.textContent=''
    for(const {title,items} of assistantSections()){
      if(title){
        const header=studio.row(assistantGroupHeading(title,draw))
        if(!['未分组','已置顶'].includes(title)){
          const rename=button('pencil','重命名',()=>{
            const input=studio.field('分组名称',title)
            input.maxLength=32
            header.replaceChildren(input,button('check','保存',()=>{
              if(input.value.trim())organize({op:'group',group:title,name:input.value})
            }),button('x','取消',draw))
            input.focus();input.select()
          })
          const remove=button('trash-2','移至未分组',()=>confirmAction(remove,'delete','解散分组',()=>organize({op:'group',group:title,name:''})))
          header.append(rename,remove)
        }
        panel.append(header)
        if(collapsedAssistants.has(title))continue
      }
      for(const a of items){
        const edit=button(null,'',()=>change(async()=>assistantEditor(await call('assistant',a.id),null,true)))
        edit.append(assistantAvatar(a),el('span','assistant-name',a.name))
        const pin=button('pin',a.pinned?'取消置顶':'置顶',()=>organize({op:'pin',id:a.id}))
        const row=studio.row(icon('grip-vertical'),edit,pin)
        row.classList.add('assistant-manage-row')
        row.draggable=true
        row.ondragstart=e=>{dragging=a.id;e.dataTransfer.setData('text/plain',a.id)}
        row.ondragend=()=>{dragging=null}
        row.ondragover=e=>{if(dragging&&dragging!==a.id)e.preventDefault()}
        row.ondrop=e=>{
          e.preventDefault()
          if(dragging&&dragging!==a.id)organize({op:'move',id:dragging,target:a.id})
          dragging=null
        }
        panel.append(row)
      }
    }
    const deleted=info.assistants.filter(a=>a.deleted)
    if(deleted.length){
      panel.append(el('strong','','已删除助手 · '+deleted.length),el('small','','恢复时可以修改名称，原会话和资料关联保持不变。'))
      for(const a of deleted){
        const name=studio.field('恢复后的名称',a.name)
        name.maxLength=32
        const restore=button('rotate-ccw','恢复',()=>change(()=>call('restoreAssistant',{id:a.id,revision:a.revision,name:name.value})))
        restore.ariaLabel='恢复助手 '+a.name
        panel.append(studio.row(assistantAvatar(a),name,restore))
        if(a.recoverable)panel.append(button('rotate-ccw','一并恢复助手和 '+a.recoverable+' 条会话',()=>change(()=>
          call('restoreAssistant',{id:a.id,revision:a.revision,name:name.value,withSessions:true,expected:a.recoverable}))))
      }
    }
  }
  draw()
}

const assistantHistory=(()=>{
  const views=[['current','当前助手'],['all','全部助手'],['grouped','按助手分组']]
  let view=localStorage.getItem('assistant-history-view')
  if(!views.some(([v])=>v===view))view='current'
  let select
  function tree(chats,rowFor){
    if(!chats.some(c=>c.parentChat))return chats.map(c=>rowFor(c))
    const children=Map.groupBy(chats,c=>c.parentChat),ids=new Set(chats.map(c=>c.id))
    const seen=new Set(),out=[]
    // Imported branches can lack their parent or contain a cycle.
    const stack=[]
    const roots=chats.filter(c=>!ids.has(c.parentChat))
    for(const c of [...chats].reverse())stack.push([c,0])
    for(const c of roots.reverse())stack.push([c,0])
    while(stack.length){
      const [c,depth,hidden]=stack.pop()
      if(seen.has(c.id))continue
      seen.add(c.id)
      const branch=children.get(c.id)||[]
      const key='chat-branch-fold.'+c.id
      const folded=branch.length&&localStorage.getItem(key)==='1'
      for(let i=branch.length-1;i>=0;i--)stack.push([branch[i],depth+1,hidden||folded])
      if(hidden)continue
      out.push(rowFor(c,depth))
      if(branch.length){
        const toggle=button(folded?'chevron-right':'chevron-down',branch.length+' 个分支',()=>{
          localStorage.setItem(key,folded?'0':'1');recent()
        })
        toggle.ariaExpanded=String(!folded)
        toggle.classList.add('assistant-group-title')
        toggle.style.paddingLeft=(Math.min(depth,5)*10+12)+'px'
        out.push(toggle)
      }
    }
    return out
  }
  function render(chats){
    const list=by('recent')
    if(!select){
      select=formSelect('会话显示范围',views,view)
      select.id='assistant-history-view'
      select.onchange=()=>{
        view=select.value
        localStorage.setItem('assistant-history-view',view)
        recent()
      }
      list.before(select)
    }
    if(select.hidden!==(info.mode!==0))select.hidden=info.mode!==0
    const rowFor=sessionRows(list,chats.length)
    if(info.mode!==0||view!=='grouped'){
      reconcileList(list,info.mode===0?tree(chats,rowFor):chats.map(c=>rowFor(c)))
      return
    }
    const rows=[]
    for(const [id,items] of Map.groupBy(chats,c=>c.assistantId||'')){
      const key='assistant-history-fold.'+(id||'default')
      const folded=localStorage.getItem(key)==='1'
      const deleted=info.assistants.some(a=>a.id===id&&a.deleted)
      const header=button(folded?'chevron-right':'chevron-down',(deleted?'已删除助手 · ':'')+assistantTitle(id)+' · '+items.length,()=>{
        localStorage.setItem(key,folded?'0':'1')
        recent()
      })
      header.classList.add('assistant-group-title')
      header.ariaExpanded=String(!folded)
      rows.push(header)
      if(!folded)rows.push(...tree(items,rowFor))
    }
    reconcileList(list,rows)
  }
  return {get view(){return view},render}
})()

async function assistantTransfer(importing){
  const items=importing?await call('readAssistantPack'):await Promise.all(info.assistants.filter(a=>!a.deleted).map(async a=>({entry:await call('assistant',a.id)})))
  if(!items)return
  const d=insights.dialog(importing?'导入助手':'导出助手','usage-dialog slash-dialog assistant-transfer')
  const scope=formSelect('分组',[['','所有分组'],...[...new Set(items.map(t=>t.entry.group||'未分组'))].map(g=>[g,g])],'')
  const kind=formSelect('导出内容',[['share','分享助手'],['migration','迁移配置']],'share')
  const list=el('section','slash-saved'),hint=el('small',''),status=el('small','provider-status')
  const names=new Set(['默认助手',...info.assistants.filter(a=>!a.deleted).map(a=>a.name)])
  const selected=new Set()
  const visible=()=>items.filter(({entry:a})=>!scope.value||scope.value===(a.group||'未分组'))
  for(const item of items){
    item.duplicate=importing&&names.has(item.entry.name)
    names.add(item.entry.name)
    if(!item.duplicate)selected.add(item)
  }
  function draw(){
    hint.textContent=importing?'同名项自动跳过。缺失模型时跟随聊天模式。请核对角色说明再导入。':
      (kind.value==='share'?'仅含名称、头像、简介与角色说明。':'包含角色说明、模型与思考强度设置、提示词继承、分组和置顶。')+'请检查文字中是否含有隐私信息。'
    list.replaceChildren()
    for(const item of visible()){
      const a=item.entry,box=el('input',''),row=el('label','studio-row'),detail=el('details','')
      box.type='checkbox';box.disabled=item.duplicate;box.checked=selected.has(item)
      box.onchange=()=>box.checked?selected.add(item):selected.delete(item)
      row.append(box,assistantAvatar(a),el('span','',a.name+(item.duplicate?' · 同名跳过':item.missing?' · 缺少模型':'')))
      detail.append(el('summary','','查看内容'),el('p','',a.description||''),el('pre','',a.text||'未填写角色说明'))
      if(importing||kind.value==='migration'){
        const {name,avatar,text,description,id,revision,...prefs}=a
        detail.append(el('pre','',JSON.stringify(prefs,null,2)))
      }
      list.append(row,detail)
    }
  }
  scope.onchange=kind.onchange=draw
  const all=button('check','全选',()=>{for(const t of visible())if(!t.duplicate)selected.add(t);draw()})
  const clear=button('x','清空',()=>{for(const t of visible())selected.delete(t);draw()})
  const go=button(null,importing?'导入所选':'导出所选',async()=>{
    const entries=visible().filter(a=>selected.has(a)).map(t=>t.entry)
    if(!entries.length){status.textContent='请选择助手';return}
    d.inert=true
    try{
      const result=importing?await call('addAssistantPack',entries):await call('writeAssistantPack',{ids:entries.map(a=>a.id),revisions:entries.map(a=>a.revision),kind:kind.value})
      if(result)d.close()
    }catch(e){status.textContent=providerError(e)}
    finally{d.inert=false}
  })
  go.className='primary'
  if(!importing)d.append(kind)
  d.append(studio.row(scope,all,clear),hint,list,status,go)
  draw()
  const done=new Promise(resolve=>d.addEventListener('close',resolve,{once:true}))
  d.showModal();return done
}

function samplingFields(initial,changed){
  const block=el('div','provider-fields'),values={...initial}
  block.append(el('strong','','高级生成参数'),el('small','','留空跟随上级。模型不支持的参数不会发送，回复上限受模型能力限制。'))
  for(const [key,title,min,max,step] of [['temperature','温度',0,2,0.01],['topP','Top P',0,1,0.01],['output','单次回复上限',1,1000000,1]]){
    const field=studio.field(title,values[key]??'','number')
    Object.assign(field,{min,max,step,placeholder:'跟随'})
    field.oninput=()=>{
      if(field.value==='')delete values[key]
      else values[key]=field.valueAsNumber
      changed({...values})
    }
    const reset=button('rotate-ccw','跟随',()=>{field.value='';field.oninput()})
    block.append(studio.row(el('span','',title),field,reset))
  }
  return block
}
async function editSessionSampling(){
  const id=chat.id,panel=providerPanel('仅此会话的生成参数',()=>settings())
  const status=el('small','provider-status')
  panel.append(status)
  try{
    const original=await call('sessionSampling',{id})
    if(!panel.isConnected||chat.id!==id)return
    let values={...original}
    const save=button(null,'保存',async()=>{
      save.disabled=true
      try{
        await call('sessionSampling',{id,values,original})
        if(panel.isConnected)settings()
      }catch(e){status.textContent=providerError(e);save.disabled=false}
    })
    save.className='primary'
    panel.prepend(samplingFields(original,next=>{values=next}))
    panel.append(save)
  }catch(e){status.textContent=providerError(e)}
}
