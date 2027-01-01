// The settings tab being edited is independent of the active conversation.
window.preferencesUI=(()=>{
  let snapshot,scope=-1,category='appearance',pending=false,undo,flash='',view
  const groups=[
    ['appearance','palette','外观与布局'],['interaction','sliders-horizontal','交互与限制'],['alerts','bell','通知与声音'],['keys','keyboard','快捷键'],
    ['services','key-round','模型服务'],['extensions','blocks','扩展中心'],['tasks','workflow','工作流与任务'],
    ['storage','hard-drive','存储与回收站'],['backup','folder-sync','备份与同步'],['account','user-round','账户与更新']
  ]
  const modesList=[
    ['model','bot','模型与生成','defaultModel effort order hidden advanced temperature topP output fallback fallbacks'],
    ['send','send','输入与发送','send during predict prediction restore'],
    ['read','text','消息与阅读','density width follow reasoning log foldTools statsView statsWhen statModel statProvider statEffort statDuration statFirst speed tokens statIO statCache cost statTime statRetries'],
    ['code','code','代码与作品','syntax lineNumbers codeWrap codeFold codeTheme'],
    ['context','chart-pie','上下文与压缩','summaryModel compression threshold continuation'],
    ['prompt','scroll-text','提示词与助手'],['library','library','记忆与知识库','memoryWrite retrieval'],['web','globe','联网与浏览器','link fileLink externalEditor webPolicy webPrimary webFallback'],
    ['tools','blocks','工具与权限','quickTools resourcePolicy observation']
  ]
  const common=()=>modeSettings.read(snapshot?.data,-1)
  const profile=i=>modeSettings.read(snapshot?.data,i)
  const active=()=>profile(chat?.mode??0)
  const prefs=()=>scope<0?common():profile(scope)
  const visible=()=>modeSettings.visible(models,active())
  const chatModels=()=>modeSettings.visible(models,profile(0))
  const system=matchMedia('(prefers-color-scheme:dark)')
  function feature(id){
    if(!snapshot)return
    const p=active()
    return ({enter:p.send==='enter',predictions:p.predict,publicSummary:p.reasoning!=='hidden',toolLog:p.log!=='status',
      foldTools:p.foldTools,lineNumbers:p.lineNumbers!=='off',codeWrap:p.codeWrap==='on',codeFold:p.codeFold,
      syntax:p.syntax,tokens:p.tokens,speed:p.speed,cost:p.cost})[id]
  }
  let textLayout
  function appearance(){
    const g=common(),p=active(),b=document.body
    const dark=g.theme==='system'?system.matches:g.theme==='current'?b.classList.contains('dark'):g.theme==='dark'
    if(dark!==b.classList.contains('dark'))theme(dark)
    b.dataset.spacing=g.density;b.dataset.reading=p.density;b.dataset.codeTheme=p.codeTheme;b.dataset.layout=g.layout
    b.style.setProperty('--column',({standard:'690px',wide:'960px',full:'100%'})[p.width])
    b.style.setProperty('--message-font-size',g.size+'px')
    b.style.setProperty('--code-size',g.codeSize+'px')
    for(const [name,v] of [['--text-face',g.font],['--code-face',g.mono]])
      if(v)b.style.setProperty(name,'"'+CSS.escape(v)+'"')
      else b.style.removeProperty(name)
    // Line height and code layout can change without resizing the column.
    const layout=JSON.stringify([g.font,g.size,g.mono,g.codeSize,g.density,p.density,
      p.codeWrap,p.codeFold,p.lineNumbers,p.statsView,p.statsWhen,p.log,p.foldTools])
    if(layout!==textLayout){
      textLayout=layout
      historyPages.resize(true)
    }
    const accent=dark&&g.darkAccent!=='same'?g.darkAccent:g.accent
    const color={green:['#287455','#7bc8a0'],blue:['#275fba','#83b8ff'],purple:['#7854b8','#c5a3fb'],rose:['#b34063','#f39ab1']}[accent]
    if(color)b.style.setProperty('--accent',color[Number(dark)])
    else b.style.removeProperty('--accent')
  }
  system.onchange=()=>{if(snapshot&&common().theme==='system')appearance()}
  function load(next){
    if(!next||snapshot&&snapshot.revision>next.revision)return
    const clear=[0,1,2].map(i=>!snapshot||profile(i).restore)
    if(snapshot&&snapshot.revision!==next.revision)undo=null
    snapshot=next
    syncKeyHints()
    clear.forEach((was,i)=>{if(!was&&profile(i).restore)personal.resumeMode(i)})
    if(clear.some((was,i)=>was&&!profile(i).restore))void personal.syncModes().catch(fail)
    if(!chat)return
    appearance()
    if(!active().predict)composerPrediction.invalidate()
    applyFeatures()
    window.piWorkspace?.refreshTools?.()
    if(view&&modal.open&&!pending)draw(category==='keys')
  }
  function extraPrefs(reset=false){
    const values={}
    for(const {id,defaultOn} of features.deviceOptions)values[id]=reset?defaultOn:features.enabled(id)
    for(const {id} of features.pickerSettings)values[id]=reset?features.defaultPickerRows:features.pickerRows(id)
    values.attachmentMB=reset?info.attachmentLimit.defaultMB:info.attachmentLimit.mb
    values.concurrency=reset?3:navigation.state.limit
    return values
  }
  async function save(i,values,remember=false,expected){
    if(pending)return
    const patch={...values},limits={},device={}
    const extra=i===-1&&expected?extraPrefs():{}
    const old=i<0?{...common(),...extra}:profile(i)
    const stored=features.stored()
    let rollback
    // Restoring an unverified model by ID would implicitly trust a changed endpoint.
    const canUndo=remember&&!(snapshot.predictionIssues?.[i]&&Object.hasOwn(patch,'prediction'))
    const keyEdit=i===-1&&category==='keys'&&refreshKeys&&Object.hasOwn(values,'shortcuts')
    const focus=keyEdit&&view?.contains(document.activeElement)?document.activeElement:null
    pending=true
    if(view)view.inert=true
    try{
      for(const k of Object.keys(extra)){
        if(!Object.hasOwn(patch,k))continue
        if(expected[k]!==old[k])throw Error('设置已更新，请重新核对')
        if(k==='attachmentMB'||k==='concurrency')limits[k]={from:old[k],to:patch[k]}
        else device[k]=patch[k]
        delete patch[k]
      }
      if(device.attachments===false&&(files.length||personal.hasFiles()))throw Error('请先移除或发送各模式的待发附件')
      if(Object.keys(device).length){
        features.replace({...stored,...device})
        // If the library write fails, undo just our device changes, keeping unrelated edits.
        rollback=()=>{
          const latest=features.stored()
          for(const k of Object.keys(device))if(latest[k]===device[k]){
            if(Object.hasOwn(stored,k))latest[k]=stored[k]
            else delete latest[k]
          }
          features.replace(latest)
        }
      }
      const next=await call('updatePreferences',{scope:i,patch,limits,revision:snapshot.revision})
      rollback=null
      load(next)
      undo=canUndo?{scope:i,patch:Object.fromEntries(Object.keys(values).map(k=>[k,old[k]])),expected:values}:null
      flash=remember?'已应用所选设置':'已保存'
      if(view)draw(true)
      return true
    }catch(e){
      rollback?.()
      flash=providerError(e)
      load(await call('preferences'))
      if(view)draw(true)
      else fail(e)
    }finally{
      pending=false
      if(view)view.inert=false
      if(focus?.isConnected&&view?.contains(focus)){
        const next=focus.closest('[hidden]')?view.querySelector('.pref-filter'):focus
        next?.focus({preventScroll:true})
      }
    }
  }
  const set=(k,v)=>save(scope,{[k]:v})
  const id=(tag,name,cls='')=>{const x=el(tag,cls);x.id=name;return x}
  const iconButton=(ic,label,fn)=>{
    const b=button(ic,'',fn);b.ariaLabel=b.dataset.tip=label;return b
  }
  function revealCategory(){
    if(!view||!modal.open)return
    by('prefrail').querySelector('[aria-current=page]')?.scrollIntoView({block:'nearest',container:'nearest',behavior:'instant'})
  }
  const railSize=new ResizeObserver(revealCategory)
  function close(){
    if(!view)return
    railSize.disconnect()
    by('prefwrap').replaceWith(view)
    by('pref-tabs').remove();by('pref-theme').remove()
    by('feature-footer').hidden=true
    by('feature-footer').replaceChildren(...originalFooter)
    modal.removeAttribute('id');view=null;refreshKeys=null
  }
  let originalFooter=[],returnPoint,refreshKeys
  function open(section,from){
    if(!info||!snapshot)return
    const previous=from||(!view&&modal.open&&returnPoint)
    returnPoint=null
    if(previous){
      scope=previous.scope
      category=previous.category
    }
    if(groups.some(([key])=>section===key)){
      scope=-1;category=section
      by('pref-tabs')?.setValue('general')
    }
    delete modal.dataset.fromComposer
    if(!view){
      motion.cancel(modal)
      modal.classList.remove('managing','library','chat-search')
      for(const k of ['back','filter','assistant-scope'])by(k).hidden=true
      by('heading').textContent='设置'
      modal.id='prefs'
      const tabs=segments({general:'通用',chat:'聊天',study:'查阅',code:'编程'},['general','chat','study','code'][scope+1],key=>{
        const index=['general','chat','study','code'].indexOf(key)-1
        if(index===scope)return
        if(index<0||scope<0)category=index<0?'appearance':'model'
        scope=index;flash='';draw()
      })
      tabs.id='pref-tabs'
      ;[...tabs.children].forEach((b,i)=>b.prepend(icon(['settings-2','message-circle','book-open','square-terminal'][i])))
      const light=iconButton('moon','切换浅色或深色',()=>save(-1,{theme:document.body.classList.contains('dark')?'light':'dark'}))
      light.id='pref-theme';light.className='alt'
      by('close').before(tabs,light)
      view=by('list')
      const wrap=id('div','prefwrap')
      view.before(wrap);wrap.append(id('nav','prefrail'),id('div','smallnav'),view)
      railSize.observe(by('prefrail'))
      originalFooter=[...by('feature-footer').children]
      by('feature-footer').hidden=false
      modal.addEventListener('close',async()=>{await Promise.allSettled(modal.getAnimations().map(a=>a.finished));if(!modal.open)close()},{once:true})
    }
    draw()
    if(!modal.open){modal.showModal();by('close').focus({preventScroll:true})}
    else motion.page(-1)
    if(previous&&scope===previous.scope&&category===previous.category){
      view.scrollTop=previous.scroll
      Array.from(view.querySelectorAll('[data-jump]')).find(b=>b.dataset.jump===previous.title)?.focus({preventScroll:true})
    }
  }
  function foot(...actions){
    const label=flash||(scope<0?'所有模式共用':'仅对'+modes[scope][0]+'模式生效')
    const status=el('span','',label);status.role='status'
    by('feature-footer').replaceChildren(status,...actions)
  }
  function item(ic,title,hint,control){
    const row=el('div','item'),desc=el('span','description',title)
    if(ic)row.append(icon(ic))
    if(hint)desc.append(el('em','',hint))
    row.append(desc)
    if(control)row.append(control)
    view.append(row)
    return row
  }
  function jump(ic,title,hint,fn,external=false){
    const b=button(ic,title,()=>{
      const point={scope,category,scroll:view.scrollTop,title}
      close()
      if(external){
        modal.close()
        fn(()=>open(undefined,point))
      }else{
        returnPoint=point
        fn()
      }
    })
    b.dataset.jump=title
    b.className='item jump'
    if(hint)b.lastChild.append(el('em','',hint))
    if(fn===manageAccount)b.querySelector('em').id='account-summary'
    if(fn===manageUpdates)b.querySelector('em').id='update-summary'
    b.append(icon('chevron-right'));view.append(b)
  }
  const labels={observation:'单次窗口观察',continuation:'中断后续接',resourcePolicy:'扩展调用',webPolicy:'联网搜索',webPrimary:'主搜索来源',webFallback:'允许使用备用来源',retrieval:'知识库检索',memoryWrite:'记忆写入方式',send:'发送快捷键',during:'生成期间的 Enter',predict:'智能输入预测',prediction:'预测模型',restore:'重启后恢复草稿',
    defaultModel:'新会话模型',effort:'默认思考强度',order:'模型顺序',hidden:'隐藏的模型',fallback:'自动使用备用模型',fallbacks:'备用模型顺序',
    advanced:'高级生成参数',temperature:'温度',topP:'Top P',output:'单次回复上限',width:'内容宽度',density:'阅读密度',follow:'自动跟随',
    statsView:'回答统计',statsWhen:'显示时机',statModel:'模型',statProvider:'提供商',statEffort:'思考强度',statDuration:'用时',statFirst:'首字响应',statIO:'输入与输出 Token',statCache:'缓存读写',statTime:'完成时间',statRetries:'重试次数',
    reasoning:'公开推理摘要',log:'工作记录',foldTools:'完成后折叠工具记录',tokens:'显示 Token',speed:'显示生成速度',cost:'显示预估费用',
    codeFold:'智能折叠长代码',lineNumbers:'行号',codeWrap:'代码换行',syntax:'语法高亮',codeTheme:'代码主题',summaryModel:'压缩模型',compression:'压缩策略',threshold:'压缩阈值',
    fileLink:'打开项目文件',externalEditor:'外部编辑器',link:'打开网页链接',quickTools:'新标签页快捷入口',wheel:'滚轮切换',layout:'窗口布局',font:'正文字体',mono:'代码字体',size:'正文字号',codeSize:'代码字号',theme:'外观',accent:'浅色强调色',darkAccent:'深色强调色',shortcuts:'快捷键'}
  const titles={enter:'Enter',ctrl:'Ctrl + Enter',followUp:'排队发送',steering:'追加指令',standard:'标准',compact:'紧凑',relaxed:'舒适',wide:'宽版',full:'全宽',
    smart:'智能跟随',never:'手动滚动',manual:'手动恢复',collapsed:'默认折叠',open:'始终展开',hidden:'不显示',auto:'自动',status:'仅显示状态',on:'开启',off:'关闭',
    inherit:'沿用原设置',remind:'仅提醒',needed:'按需压缩',threshold:'按阈值压缩',browser:'内置浏览器',system:'跟随系统',ask:'每次询问'}
  const density=['compact','standard','relaxed']
  const accents=[['default','默认橙'],['green','松绿'],['blue','蓝色'],['purple','紫色'],['rose','玫红']]
  const fields={
    effort:[['auto','模型默认'],'off','low','medium','high','xhigh','max'],
    theme:['system',['light','浅色'],['dark','深色']],accent:accents,darkAccent:[['same','跟随浅色配色'],...accents],
    density,layout:['auto',['split','优先左右分屏'],['chat','优先聊天区域'],['manual','手动管理']],
    wheel:['off',['alt','Alt + 滚轮'],['direct','直接滚轮']],
    send:['enter','ctrl'],during:['followUp','steering'],width:['standard','wide','full'],
    follow:['smart','manual','never'],reasoning:['hidden','collapsed',['auto','完成后折叠'],'open'],
    log:['status',['compact','精简显示'],['full','完整显示']],
    statsView:[['minimal','极简'],['hover','悬停'],['brief','常驻精简'],['detail','常驻详细'],['custom','自定义']],
    statsWhen:[['hover','悬停'],['always','常驻']],
    codeTheme:[['auto','随界面'],['light','浅色'],['dark','深色']],lineNumbers:['auto','on','off'],codeWrap:['auto','on','off'],
    continuation:[['manual','手动继续'],['read','只读续接'],['smart','智能续接']],
    compression:['inherit','remind','needed',['smart','智能提前压缩'],'threshold'],
    memoryWrite:[['manual','仅手动保存'],['ask','每次确认'],['explicit','明确要求时记住'],['auto','自动记忆']],
    retrieval:[['manual','仅手动'],['specified','指定时'],['smart','智能检索']],
    webPolicy:['off',['manual','仅手动开启'],['explicit','明确要求时搜索'],['smart','智能按需搜索']],
    webPrimary:[['bing','Bing'],['custom','SearXNG']],
    fileLink:[['panel','工作面板预览'],['editor','外部编辑器']],
    externalEditor:[['auto','自动检测'],['code','VS Code'],['cursor','Cursor'],['insiders','VS Code Insiders']],
    link:['browser',['system','系统浏览器'],'ask'],
    observation:[['image','预览后加入图片'],['ocr','仅本机识别文字'],'off'],
    resourcePolicy:['inherit',['manual','仅手动指定'],['ask','逐次申请'],['smart','智能调用']]
  }
  const optionsFor=k=>Object.fromEntries(fields[k].map(x=>Array.isArray(x)?x:[x,titles[x]||x]))
  function choice(k,hint='',glyph='settings-2',title=labels[k]){
    const values=optionsFor(k),value=prefs()[k]
    if(k==='compression'&&value!=='threshold')delete values.threshold
    const options=Object.keys(values)
    const v=k==='theme'&&value==='current'?(document.body.classList.contains('dark')?'dark':'light'):value
    let field
    if(options.length<=3){
      field=segments(values,v,x=>set(k,x))
      field.style.setProperty('--len',options.length===3?'258px':'212px')
    }else{
      field=formSelect(title,Object.entries(values),v)
      field.onchange=()=>set(k,field.value)
    }
    field.ariaLabel=title
    item(glyph,title,hint,field)
  }
  function toggle(k,hint='',glyph='sliders-horizontal'){
    const b=providerSwitch(labels[k],prefs()[k],v=>set(k,v))
    b.firstElementChild.remove();b.ariaLabel=labels[k]
    item(glyph,labels[k],hint,b)
  }
  function number(k,min,max,step=1){
    const n=el('input','pref-number')
    Object.assign(n,{type:'number',min,max,step,value:prefs()[k]??'',placeholder:'跟随默认',ariaLabel:labels[k]})
    n.onchange=()=>{if(n.reportValidity())set(k,n.value===''?null:n.valueAsNumber)}
    item('sliders-horizontal',labels[k],min+' – '+max,n)
  }
  function modelName(m){
    if(!m)return '跟随默认'
    const found=models.find(x=>modeSettings.key(x)===modeSettings.key(m))
    return found?(found.group||found.provider)+' · '+(found.name||found.id):m.id+'（不可用）'
  }
  function pick(k,placeholder,available,submit,hint){
    const selected=prefs()[k]&&!Array.isArray(prefs()[k])?prefs()[k]:null
    const options=available.map(m=>[modeSettings.key(m),modelName(m)])
    if(selected&&!options.some(([id])=>id===modeSettings.key(selected)))options.unshift([modeSettings.key(selected),modelName(selected)])
    const c=formSelect(labels[k],[['',placeholder],...options],selected?modeSettings.key(selected):'')
    c.onchange=()=>{
      const selected=available.find(m=>modeSettings.key(m)===c.value)
      return submit(selected?{provider:selected.provider,id:selected.id}:null)
    }
    item('bot',labels[k],hint,c)
  }
  function modelPage(p){
    const visible=modeSettings.visible(models,p)
    pick('defaultModel','上次主动选择的模型',visible,m=>set('defaultModel',m),'仅影响新会话，已有会话保留自己的模型。')
    choice('effort','不支持的档位会临时适配。')
    const list=settingsDrawer(view,'visibility','list-filter','可见模型与顺序','隐藏不删除模型，拖动手柄调整顺序。')
    const sorted=modeSettings.visible(models,{...p,hidden:[]})
    for(const provider of new Set(sorted.map(m=>m.provider))){
      const group=sorted.filter(m=>m.provider===provider),on=group.every(m=>visible.includes(m))
      list.panel.append(providerSwitch(group[0].group||provider,on,show=>set('hidden',show?p.hidden.filter(x=>x.provider!==provider):[...p.hidden,...group])))
    }
    list.panel.append(sortable(sorted,m=>[providerSwitch(m.name||m.id,visible.includes(m),show=>set('hidden',show?p.hidden.filter(x=>modeSettings.key(x)!==modeSettings.key(m)):[...p.hidden,m]))],a=>set('order',a)))
    toggle('advanced','只覆盖填写的参数，留空时跟随模型设置。')
    if(p.advanced){number('temperature',0,2,.01);number('topP',0,1,.01);number('output',1,1000000)}
    if(scope===0&&chat?.mode===0)jump('sliders-horizontal','仅此会话的生成参数','留空跟随助手和聊天模式，不改写默认值',editSessionSampling)
    toggle('fallback',!p.fallback&&p.fallbacks.length?'已保留 '+p.fallbacks.length+' 个候选模型。开启后适用于本模式的所有主模型，跨提供商发送前需逐次确认。':'按顺序尝试。每次向其他提供商发送内容之前都需要确认。','repeat')
    if(p.fallback){
      pick('fallbacks','添加备用模型',visible.filter(m=>!p.fallbacks.some(x=>modeSettings.key(x)===modeSettings.key(m))),
        m=>m&&set('fallbacks',[...p.fallbacks,m]),'拖动调整优先级，自动跳过当前模型。')
      view.append(sortable(p.fallbacks,(m,j)=>[el('span','',modelName(m)),iconButton('x','移除备用模型',()=>set('fallbacks',p.fallbacks.filter((_,i)=>i!==j)))],a=>set('fallbacks',a)))
    }
  }
  function switched(name,id,on,fn){
    const b=providerSwitch(name,on,fn);b.firstChild.remove();b.ariaLabel=name;b.id='feature-'+id
    item('settings-2',name,'',b)
  }
  function page(p){
    const launch=(name,ic,t,hint='')=>jump(ic,t,hint,back=>studio.open(name,undefined,back),true)
    switch(category){
      case 'appearance':
        choice('theme','','sun')
        choice('accent','','palette')
        choice('darkAccent','','palette')
        choice('density','侧栏、菜单和设置列表共用。','list','界面密度')
        choice('layout','自动布局下，窗口变窄时先收起右栏，再收起左栏。变宽时按相反顺序恢复。','panels-top-left')
        for(const k of ['font','mono']){
          const field=el('input','pref-font')
          Object.assign(field,{ariaLabel:labels[k],placeholder:'系统默认',value:p[k],maxLength:100})
          field.setAttribute('list','installed-'+k)
          const list=id('datalist','installed-'+k)
          field.onfocus=async()=>{
            if(list.children.length)return
            try{
              const names=new Set((await window.queryLocalFonts()).map(f=>f.family))
              list.replaceChildren(...[...names].sort().map(name=>new Option(name,name)))
            }catch{list.append(...['Microsoft YaHei UI','Segoe UI','Consolas','Cascadia Mono'].map(x=>new Option(x,x)))}
          }
          field.onchange=()=>set(k,field.value.trim())
          item('type',labels[k],'输入本机字体名称，留空恢复默认。',field).append(list)
        }
        number('size',12,24);number('codeSize',11,22)
        for(const k of ['motion','recent']){
          const item=features.catalog.find(x=>x.id===k)
          switched(item.name,k,features.enabled(k),on=>{features.set(k,on);applyFeatures();draw(true)})
        }
        preview(active());break
      case 'interaction':
        choice('wheel','模型、思考强度和助手滑块。','mouse')
        for(const {id,name} of features.pickerSettings){
          const select=formSelect(name+'滑块显示数量',features.pickerCounts.map(n=>[n,n+' 个']),features.pickerRows(id))
          select.onchange=()=>features.setPickerRows(id,Number(select.value))
          item('sliders-horizontal',name+'滑块显示数量','',select)
        }
        for(const k of ['attachments','contextRing','runStatus']){
          const x=features.catalog.find(v=>v.id===k)
          switched(x.name,k,features.enabled(k),on=>{
            if(k==='attachments'&&!on&&(files.length||personal.hasFiles())){flash='请先移除或发送各模式的待发附件';draw(true);return}
            features.set(k,on);applyFeatures();draw(true)
          })
        }
        attachmentDrawer(view)
        concurrency();break
      case 'alerts':remindersUI.render(view);break
      case 'keys':refreshKeys=keySettings(p);break
      case 'services':
        jump('key-round','模型服务','提供商、密钥、接口与模型管理',manageProviders)
        jump('chart-no-axes-combined','使用统计','用量趋势、请求与预估费用',insights.dashboard,true)
        break
      case 'extensions':
        launch('extensions','sliders-horizontal','扩展使用范围','按模式、助手或项目和会话启停')
        jump('puzzle','插件市场','安装、更新与管理插件',pluginStore.open)
        launch('mcp','blocks','MCP','管理当前打开的'+modes[chat.mode][0]+'会话');launch('skills','sparkles','Skills','管理当前打开的'+modes[chat.mode][0]+'会话');break
      case 'tasks':
        launch('tasks','workflow','工作流与定时任务')
        jump('list-checks','运行中心','后台任务与等待授权',navigation.tasks,true)
        {
          const link=button('activity','同时运行的会话上限',()=>{
            category='interaction';flash='';draw()
            const row=by('pref-concurrency')
            row?.scrollIntoView({block:'center'})
            row?.querySelector('button')?.focus({preventScroll:true})
          })
          link.className='item jump'
          link.id='pref-concurrency-link'
          link.append(icon('chevron-right'))
          view.append(link)
        }
        break
      case 'storage':
        jump('folder-kanban',chat.mode?'项目与会话管理':'会话管理','当前工作区的会话和归档',projectSettings)
        jump('trash-2','回收站','还原、永久删除和自动清理',trashSettings)
        jump('hard-drive','存储空间','会话、检查点、恢复点与缓存',storageReport,true)
        jump('bookmark','我的收藏','跨会话查找与引用',personal.favorites,true);break
      case 'backup':
        jump('settings-2','软件配置备份','配置、提供商与 API 密钥',configBackup)
        jump('archive','聊天记录备份','按模式、助手或会话导入导出',chatBackup)
        launch('sync','folder-sync','同步偏好','同步目录与差异预览');break
      case 'account':
        jump('user-round','本地账户',info.user,manageAccount)
        if(info.portable)jump('hard-drive','U 盘便携版','存储位置、修改密码和安全退出',managePortable)
        jump('download','检查更新',updateSummary(),manageUpdates);break
      case 'model':modelPage(p);break
      case 'send':
        choice('send','空闲时发送消息，Shift + Enter 换行。','corner-down-left')
        choice('during','Ctrl + Enter 临时'+(p.during==='followUp'?'追加指令':'排队发送')+'，不改变默认行为。','list-plus')
        toggle('predict','将近期对话发给预测模型，可能额外计费。Tab 填入，Esc 忽略。','sparkles')
        if(p.predict){
          const issue=snapshot.predictionIssues?.[scope]
          pick('prediction','跟随当前模型',models,m=>set('prediction',m),issue?'预测已暂停，请检查模型服务或另选模型。':'仅对本模式生效。指定模型不可用时暂停预测。')
          if(issue==='changed')item('shield','提供商地址或协议已变更','确认后，近期对话将发送到当前配置的服务。',button('check','确认使用新配置',()=>set('prediction',p.prediction)))
        }
        toggle('restore','关闭后清除本模式已保存的文字和附件核对信息，保留当前窗口草稿。临时图片不保存。','history');break
      case 'read':
        choice('density','','text')
        choice('width','消息与输入框对齐。','columns-2')
        choice('follow','上翻时暂停。手动恢复需点击继续跟随，手动滚动只跳转一次。','arrow-down')
        choice('reasoning')
        choice('log')
        toggle('foldTools')
        choice('statsView','点击统计可查看详情。','chart-column')
        if(p.statsView==='custom'){
          choice('statsWhen')
          for(const k of ["statModel","statProvider","statEffort","statDuration","statFirst","speed","tokens","statIO","statCache","cost","statTime","statRetries"])toggle(k)
        }else if(p.statsView==='hover')for(const k of ['tokens','speed','cost'])toggle(k)
        preview(p);break
      case 'code':
        choice('codeTheme')
        toggle('syntax')
        for(const k of ['lineNumbers','codeWrap'])choice(k)
        toggle('codeFold','长代码显示部分内容，复制和下载保留全文。')
        preview(p);break
      case 'context':
        choice('continuation','临时服务故障时在当前会话尝试一次。主动停止、授权变化或执行结果不明时保留手动继续。','history')
        pick('summaryModel','跟随当前会话模型',models,m=>set('summaryModel',m),
          p.summaryModel&&!models.some(m=>modeSettings.key(m)===modeSettings.key(p.summaryModel))?
            modelName(p.summaryModel)+'，请重新选择。':'手动与自动压缩共用。所选模型会收到待压缩的会话内容，可能产生费用。')
        choice('compression','仅影响本模式后续请求。用量详情中可立即压缩，或输入 /compact 并附上保留重点。')
        if(p.compression==='threshold')number('threshold',30,95)
        if(p.compression==='inherit')insights.policyDrawer(view,scope)
        else windowControls.drawer(view,scope)
        break
      case 'prompt':
        jump('square-pen','提示词模板与自定义指令','管理通用与本模式模板、变量和快捷键',back=>slashMenu.library(scope,'',back),true)
        jump('scroll-text','系统提示词','编辑聊天、查阅和编程的独立提示词',()=>manageSystemPrompts(scope))
        if(scope===0)jump('users','助手管理','新建、分组、置顶或调整顺序',()=>manageAssistants(()=>settings()))
        if(scope===0)jump('messages-square','会话管理','助手会话与归档',()=>manageLibrary('chat'))
        break
      case 'library':
        choice('memoryWrite',
          '从自己的发言中提取偏好，默认限当前助手或项目。新记忆按需发给对话模型，可从消息下方撤销。','brain')
        choice('retrieval','智能检索会把相关文档片段发送给当前模型。可在加号菜单中调整本会话使用的库。','library')
        launch('notes','brain','记忆管理','搜索所有范围的记忆、批量调整标签和调用方式')
        launch('memory','library','知识库与会话资料','管理当前打开的'+modes[chat.mode][0]+'会话关联的资料')
        break
      case 'web':
        choice('webPolicy','影响对话的搜索工具。限定资料时不搜索，每次发送关键词前确认。','search')
        if(prefs().webPolicy!=='off'){
          choice('webPrimary','Bing 无需配置。自定义接口沿用当前助手或模式的工作工具设置。','globe')
          toggle('webFallback','主来源不可用时，询问是否改用另一来源。','repeat')
        }
        if(scope===2){
          choice('fileLink','Ctrl + 单击临时反转，只读时使用内置预览。','file-code-2')
          choice('externalEditor','找不到时使用内置预览。','pencil')
        }
        choice('link','Ctrl + 单击临时反转打开方式。','external-link')
        jump('globe','内置浏览器','身份与网页任务的独立授权',()=>manageBrowserSettings(false,scope))
        jump('search','搜索接口与网页读取',scope?modes[scope][0]+'模式':'聊天模式 · '+assistantTitle(chat.mode===0?chat.assistantId:''),back=>studio.open('web',scope,back),true);break
      case 'tools':
        if(scope===1)choice('observation','仅用于查阅模式的「仅观察一次窗口」。每次手动选窗，不授予键鼠操作权限。','app-window')
        choice('resourcePolicy','仅自动使用已确认的纯说明技能及无参数本地只读工具。外部服务仍需申请。','blocks')
        if(scope===chat.mode)launch('extensions','sliders-horizontal','扩展使用范围','当前会话 · '+modes[chat.mode][0])
        if(scope===chat.mode){launch('mcp','blocks','MCP');launch('skills','sparkles','Skills')}
        else item('blocks','扩展使用范围','请在对应模式打开会话，再调整项目、助手和会话的启停设置。')
        jump('puzzle','插件市场','与通用设置共用。管理电脑操作、FreeFall 等插件。',pluginStore.open)
        break
    }
  }
  function preview(p){
    const n=el('div','previewText','预览 · 这段文字展示当前的字号和行距。')
    const sample=el('code','')
    sample.append(el('span','hljs-keyword','const'),' total = items.length ',el('span','hljs-comment','// 数量'))
    n.classList.toggle('syntax',p.syntax)
    n.append(el('br',''),sample)
    n.dataset.codeTheme=p.codeTheme
    n.style.fontFamily='var(--text-face,inherit)';n.style.fontSize='var(--message-font-size)'
    n.style.lineHeight=({compact:1.35,standard:1.5,relaxed:1.8})[p.density]
    view.append(n)
  }
  function concurrency(){
    const c=segments(Object.fromEntries([1,2,3,4,5,6].map(n=>[String(n),String(n)])),String(navigation.state.limit),n=>call('setConcurrency',Number(n)).catch(fail))
    item('activity','同时运行的会话上限','',c).id='pref-concurrency'
  }
  function draw(keep=false){
    if(!view)return
    const scroll=keep?view.scrollTop:0,opened=keep?[...view.querySelectorAll('.fold-region:not([inert])')].map(x=>x.id):[]
    const dark=document.body.classList.contains('dark')
    const light=by('pref-theme')
    light.replaceChildren(icon(dark?'sun':'moon'));light.ariaLabel=light.dataset.tip=dark?'切换为浅色':'切换为深色'
    const pages=scope<0?groups:modesList,rail=by('prefrail')
    const go=k=>{category=k;flash='';draw()}
    rail.replaceChildren()
    for(const [k,ic,title] of pages){
      if(['services','storage','context'].includes(k))rail.append(el('div','separator'))
      const b=button(ic,title,()=>go(k))
      if(category===k)b.ariaCurrent='page'
      rail.append(b)
    }
    const select=formSelect('设置分类',pages.map(([k,,t])=>[k,t]),category)
    select.onchange=()=>go(select.value);by('smallnav').replaceChildren(select)
    if(keep&&category==='keys'&&refreshKeys)refreshKeys(prefs())
    else{
      refreshKeys=null
      view.replaceChildren()
      page(prefs())
    }
    for(const k of opened){
      const node=by(k)
      if(node){node.inert=false;view.querySelector('[aria-controls="'+k+'"]')?.setAttribute('aria-expanded','true')}
    }
    view.scrollTop=scroll
    const actions=[]
    if(undo&&undo.scope===scope)actions.push(button('undo-2','撤销',()=>save(scope,undo.patch,false,undo.expected)))
    if(scope>=0)actions.push(button('copy','从其他模式复制',()=>transfer(false)))
    actions.push(button('rotate-ccw','恢复默认',()=>transfer(true)))
    foot(...actions)
    if(!keep)revealCategory()
  }
  function transfer(reset){
    const target=scope
    let source=(target+1)%3
    const d=insights.dialog(reset?'恢复默认':'从其他模式复制','pref-transfer')
    const list=el('section','pref-patch'),apply=button('check','应用所选设置',async()=>{
      if(scope!==target||snapshot.revision!==rev){d.close();flash='设置已更新，请重新核对';draw();return}
      const patch=Object.fromEntries([...list.querySelectorAll('input:checked[data-key]')].map(c=>[c.dataset.key,next[c.dataset.key]]))
      apply.disabled=true
      const ok=await save(target,patch,true,current)
      d.close()
      if(!ok&&view)draw(true)
    })
    const rev=snapshot.revision,current=target<0?{...common(),...extraPrefs()}:prefs()
    let next
    apply.className='primary'
    const namesByKey={...labels,attachmentMB:'附件大小限制',concurrency:'同时运行的会话上限'}
    if(target<0)namesByKey.density='界面密度'
    for(const {id,name} of features.deviceOptions)namesByKey[id]=name
    for(const {id,name} of features.pickerSettings)namesByKey[id]=name+'滑块显示数量'
    function fmt(k,v){
      if(k==='quickTools')return modeSettings.quickTools(target,v).map(t=>modeSettings.launcher(t,target)[1]).join('、')
      if(Array.isArray(v))return v.map(modelName).join('、')||'无'
      if(v==null||v==='')return ({font:'系统默认',mono:'系统默认',prediction:'跟随当前模型',summaryModel:'跟随当前会话模型'})[k]||'跟随默认'
      if(typeof v==='object')return modelName(v)
      if(typeof v==='boolean')return v?'开启':'关闭'
      if(k==='theme'&&v==='current')return '沿用当前外观'
      if(fields[k])return optionsFor(k)[v]
      if(k==='attachmentMB')return v+' MB'
      if(k==='modelRows'||k==='assistantRows')return v+' 个'
      return String(v)
    }
    function describe(k){
      if(k==='shortcuts'){
        return Object.keys(shortcuts).filter(id=>binding(id,current.shortcuts)!==binding(id,next.shortcuts))
          .map(id=>shortcuts[id][0]+'　'+(binding(id,current.shortcuts)||'未绑定')+' → '+(binding(id,next.shortcuts)||'未绑定')).join('\n')
      }
      return namesByKey[k]+'　'+fmt(k,current[k])+' → '+fmt(k,next[k])
    }
    function check(parent,text,fn){
      const label=el('label',''),c=el('input','')
      c.type='checkbox';c.checked=true;c.onchange=()=>fn(c.checked)
      label.append(c,el('span','',text));parent.append(label);return c
    }
    function render(){
      const plan=target<0?{next:{...modeSettings.defaults(-1),...extraPrefs(true)},skipped:[]}:
        modeSettings.compatible(reset?modeSettings.defaults(target):profile(source),current,target,models,reset?target:source)
      next=plan.next
      if(!reset&&snapshot.predictionIssues?.[source]){
        next.prediction=current.prediction
        next.predict=current.predict
        plan.skipped.push('预测模型需重新确认')
      }
      list.replaceChildren()
      if(plan.skipped.length)list.append(el('p','','已跳过 '+plan.skipped.join('、')))
      const sync=()=>{
        for(const parent of list.querySelectorAll('details,.pref-patch')){
          const group=parent.querySelector('summary input')
          if(group)mark(group,parent)
        }
        mark(master,list);apply.disabled=!list.querySelector('input[data-key]:checked')
      }
      function mark(box,parent){
        const total=parent.querySelectorAll('input[data-key]').length,n=parent.querySelectorAll('input[data-key]:checked').length
        box.checked=n===total&&n>0;box.indeterminate=n>0&&n<total
      }
      const choose=(parent,on)=>{for(const box of parent.querySelectorAll('input[data-key]'))box.checked=on;sync()}
      const master=check(list,'全选变更项',on=>choose(list,on))
      for(const [,,label,keys] of target<0?[[0,0,'通用偏好',Object.keys(next).join(' ')]]:modesList){
        const diff=keys?.split(' ').filter(k=>k==='shortcuts'?describe(k):JSON.stringify(current[k])!==JSON.stringify(next[k]))
        if(!diff?.length)continue
        const details=el('details',''),title=el('summary','')
        check(title,label+' · '+diff.length,on=>choose(details,on))
        details.append(title);details.open=true
        for(const k of diff)check(details,describe(k),sync).dataset.key=k
        list.append(details)
      }
      if(!list.querySelector('details'))list.append(el('p','','没有不同的偏好设置。'))
      sync()
    }
    if(!reset){
      const s=formSelect('来源模式',modes.map(([t],i)=>[i,t]).filter(([i])=>i!==target),source)
      s.onchange=()=>{source=+s.value;render()};d.append(s)
    }
    d.append(el('p','','仅修改'+(target<0?'外观与布局、交互与限制、应用快捷键':modes[target][0]+'模式')+'。不包含密钥、授权、会话或资料。'),list)
    const bar=el('footer','');bar.append(button(null,'取消',()=>d.close()),apply);d.append(bar)
    render();d.showModal()
  }
  const shortcuts={new:['新对话','Ctrl+N'],search:['搜索会话','Ctrl+K'],hide:['切换侧栏','Ctrl+B'],settings:['设置','Ctrl+,'],directory:['对话目录','Ctrl+F'],workspace:['工作面板','Ctrl+Shift+B'],summary:['会话摘要','Ctrl+Shift+J'],editor:['大编辑器','Ctrl+Shift+E'],
    model:['切换模型',''],attachments:['添加附件',''],templates:['模板库',''],memory:['记忆与知识库',''],usage:['使用统计',''],
    context:['上下文详情',''],side:['侧边聊天',''],focus:['聚焦输入框',''],
    fileFind:['查找文件内容','Ctrl+F','单文件编辑器'],fileSave:['保存到项目','Ctrl+S','单文件编辑器'],fileFormat:['格式化 JSON','','单文件编辑器']}
  function chord(e){
    if(e.code==='Period'&&e.shiftKey)return [e.ctrlKey&&'Ctrl',e.altKey&&'Alt','Shift','.'].filter(Boolean).join('+')
    const digit=e.code?.match(/^Digit([0-9])$/)?.[1]
    return [e.ctrlKey&&'Ctrl',e.altKey&&'Alt',e.shiftKey&&'Shift',digit||(e.key.length===1?e.key.toUpperCase():e.key)].filter(Boolean).join('+')
  }
  const binding=(id,map)=>(map[id]??shortcuts[id][1]).replace(/Shift\+([!@#$%^&*()])$/,(_,s)=>'Shift+'+'1234567890'['!@#$%^&*()'.indexOf(s)])
  function syncKeyHints(){
    for(const [name,key,title] of [['hide','hide','收起侧栏'],['show','hide','展开侧栏'],
      ['new','new'],['search','search'],['new-collapsed','new','新对话'],['search-collapsed','search','搜索会话']]){
      const b=by(name)
      if(!b)continue
      const active=binding(key,common().shortcuts)
      const badge=b.querySelector('kbd')
      if(badge){
        badge.textContent=active
        badge.hidden=!active
      }else{
        b.ariaLabel=title
        b.dataset.tip=title+(active?' '+active:'')
      }
      if(active)b.setAttribute('aria-keyshortcuts',active.replace('Ctrl','Control'))
      else b.removeAttribute('aria-keyshortcuts')
    }
  }
  const keyScope=id=>shortcuts[id][2]||(id==='directory'?'主会话':'全部模式')
  function occupied(key,except,map=common().shortcuts){
    if(!key)return ''
    if(key==='Ctrl+Shift+.'||key==='Ctrl+Shift+>')return '询问 Pi（浏览器面板）'
    if(['Ctrl+L','Ctrl+W','Ctrl+T','Ctrl+Shift+T','Ctrl+P','Ctrl+=','Ctrl+-'].includes(key))return '浏览器操作（网页标签页）'
    const other=Object.keys(shortcuts).find(id=>id!==except&&binding(id,map)===key&&
      !(id==='directory'&&shortcuts[except]?.[2]||except==='directory'&&shortcuts[id][2]))
    return other?shortcuts[other][0]+'（'+keyScope(other)+'）':''
  }
  function keySettings(p){
    const search=el('input','pref-filter'),notice=el('small','work-muted')
    notice.setAttribute('role','status')
    search.placeholder='搜索快捷键';view.append(search,notice)
    search.oninput=()=>{for(const n of view.querySelectorAll('.item'))n.hidden=!n.textContent.toLowerCase().includes(search.value.toLowerCase())}
    const templates=slashMenu.templates(),bindings=[]
    const templateScope=t=>t.scope==null?'全部模式':modes[t.scope]?.[0]||'当前模式'
    function conflict(key,except){
      const other=occupied(key,except,p.shortcuts)
      if(other)return other
      const t=slashMenu.templates().find(t=>t.shortcut&&'Ctrl+Shift+'+t.shortcut===key)
      return t?'模板 /'+t.id+'（'+templateScope(t)+'）':''
    }
    for(const [k,[name,initial]] of Object.entries(shortcuts)){
      let current=binding(k,p.shortcuts)||'未绑定'
      const b=button('keyboard',current,()=>{b.lastChild.textContent='请按组合键';notice.textContent='按退格键清除，Esc 取消'})
      b.dataset.binding=k
      bindings.push(()=>{
        const key=binding(k,p.shortcuts)||'未绑定'
        if(current!==key)b.lastChild.textContent=current=key
        const overlap=conflict(key,k)
        if(overlap)notice.textContent=name+' 与 '+overlap+' 冲突，请调整绑定'
      })
      b.onblur=()=>{b.lastChild.textContent=current}
      const assign=key=>{
        const other=conflict(key,k)
        b.lastChild.textContent=current
        if(other){notice.textContent='已用于'+other;return}
        set('shortcuts',{...p.shortcuts,[k]:key})
      }
      b.onkeydown=e=>{
        if(e.key==='Tab'||e.isComposing)return
        e.preventDefault();e.stopPropagation()
        if(e.key==='Escape'){b.lastChild.textContent=current;notice.textContent='';return}
        if(e.key==='Delete'||e.key==='Backspace')return assign('')
        if(['Control','Alt','Shift','Meta'].includes(e.key))return
        if(e.key==='Enter'){notice.textContent='Enter 组合键由各模式的输入与发送管理';return}
        if(e.metaKey||!e.ctrlKey&&!e.altKey){notice.textContent='请同时按下 Ctrl 或 Alt';return}
        const key=chord(e)
        if(['Ctrl+C','Ctrl+V','Ctrl+X','Ctrl+A','Ctrl+Z','Ctrl+Y','Ctrl+Shift+Z'].includes(key)){notice.textContent='已用于文本编辑（全部输入框）';return}
        assign(key)
      }
      item('keyboard',name,keyScope(k),b).append(iconButton('x','清除绑定',()=>assign('')),iconButton('rotate-ccw','恢复默认',()=>assign(initial)))
    }
    const reset=button('rotate-ccw','恢复全部应用快捷键',()=>set('shortcuts',{}))
    reset.className='reset-keys'
    view.append(reset)
    for(const t of templates){
      const select=formSelect('模板 /'+t.id,[['','未绑定'],...Array.from({length:9},(_,i)=>[String(i+1),'Ctrl+Shift+'+(i+1)])],t.shortcut||'')
      select.onchange=()=>{
        try{slashMenu.bindKey(t,select.value);notice.textContent='已保存'}
        catch(e){select.value=t.shortcut||'';notice.textContent=e.message}
      }
      item('scroll-text','模板 /'+t.id,templateScope(t),select)
    }
    function refresh(next){
      p=next
      notice.textContent=''
      for(const sync of bindings)sync()
      search.oninput()
    }
    refresh(p)
    return refresh
  }
  function key(e){
    if(e.defaultPrevented||e.isComposing||e.metaKey||!ready)return
    const target=e.target?.closest?.('.single-editor')
    const combo=chord(e),map=common().shortcuts
    const id=Object.keys(shortcuts).find(k=>binding(k,map)===combo&&(!shortcuts[k][2]||target)&&!(k==='directory'&&target))
    if(!id)return
    e.preventDefault()
    if(e.repeat)return
    if(shortcuts[id][2])return target?.editorAction?.(id)
    if(id==='directory')return navigation.directory()
    if(id==='settings')return settings()
    if(id==='editor')return editor()
    if(id==='focus')return input.focus()
    if(id==='side')return piWorkspace.side('')
    if(id==='context')return piWorkspace.context()
    if(id==='usage')return insights.dashboard()
    if(id==='templates')return slashMenu.library()
    if(id==='memory')return studio.open('memory')
    if(id==='attachments')return !by('add').hidden&&by('add').click()
    by(({workspace:'web-toggle',summary:'summary-toggle'})[id]||id)?.click()
  }
  function editor(){
    if(!chat||!ready||submitting||by('draft-dialog'))return
    const d=insights.dialog('编辑消息','large-draft'),q=el('input','pref-filter'),count=el('small','')
    d.id='draft-dialog'
    const area=by('input-area'),tray=by('attachments'),parent=area.parentNode
    const start=input.selectionStart,end=input.selectionEnd
    const manage=button('paperclip','管理附件',()=>attachmentUI.manage())
    const add=button('plus','添加附件',()=>attachmentUI.native(false))
    const updateCount=()=>{
      count.textContent=Array.from(input.value).length+' 字 · '+input.value.split('\n').length+' 行'
      manage.hidden=!files.length
      manage.lastChild.textContent='附件 '+files.length
    }
    q.placeholder='查找文字';q.ariaLabel=q.placeholder
    q.onkeydown=e=>{
      if(e.key!=='Enter'||e.isComposing||!q.value)return
      e.preventDefault()
      let pos=input.value.indexOf(q.value,input.selectionEnd)
      if(pos<0)pos=input.value.indexOf(q.value)
      if(pos>=0){input.focus();input.setSelectionRange(pos,pos+q.value.length)
        const r=getSelection()
        if(r.rangeCount)input.scrollTop+=r.getRangeAt(0).getBoundingClientRect().top-input.getBoundingClientRect().top-input.clientHeight/2
      }else count.textContent='未找到匹配文字'
    }
    d.onkeydown=e=>{
      if(e.ctrlKey&&e.key.toLowerCase()==='f'){e.preventDefault();q.select();q.focus()}
    }
    const bar=el('footer','')
    add.hidden=!features.enabled('attachments')
    bar.append(count,add,manage,button('minimize-2','收起',()=>d.close()))
    d.append(q)
    // Keep the same editable nodes, native undo stack and inline references.
    d.moveBefore(tray,null);d.moveBefore(area,null);d.append(bar)
    const observer=new MutationObserver(updateCount)
    for(const n of [tray,plainInput,refInput])observer.observe(n,{childList:true,subtree:true})
    area.addEventListener('input',updateCount)
    updateCount();d.showModal();input.focus();input.setSelectionRange(start,end)
    d.addEventListener('beforetoggle',e=>{
      if(e.newState!=='closed')return
      observer.disconnect();area.removeEventListener('input',updateCount)
      const a=input.selectionStart,b=input.selectionEnd
      parent.moveBefore(tray,by('slash-tags'));parent.moveBefore(area,by('tools'))
      area.style.removeProperty('--input-height')
      d.removeAttribute('id')
      requestAnimationFrame(()=>{if(!$('dialog[open]')){input.focus();input.setSelectionRange(a,b)}})
    })
  }
  function link(url,e){
    let action=active().link
    const open=()=>window.piWorkspace.url(url)
    if(action==='ask'){
      const d=insights.dialog('打开网页','pref-transfer')
      d.append(el('p','',url),button('globe','内置浏览器',()=>{d.close();open()}),button('external-link','系统浏览器',()=>{d.close();call('link',url)}))
      return d.showModal()
    }
    return (action==='browser')!==e.ctrlKey?open():call('link',url)
  }
  return {open,close,load,common,occupied,active,restoreFor:i=>profile(i).restore,feature,visible,chatModels,key,link,editor,save,labels,titles}
})()
