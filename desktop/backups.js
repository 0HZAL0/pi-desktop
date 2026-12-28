const configBackup=()=>backupPage('config')
const chatBackup=selection=>backupPage('chat',selection)
const featureKey='pi.desktop.features.v1'
const backupUIKey=k=>k==='theme'||k===featureKey||k.startsWith('sidebar.fold.')
function restoreBackupLocal(result,withTemplates,raw){
  const warnings=new Set()
  if(withTemplates&&result?.templates){
    try{
      if(raw!==localStorage.getItem('slash.custom'))warnings.add('模板（另一窗口已修改）')
      else{
        localStorage.setItem('slash.custom',JSON.stringify(result.templates))
        slashMenu.refreshPins()
      }
    }catch{warnings.add('模板（请检查本机存储空间）')}
  }
  for(const [key,value] of Object.entries(result?.reading||{})){
    if(!/^(marks|position)\./.test(key))continue
    try{localStorage.setItem(key,value)}
    catch{warnings.add(key.startsWith('marks.')?'部分书签':'部分阅读位置')}
  }
  return [...warnings].join('、')
}
function backupUI(){
  const ui=Object.fromEntries(Object.entries(localStorage).filter(([key])=>backupUIKey(key)))
  if(ui[featureKey])ui[featureKey]=JSON.stringify(features.stored())
  return ui
}
function applyBackupUI(ui){
  for(const key of Object.keys(localStorage))if(backupUIKey(key)&&!(key in ui))localStorage.removeItem(key)
  for(const [key,value] of Object.entries(ui))if(backupUIKey(key))localStorage.setItem(key,value)
  theme(ui.theme==='dark')
  features.replace(JSON.parse(ui[featureKey]||'{}'))
  applyFeatures()
  by('summary-picker-counts')?.sync()
}
function backupProgress({stage,i,n}){
  const meter=by('backup-meter')
  if(!meter)return
  by('backup-step').textContent=stage+(n?' · '+i+' / '+n:'')
  if(n){meter.max=n;meter.value=i}
  else meter.removeAttribute('value')
}
function backupPage(kind,selection={}){
  const isConfig=kind==='config'
  const ext=isConfig?'piconfig':'pichat'
  const request=(op,values={})=>call('backup',{...values,op,kind})
  const resize=motion.measure(modal)
  const panel=providerPanel(isConfig?'软件配置备份':'聊天记录备份',leave)
  panel.classList.add('backup-panel')
  if(!modal.open)modal.showModal()
  const content=el('div','backup-content')
  const status=el('small','backup-status')
  status.setAttribute('role','status')
  const progress=el('div','backup-progress')
  const step=el('small',''),meter=el('progress','')
  step.id='backup-step';meter.id='backup-meter'
  progress.append(step,meter,button(null,'取消',()=>request('cancel')))
  progress.hidden=true
  let running=false,tab='export',inventory
  const tabs=segments({export:'导出',import:'导入',points:'恢复点',...(isConfig?{check:'换机检查'}:{})},tab,t=>{
    if(t===tab)return
    tab=t
    request('discard')
    draw()
  })
  tabs.id='backup-tabs'
  panel.append(tabs,content,progress,status)
  const summary=el('small','backup-count')
  const opts={format:ext,scope:selection.id||selection.ids?.length?'chats':selection.folder?'projects':'all',
    assistants:[],includeAssistants:false,includeWork:false,modes:selection.mode==null?[0,1,2]:[selection.mode],projects:[],chats:selection.id?[selection.id]:selection.ids?.slice()||[],
    archived:true,trash:false,attachments:true,images:true,models:true,sources:true,time:false,work:false,includeProviders:false,includeKeys:false,encrypted:false}
  const hint=text=>el('small','',text)
  const date=time=>new Date(time).toLocaleString('zh-CN',{hour12:false})
  function leave(){
    if(running)return
    modal.removeEventListener('close',cleanup)
    cleanup()
    settings()
  }
  function cleanup(){
    if(running)request('cancel')
    request('discard')
  }
  modal.addEventListener('close',cleanup,{once:true})
  function message(text='',error=false){
    status.textContent=text
    status.classList.toggle('error',error)
    if(text)status.scrollIntoView({block:'nearest'})
  }
  function action(label,run){
    const b=button(null,label,run)
    b.className='primary'
    const footer=el('footer','')
    footer.append(b)
    return footer
  }
  function toggle(target,key,label,onchange){
    const control=providerSwitch(label,!!target[key],on=>{
      target[key]=on
      control.ariaChecked=String(on)
      onchange?.(on)
    })
    control.dataset.option=key
    return control
  }
  function workSelection(args){
    const labels={memory:'记忆',knowledge:'知识库与文档',flows:'工作流',templates:'提示词模板',services:'扩展、模型参数和请求头',prompts:'系统提示词'}
    args.workParts=Object.fromEntries(Object.keys(labels).map(k=>[k,true]))
    return settingsDetails('选择工作资料分类',...Object.entries(labels).map(([k,title])=>toggle(args.workParts,k,title)))
  }
  function projectSelection(args,projects){
    const keys=new Set(projects.map(p=>p.key))
    return settingsDetails('选择会话与项目范围',hint('取消勾选会排除该项目会话、项目记忆和依赖该项目的工作流。共享知识库另按资料分类选择。'),
      ...projects.map(p=>toggle({selected:true},'selected',modes[p.mode][0]+' · '+p.name,on=>{
        if(on)keys.add(p.key);else keys.delete(p.key)
        args.projects=keys.size===projects.length?undefined:[...keys]
      })))
  }
  function lock(value){
    running=value
    tabs.inert=content.inert=by('back').disabled=value
    progress.hidden=!value
    if(value){
      backupProgress({stage:'准备中'})
      progress.scrollIntoView({block:'nearest'})
    }
  }
  async function run(op,args={},done){
    if(running)return
    message()
    lock(true)
    try{
      const raw=localStorage.getItem('slash.custom')
      const withTemplates=isConfig&&(op==='apply'||op==='restore'||op==='bundle'||op==='export'&&args.includeWork)
      const result=await request(op,{...args,ui:backupUI(),...(withTemplates?{templates:JSON.parse(raw||'[]')}:{})})
      const warning=restoreBackupLocal(result,withTemplates,raw)
      if(result&&panel.isConnected&&modal.open){
        await done?.(result)
        if(warning){
          if(op==='restore'){inventory=await request('list');draw()}
          message((status.textContent||'恢复点已处理')+'。未恢复'+warning+'。',true)
        }
      }
    }catch(e){message(providerError(e),true)}
    finally{lock(false)}
  }
  function password(confirmation){
    const area=el('div','backup-password')
    const field=el('input','')
    Object.assign(field,{type:'password',placeholder:'备份密码（至少 8 位）',autocomplete:confirmation?'new-password':'current-password',ariaLabel:'备份密码'})
    area.append(field)
    const repeat=field.cloneNode()
    if(confirmation){
      repeat.placeholder=repeat.ariaLabel='再次输入备份密码'
      area.append(repeat,hint('请妥善保管密码，遗失后无法恢复。'))
    }
    function read(){
      if(field.value.length<8){message('密码至少需要 8 位',true);return}
      if(confirmation&&field.value!==repeat.value){message('两次输入的密码不一致',true);return}
      return field.value
    }
    return {area,read}
  }
  function exportOptions(){
    const passwordBox=password(true)
    const refreshPassword=()=>passwordBox.area.hidden=!(isConfig?opts.includeKeys||opts.includeWork:opts.format===ext&&opts.encrypted)
    if(isConfig){
      const card=el('div','backup-card')
      card.append(el('strong','','软件设置'),hint('包含外观与侧栏、插件、通知与音频、附件限制、更新和回收站设置，以及模型偏好与匹配规则。不含聊天记录和登录凭据。'))
      const keys=toggle(opts,'includeKeys','包含 API 密钥',refreshPassword)
      keys.hidden=!opts.includeProviders
      content.append(card,toggle(opts,'includeAssistants','包含聊天助手及提示词（可能含隐私）'),toggle(opts,'includeProviders','包含提供商配置',on=>{
        keys.hidden=!on
        if(!on){opts.includeKeys=false;keys.ariaChecked='false'}
        refreshPassword()
      }),keys,toggle(opts,'includeWork','加密工作资料 · 提示词与模板、记忆、文档、工作流、模型参数、MCP 和 Skills',refreshPassword),
        hint('工作资料可能包含工具令牌和请求头。迁移建议先导出加密聊天，再导入工作资料。工作流与工具需重新启用。用量库、检查点、队列、执行历史和项目文件另行保留。'))
    }else{
      const selectionArea=el('div','backup-selection')
      const modesBar=el('div','backup-chips')
      function eligible(item){
        return opts.modes.includes(item.mode)&&!(opts.scope==='projects'&&!item.mode)&&(!item.deleted||opts.trash)&&(!item.archived||opts.archived)
      }
      function updateCount(){
        const chats=inventory.chats.filter(c=>eligible(c)&&(opts.scope==='all'||(opts.scope==='projects'?opts.projects.includes(c.key):opts.scope==='assistants'?!c.mode&&opts.assistants.includes(c.assistantId):opts.chats.includes(c.id))))
        const groups=inventory.projects.filter(p=>eligible(p)&&(opts.scope==='all'||(opts.scope==='projects'?opts.projects.includes(p.key):chats.some(c=>c.key===p.key))))
        summary.textContent=(opts.modes.some(Boolean)&&opts.scope!=='assistants'?groups.filter(p=>p.folder!==info.root).length+' 个项目 · ':'')+chats.length+' 个会话'
      }
      function choose(){
        selectionArea.replaceChildren()
        selectionArea.hidden=opts.scope==='all'
        if(!selectionArea.hidden){
          const projects=opts.scope==='projects'
          const selected=opts[opts.scope]
          for(const item of inventory[opts.scope].filter(eligible)){
            const key=projects?item.key:item.id
            const label=opts.scope==='chats'?item.title:item.name
            const b=button(null,label||'未命名',()=>{
              if(selected.includes(key))selected.splice(selected.indexOf(key),1)
              else selected.push(key)
              b.ariaPressed=String(selected.includes(key))
              updateCount()
            })
            b.ariaPressed=String(selected.includes(key))
            const name=inventory.projects.find(p=>p.key===item.key)?.name
            b.append(el('small','',[modes[item.mode][0],opts.scope==='chats'&&(item.mode?name:assistantTitle(item.assistantId)),item.deleted?'回收站':item.archived?'归档':''].filter(Boolean).join(' · ')))
            selectionArea.append(b)
          }
          if(!selectionArea.childElementCount)selectionArea.append(hint('当前范围没有记录'))
        }
        updateCount()
      }
      for(const [i,[name,glyph]] of modes.entries()){
        const b=button(glyph,name,()=>{
          opts.modes=opts.modes.includes(i)?opts.modes.filter(m=>m!==i):[...opts.modes,i]
          b.ariaPressed=String(opts.modes.includes(i))
          drawScopes();choose()
        })
        b.ariaPressed=String(opts.modes.includes(i))
        modesBar.append(b)
      }
      const encryption=toggle(opts,'encrypted','使用密码加密',refreshPassword)
      const detail=hint('')
      const reading=el('div','studio-stack')
      reading.append(toggle(opts,'images','包含图片（需启用已保存的附件）'),toggle(opts,'models','显示模型'),toggle(opts,'time','显示消息时间'),toggle(opts,'sources','列出已保存的资料引用来源'),
        toggle(opts,'work','包含工具调用和工作记录'),hint('阅读导出使用各会话当前选中版本。ZIP 每个会话一份 HTML，另存消息中的图片与文本快照，分支及附件索引见 index.json。关闭附件后，关联的资料引用也可能被移除。'))
      if(selection.id)reading.append(button('git-branch','选中完整会话分支树',()=>{
        const ids=new Set([selection.id])
        let count
        do{
          count=ids.size
          for(const c of inventory.chats){
            if(ids.has(c.id)&&c.parentChat)ids.add(c.parentChat)
            if(ids.has(c.parentChat))ids.add(c.id)
          }
        }while(ids.size!==count)
        opts.chats=inventory.chats.filter(c=>ids.has(c.id)&&eligible(c)).map(c=>c.id)
        opts.scope='chats';drawScopes();choose()
      }))
      function formatHint(){
        reading.hidden=opts.format===ext
        encryption.hidden=opts.format!==ext
        detail.textContent=opts.format===ext?'加密备份还会包含收藏和阅读位置。文件与工具结果可能含有隐私内容。':'阅读格式不能重新导入，且不加密。分享前请检查聊天和工具输出。'
        refreshPassword()
      }
      const scopes=el('div','')
      function drawScopes(){
        const labels={all:'全部',...(opts.modes.includes(0)?{assistants:'按助手'}:{}),...(opts.modes.some(Boolean)?{projects:'按项目'}:{}),chats:'按会话'}
        if(!labels[opts.scope])opts.scope='all'
        scopes.replaceChildren(segments(labels,opts.scope,v=>{opts.scope=v;choose()}))
      }
      drawScopes()
      content.append(scopes,
        modesBar,selectionArea,summary,toggle(opts,'archived','包含归档会话',choose),toggle(opts,'trash','包含回收站',choose),
        toggle(opts,'attachments','包含已保存的附件'),hint('关闭后会移除图片和有附件记录的文字。编辑过回答的会话只导出当前选中的对话路径。旧消息中无法区分的附件文字会保留，分享前请核对正文。'),hint('导出格式'),
        segments({pichat:'备份',md:'MD',html:'HTML',json:'JSON',txt:'TXT',pdf:'PDF',zip:'ZIP'},opts.format,v=>{opts.format=v;formatHint()}),detail,encryption,reading)
      choose()
      formatHint()
    }
    if(isConfig){
      const bundle=password(true)
      const args={includeAssistants:true,includeProviders:true,includeWork:true,attachments:true,archived:true,trash:false,chat:true,study:true,code:true}
      const box=settingsDetails('一键迁移备份',hint('导出一份加密的 .piconfig。模式选项控制会话、模式偏好及关联工作资料。共用设置始终包含。共用模型参数可能含请求头，扩展可能含令牌。'),
        ...['chat','study','code'].map((k,i)=>toggle(args,k,modes[i][0]+'模式')),
        projectSelection(args,inventory.projects||[]),
        toggle(args,'includeAssistants','聊天模式的助手与提示词'),toggle(args,'includeProviders','提供商配置'),
        toggle(args,'includeWork','工作资料、工作流与提示词模板'),workSelection(args),toggle(args,'attachments','会话附件'),
        toggle(args,'archived','已归档会话'),toggle(args,'trash','会话回收站'),
        toggle(args,'includeKeys','同时备份提供商 API 密钥'),bundle.area,
        action('导出迁移备份',()=>{
          const password=bundle.read()
          if(!password)return
          const reading=Object.fromEntries(Object.entries(localStorage).filter(([k])=>/^(marks|position)\./.test(k)))
          const modes=['chat','study','code'].flatMap((k,i)=>args[k]?[i]:[])
          if(!modes.length)return message('请至少选择一个模式',true)
          if(args.includeKeys&&!args.includeProviders)return message('备份密钥时请同时选择提供商配置',true)
          const projects=args.projects?.filter(key=>modes.includes(JSON.parse(key)[0]))
          if(projects&&!projects.length)return message('请在启用的模式下至少选择一个项目',true)
          run('export',{...args,projects,modes,password,reading,migration:true,format:'piconfig'},r=>{
            for(const field of bundle.area.querySelectorAll('input'))field.value=''
            message('迁移备份已保存 · '+r.file)
          })
        }))
      content.prepend(box)
    }
    refreshPassword()
    content.append(passwordBox.area,action(isConfig?'导出软件配置':'导出聊天记录',()=>{
      const password=passwordBox.area.hidden?'':passwordBox.read()
      if(password===undefined)return
      if(!isConfig&&opts.scope!=='all'&&!opts[opts.scope].length)return message('请先选择要导出的内容',true)
      const reading=!isConfig&&password?Object.fromEntries(Object.entries(localStorage).filter(([k])=>/^(marks|position)\./.test(k))):undefined
      if(!isConfig&&opts.format!==ext){
        const args=structuredClone(opts)
        return run('readPreview',args,result=>reviewMessages(result,args))
      }
      run('export',{...opts,password,reading},result=>{
        message('导出成功 · '+result.file)
        for(const field of passwordBox.area.querySelectorAll('input'))field.value=''
      })
    }))
  }
  function reviewMessages({rows,stamp},args){
    if(!rows.length)return message('没有可导出的消息',true)
    const d=insights.dialog('核对阅读导出','pref-transfer')
    let originalFiles={}
    const selected=new Set(rows.map(r=>r.key)),count=hint(''),list=el('section','studio-stack')
    const save=button('download','导出 '+args.format.toUpperCase(),()=>{
      d.close()
      run('export',{...args,stamp,originalFiles,selected:[...selected]},result=>message('导出成功 · '+result.file))
    })
    const update=()=>{
      save.disabled=!selected.size||!!list.querySelector('input[type=file]:disabled')
      count.textContent='已选 '+selected.size+' / '+rows.length+' 条消息'
    }
    let cursor=0
    function more(){
      for(const row of rows.slice(cursor,cursor+40)){
        const label=el('label',''),check=el('input','')
        check.type='checkbox';check.checked=selected.has(row.key)
        check.onchange=()=>{if(check.checked)selected.add(row.key);else selected.delete(row.key);update()}
        const role=({user:'用户',assistant:'助手',toolResult:'工具结果'})[row.role]
        label.append(check,el('span','',[row.title,row.parent?'分支':'',role,row.length+' 字',row.images?row.images+' 张图片':'',row.sensitive?'可能包含敏感信息':''].filter(Boolean).join(' · ')))
        const details=settingsDetails('查看内容',el('p','',row.preview),hint(row.files.join('、')))
        list.append(label,details)
        if(args.format==='zip'&&args.attachments)for(const [index,name] of row.originalNames.entries()){
          if(!/\.(pdf|csv|tsv|txt|md|json|docx|xlsx|pptx|odt|rtf)$/i.test(name))continue
          const picker=el('input','')
          picker.type='file'
          picker.onchange=async()=>{
            const f=picker.files[0],items=originalFiles[row.key]??={}
            delete items[index]
            if(!f)return
            try{
              if(f.name!==name||f.size+Object.values(originalFiles).flatMap(Object.values).reduce((n,x)=>n+x.bytes.length,0)>64*1024*1024)
                throw Error('请选择同名原文件，合计最多 64 MB')
              save.disabled=true;picker.disabled=true
              items[index]={name,bytes:new Uint8Array(await f.arrayBuffer())}
            }catch(error){picker.value='';note(error.message)}
            finally{picker.disabled=false;update()}
          }
          details.append(hint('补充原文件 · '+name+'。请核对版本，文件将完整导出，可能包含未选中的内容。'),picker)
        }
      }
      cursor+=40
      if(cursor<rows.length){
        const next=button('chevron-down','显示更多',()=>{next.remove();more()})
        list.append(next)
      }
    }
    const all=button('list-checks','全选 / 取消全选',()=>{
      if(selected.size===rows.length)selected.clear()
      else for(const row of rows)selected.add(row.key)
      originalFiles={}
      cursor=0;list.replaceChildren();more();update()
    })
    d.append(hint('文件未加密。敏感提示仅供参考，旧附件文字可能仍在正文中。ZIP 默认使用快照，可展开消息手动补充原文件。部分选取时将隐藏原会话标题。'),all,list,
      el('footer',''))
    d.lastChild.append(studio.row(count,button(null,'取消',()=>d.close()),save))
    more();update();d.showModal()
  }
  function preview(result){
    const finish=motion.measure(modal)
    content.replaceChildren()
    if(result.locked){
      const box=password(false)
      const unlock=()=>{
        const value=box.read()
        if(value)run('unlock',{password:value},preview)
      }
      box.area.onkeydown=e=>{if(e.key==='Enter')unlock()}
      content.append(hint('备份已加密，请输入导出时设置的密码。'),box.area,action('解锁并预览',unlock))
      finish()
      return
    }
    const card=el('div','backup-card')
    card.append(el('strong','','导入预览'),hint(date(result.date)+' · Pi Desktop v'+result.version))
    const options={token:result.token,policy:isConfig?'merge':'skip',includeSettings:true,includeProviders:false,includeKeys:false}
    content.append(card)
    if(isConfig){
      card.append(hint(result.providers.length+' 个提供商 · '+result.models+' 个模型 · '+result.keys+' 个 API 密钥'))
      if(result.providers.length){
        const list=el('details','backup-providers')
        list.append(settingsDisclosure(el('summary','','查看接口地址')))
        for(const p of result.providers)list.append(hint(p.name+' · '+p.protocol+' · '+p.url))
        card.append(list)
      }
      if(result.migration){
        const {count,projects,duplicates,unlinked}=result.migration
        options.includeChats=true;options.chatPolicy='skip'
        card.append(hint('加密迁移包 · '+count+' 个会话 · '+projects+' 个项目 · '+duplicates+' 个重复 · '+unlinked+' 个目录待关联'))
        content.append(toggle(options,'includeChats','恢复会话与附件'),segments({skip:'跳过重复',copy:'保留两份',overwrite:'覆盖已有'},'skip',v=>options.chatPolicy=v))
        if(result.migration.groups?.length)content.append(projectSelection(options,result.migration.groups))
        if(result.work)content.append(workSelection(options))
        if(result.migration.conflicts?.length){
          const choices=options.chatChoices={}
          const rows=result.migration.conflicts.map(c=>{
            const row=el('div','sync-change')
            const field=formSelect(c.title,[['','跟随上方选择'],['skip','跳过'],['copy','保留两份'],['overwrite','覆盖已有']],'')
            field.onchange=()=>{if(field.value)choices[c.id]=field.value;else delete choices[c.id]}
            row.append(hint('本机 · '+c.local+'　备份 · '+c.title),field)
            return row
          })
          content.append(settingsDetails('逐项处理重复会话',...rows))
        }
      }
      content.append(toggle(options,'includeSettings','软件设置'))
      if(result.work)content.append(toggle(options,'includeWork','工作资料与敏感参数 · '+result.work.notes+' 条资料、'+result.work.tasks+' 个工作流、'+(result.work.templates||0)+' 个模板'),hint('导入后工具授权和定时将关闭。请核对备用模型、服务地址及关联项目。'))
      if(result.assistantCount)content.append(toggle(options,'includeAssistants','聊天助手及提示词 · '+result.assistantCount))
      if(result.hasProviders)content.append(toggle(options,'includeProviders','提供商配置'))
      if(result.keys)content.append(toggle(options,'includeKeys','API 密钥'))
      content.append(hint('密钥可单独导入，仅匹配相同协议与接口地址。未选择的内容保持不变。'),segments({merge:'合并配置',overwrite:'覆盖配置'},'merge',v=>options.policy=v),
        hint('合并保留本地已有设置，覆盖更新同名或相同标识的项目。只导入可信来源的备份。'))
    }else{
      card.append(hint(result.projects+' 个项目 · '+result.count+' 个会话'),hint('新增 '+(result.count-result.duplicates)+' · 重复 '+result.duplicates+' · 待关联目录 '+result.unlinked))
      content.append(hint('重复会话处理'),segments({skip:'跳过重复',overwrite:'覆盖已有',copy:'保留两份'},'skip',v=>options.policy=v),
        hint('未关联项目可查阅历史记录。右键项目关联本机文件夹后才能继续对话。'))
    }
    content.append(hint('覆盖前自动创建本地恢复点。'),action('确认导入',()=>run('apply',options,async r=>{
      const resultText=isConfig?(r.chats!=null?r.chats+' 个会话 · ':'')+(options.includeSettings?'软件设置 · ':'')+(options.includeAssistants?'聊天助手 · ':'')+r.imported+' 个提供商 · '+r.secrets+' 个密钥':r.imported+' 个会话'
      inventory=await request('list')
      draw()
      message('导入完成 · '+resultText+' · 跳过 '+(r.skipped+(r.skippedTemplates?.length||0))+(r.skippedTemplates?.length?' · 名称或快捷键冲突，保留本地模板 '+r.skippedTemplates.map(id=>'/'+id).join('、'):''))
    })))
    content.append(button('arrow-left','重新选择文件',()=>{request('discard');draw()}))
    finish()
  }
  function importOptions(){
    const drop=button('file-up','选择 .'+ext+' 备份文件',()=>run('preview',{},preview))
    drop.className='backup-drop'
    drop.append(hint('或将文件拖到这里'))
    drop.ondragover=e=>{e.preventDefault();drop.classList.add('over')}
    drop.ondragleave=()=>drop.classList.remove('over')
    drop.ondrop=async e=>{
      e.preventDefault()
      e.stopPropagation()
      drop.classList.remove('over')
      const file=e.dataTransfer.files[0]
      if(!file?.name.toLowerCase().endsWith('.'+ext)||file.size>257*1024*1024)return message('请选择有效的 .'+ext+' 文件',true)
      try{await run('preview',{bytes:new Uint8Array(await file.arrayBuffer())},preview)}
      catch(error){message(providerError(error),true)}
    }
    content.append(drop,hint('导入前会先校验文件并显示预览，确认后才会写入。'))
  }
  async function migrationCheck(){
    const state=await call('migrationCheck')
    if(!panel.isConnected||tab!=='check')return
    const groups=state.groups.map(p=>{
      const check=el('input','')
      check.type='checkbox';check.checked=true
      const label=el('label','backup-point')
      label.append(check,hint(modes[p.owner][0]+' · '+p.original))
      content.append(label)
      return {check,p}
    })
    if(groups.length)content.append(action('逐个关联所选目录',async()=>{
      lock(true)
      try{
        for(const {check,p} of groups){
          if(!panel.isConnected||!modal.open||!check.checked)continue
          message('请为 '+p.original+' 选择本机目录')
          if(!await call('associate',{folder:p.folder,owner:p.owner}))break
        }
        await load()
      }catch(e){message(providerError(e),true)}
      finally{lock(false)}
    }))
    else content.append(hint('项目目录均已关联。'))
    for(const group of state.missing){
      const {owner,model,ids,options}=group
      const select=formSelect('替换缺失模型',[['','选择可用模型'],...options.map((m,i)=>[String(i),m.name+' · '+m.provider])],'')
      const row=el('div','backup-card')
      row.append(hint(modes[owner][0]+' · '+model.provider+' / '+model.id+' · '+ids.length+' 个会话'),select,
        action('替换以上会话的模型',async()=>{
          if(select.value==='')return message('请先选择替换模型',true)
          lock(true)
          try{await call('migrationModel',{owner,model,target:options[select.value],ids});await load()}
          catch(e){message(providerError(e),true)}
          finally{lock(false)}
        }))
      content.append(row)
    }
    if(!state.missing.length)content.append(hint('未发现缺失的会话模型。'))
    content.append(settingsDetails('本地 MCP 程序 · '+state.dependencies.length,
      hint('仅检查程序路径。请在扩展中心核对参数、安装缺失依赖并重新授权。'),
      ...state.dependencies.map(t=>hint((t.exists?'可用':'未找到')+' · '+t.title+' · '+t.command))))
    content.append(hint('可稍后返回继续检查。替换模型不会发送消息，也不会改变新会话默认值。'),action('重新检查',load))
  }
  function recovery(){
    content.append(hint('覆盖前在本机自动保存最近 5 份恢复点。恢复会替换当前'+(isConfig?'软件设置与全部提供商':'项目、会话与回收站记录')+'，并先备份当前数据。'))
    if(!inventory.points.length)content.append(hint('暂无恢复点'))
    for(const p of inventory.points){
      const row=el('div','backup-point')
      row.append(el('span','',date(p.date)))
      for(const [op,text] of [['restore','恢复'],['delete','删除']]){
        const b=button(null,text,()=>{
          row.replaceChildren(el('span','','确认'+text+'此恢复点？'),button(null,'取消',draw),button(null,'确认'+text,async()=>{
            await run(op,{point:p.id})
            if(status.classList.contains('error'))return
            await load()
            message('已'+text+'恢复点')
          }))
        })
        row.append(b)
      }
      content.append(row)
    }
  }
  function draw(){
    const finish=motion.measure(modal)
    content.replaceChildren()
    message()
    if(tab==='export')exportOptions()
    else if(tab==='import')importOptions()
    else if(tab==='check')migrationCheck().catch(e=>message(providerError(e),true))
    else recovery()
    finish()
    motion.reveal(content,5,160)
  }
  async function load(){
    tabs.inert=true
    try{
      inventory=await request('list')
      if(selection.folder)opts.projects=inventory.projects.filter(p=>p.mode===selection.mode&&p.folder===selection.folder).map(p=>p.key)
      if(panel.isConnected)draw()
    }catch(e){message(providerError(e),true)}
    finally{tabs.inert=false}
  }
  resize()
  motion.page(1)
  load()
}
