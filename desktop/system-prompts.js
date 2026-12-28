async function manageSystemPrompts(scope){
  const previous=by('list').firstElementChild
  const {entries:original,defaults,preview}=await call('systemPrompts')
  if(!modal.open||!previous?.isConnected)return
  const resize=motion.measure(modal),panel=providerPanel('系统提示词',settings)
  const entries=structuredClone(original)
  let index=[0,1,2].includes(scope)?scope:chat?.mode??0
  const tabs=segments(modes.map(m=>m[0]),String(index),value=>{
    if(index===Number(value))return
    index=Number(value)
    refresh()
  })
  tabs.id='prompt-modes'
  const enabled=providerSwitch('启用系统提示词',false,on=>{entries[index].enabled=on;refresh()})
  enabled.id='prompt-enabled'
  const native=providerSwitch('使用 Pi 原生提示词',false,on=>{entries[index].native=on;refresh()})
  native.id='prompt-native'
  const field=el('textarea',''),label=el('label',''),caption=el('span',''),hint=el('small','')
  const extra=el('textarea','')
  extra.ariaLabel='追加要求'
  extra.placeholder='追加要求 · 留空沿用原提示词'
  extra.rows=3;extra.maxLength=100000
  extra.oninput=()=>{entries[index].extra=extra.value;status.textContent=''}
  field.id='prompt-text'
  field.spellcheck=false
  field.oninput=()=>{entries[index].text=field.value;status.textContent=''}
  label.append(caption,field,hint)
  const status=el('small','provider-status')
  status.setAttribute('role','status')
  const reset=button('rotate-ccw','恢复默认',()=>{entries[index]={...defaults[index]};refresh()})
  reset.id='prompt-reset'
  const save=button(null,'保存',()=>persist(settings))
  save.id='prompt-save'
  save.className='primary'
  const footer=el('footer','')
  footer.append(reset,button(null,'取消',()=>leave(settings)),save)
  function refresh(){
    const measure=motion.measure(modal)
    const item=entries[index]
    enabled.ariaChecked=String(item.enabled)
    native.hidden=index!==2
    native.ariaChecked=String(!!item.native)
    extra.hidden=index===0
    extra.disabled=!item.enabled
    extra.value=item.extra||''
    field.readOnly=!!item.native
    field.value=item.native?preview||'':item.text
    field.scrollTop=0
    field.placeholder=item.native?(chat?.mode===2&&busy?'回复生成中，请在本轮结束后重新打开预览。':'Pi 根据模型、工具和项目上下文动态生成。切换到编程模式并选择模型后可预览。'):'输入'+modes[index][0]+'模式的系统提示词…'
    caption.textContent=item.native?'原生提示词预览':'提示词内容'
    hint.textContent=!item.enabled?'已关闭。保留设置，但不会向模型发送系统提示词。':
      item.native?'关闭原生提示词后可自定义内容。编程模式仍可读写文件和执行命令。':
      ['仅发送这里填写的系统提示词，模型可按需读取已引用的附件。','查阅模式仅可读取和搜索文件，修改提示词不会改变权限。','自定义内容将替换原生提示词，文件和命令权限保持不变。'][index]
    if(index===0)hint.textContent+=' 自建助手可在角色编辑器中选择同时使用。'
    reset.dataset.tip='仅恢复'+modes[index][0]+'模式的默认设置'
    status.textContent=''
    measure()
  }
  async function persist(exit){
    const invalid=entries.findIndex(item=>item.enabled&&!item.native&&!item.text.trim())
    if(invalid!==-1){
      tabs.selectOption(String(invalid))
      status.textContent='请填写提示词或关闭该模式的系统提示词。'
      return field.focus()
    }
    panel.inert=true
    try{
      await call('saveSystemPrompts',{entries,original})
      if(panel.isConnected&&modal.open)exit()
    }catch(e){status.textContent=providerError(e)}
    finally{panel.inert=false}
  }
  const leave=guardChanges(modal,panel,()=>JSON.stringify(entries)!==JSON.stringify(original),persist,'系统提示词的更改尚未保存。')
  by('back').onclick=()=>leave(settings)
  refresh()
  panel.append(tabs,enabled,extra,native,label,status,footer)
  resize();motion.page(1)
}
