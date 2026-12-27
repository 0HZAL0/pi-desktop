// App settings are available before the first browser tab is created.
async function manageBrowserSettings(fromTools=false,identityMode=chat?.mode){
  const direct=fromTools===true
  const titles={权限:'站点与自定义权限',身份:'身份与网站数据',偏好:'网页任务',录像:'录像与存储',浏览与下载:'浏览与下载'}
  const call=(op,extra={})=>window.pi.call('browser',{op,identityMode,...extra})
  let revision=0
  async function open(key='',direction=0){
    const token=++revision,previous=by('list').firstElementChild
    const initial=direct&&!modal.open&&!key
    let r,a
    try{[r,a]=await Promise.all([call('preferences'),key==='权限'?call('access',{cmd:'list'}):null])}catch(e){note(providerError(e));return}
    if(token!==revision||(!initial&&(!modal.open||previous!==by('list').firstElementChild))||initial&&modal.open)return
    const {settings:s,models,types,current:t={}}=r
    const origin=/^https?:/.test(t.url)?t.url:''
    const identities=s.people.map(x=>[x.id,x.name])
    const resize=motion.measure(modal),title=titles[key]||'内置浏览器'
    const root=initial?el('div','provider-panel'):providerPanel(title,key?()=>open('',-1):direct?()=>modal.close():settings)
    root.classList.add('cu-settings','browser-preferences')
    root.dataset.page=key
    const status=el('small','provider-status')
    status.setAttribute('role','status')
    async function save(fn){
      if(root.inert||!root.isConnected)return
      status.textContent=''
      root.inert=true
      try{await fn()}catch(e){
        if(root.isConnected){status.textContent=providerError(e);status.scrollIntoView({block:'nearest'})}
      }finally{root.inert=false}
    }
    const manage=(cmd,x={})=>call('people',{cmd,...x})
    const setting=(key,value)=>manage('setting',{key,value})
    function add(parent,tag,text){
      const item=el(tag,'',text);parent.append(item);return item
    }
    function group(label){
      const section=add(root,'section');add(section,'h3',label);return section
    }
    function action(parent,label,fn){
      const b=button(null,label,()=>save(fn));parent.append(b);return b
    }
    function input(parent,placeholder,value=''){
      const n=add(parent,'input');n.placeholder=n.ariaLabel=placeholder;n.value=value
      return n
    }
    function select(parent,label,options,value,fn){
      const row=add(parent,'label',label),n=add(row,'select')
      for(const [id,title] of options)add(n,'option',title).value=id
      if(value!=null)n.value=value
      if(fn)n.onchange=()=>save(async()=>{
        try{await fn(n.value);value=n.value}catch(e){n.value=value;throw e}
      })
      return n
    }
    function toggle(parent,label,name,op){
      const b=providerSwitch(label,!!s[name],value=>save(async()=>{
        await (op?call(op,{value}):setting(name,value))
        b.ariaChecked=String(value)
      }))
      parent.append(b)
    }
    if(!key){
      toggle(root,'允许模型使用内置浏览器','enabled','enabled')
      add(root,'h3','浏览器权限')
      const hints={
        read:'只允许模型浏览、读取和截图。站点的允许规则也不能开启网页操作。',
        ask:'允许浏览。首次操作、下载或使用其他能力时按站点询问。',
        auto:'允许浏览、点击、填写和键盘操作。下载、内网与开发诊断等仍需授权。',
        full:'自动操作、下载、导出资源和执行开发诊断。内网、上传、外部浏览器与网页工具仍受单独保护。',
        custom:'使用逐项设置的权限。可在「站点与自定义权限」中调整。'
      }
      const hint=el('small','',hints[s.preset])
      const levels=segments({read:'仅浏览',ask:'询问授权',auto:'自动操作',full:'完全访问',custom:'自定义'},s.preset,value=>save(async()=>{
        try{
          if(value==='custom')return await open('权限',1)
          if(value===s.preset)return
          if(value==='full'&&!await ask('browserFull','本窗口的普通聊天和编程模式'))return
          if(!root.isConnected||!modal.open)return
          await call('access',{cmd:'preset',value})
          s.preset=value
          hint.textContent=hints[value]
        }finally{levels.setValue(s.preset)}
      }))
      root.append(levels,hint)
      add(root,'small','当前窗口的普通聊天和编程模式共用。独立于电脑操作和项目权限。切换档位会清除临时授权，保留站点规则。')
      toggle(root,'接管提示音','sound','sound')
      for(const [page,glyph] of Object.entries({权限:'shield-check',身份:'user-round',偏好:'list-checks',浏览与下载:'download',录像:'video'})){
        const link=button(glyph,titles[page],()=>open(page,1))
        link.dataset.section=page
        link.append(icon('chevron-right'))
        root.append(link)
      }
    }
    if(key==='偏好'){
      const g=group('执行策略')
      select(g,'网页任务',[['auto','自动选择'],['direct','主模型执行'],['agent','独立智能体']],s.strategy,v=>setting('strategy',v))
      select(g,'完成后',[['notify','仅通知'],['continue','原聊天空闲时汇总']],s.delivery,v=>setting('delivery',v))
      select(g,'重启后',[['ask','手动恢复'],['safe','原聊天恢复只读临时任务']],s.recovery,v=>setting('recovery',v))
      for(const [name,label] of [['model','浏览器模型'],['vision','视觉模型'],['fallback','备用模型']])
        select(g,label,[['',name==='fallback'?'不启用':'跟随主模型'],...models.filter(x=>name!=='vision'||x.vision).map(x=>[x.key,x.key])],s[name],value=>name==='fallback'?setting(name,value):call('configure',{key:name,value}))
      const b=group('预算与超时')
      for(const [name,label] of Object.entries({steps:'最大步骤',minutes:'运行分钟',requests:'模型请求次数',limit:'并行任务',timeout:'请求超时（秒）'})){
        const n=input(add(b,'label',label),label,s[name]);n.type='number';n.onchange=()=>save(async()=>{await setting(name,Number(n.value));await open(key)})
      }
    }
    if(key==='浏览与下载'){
      const c=group('浏览体验')
      select(c,'搜索引擎',[['bing','必应'],['google','Google'],['baidu','百度']],s.engine,value=>call('configure',{key:'engine',value}))
      toggle(c,'启动恢复标签','startup');toggle(c,'显示收藏栏','bar');toggle(c,'下载时另存为','saveAs')
      add(c,'p',s.directory||'使用系统下载目录')
      action(c,'更改下载目录',async()=>{await call('directory');await open(key)})
      add(c,'p','仅在手动浏览时询问位置、摄像头、麦克风和通知权限。')
    }
    if(key==='录像'){
      const g=group('录制与存储')
      toggle(g,'加密保存到本机','keepFilm')
      for(const [k,label] of [['disk','磁盘上限 MB'],['days','保留天数'],['fps','每秒采样帧数']]){
        const n=input(add(g,'label',label),label,s[k]);n.type='number';n.onchange=()=>save(async()=>{await setting(k,+n.value);await open(key)})
      }
      select(g,'内存上限 MB',[4,8,16,32,64].map(x=>[x,x]),s.retention,value=>call('configure',{key:'retention',value}))
    }
    if(key==='身份'){
      const g=group('浏览器身份'),name=input(g,'新身份名称')
      const choices=[['shared','共享默认身份'],['isolated','会话独立身份']]
      select(g,(modes[identityMode]?.[0]||'本模式')+'新标签',choices,s.modeIdentity,value=>call('set-identity',{key:'mode',value}))
      if(identityMode===chat?.mode)select(g,'本会话新标签',[['inherit','跟随模式'],...choices,...identities],s.chatIdentity,value=>call('set-identity',{key:'chat',value}))
      add(g,'small','只影响之后新开的标签。临时标签不随启动恢复，手动浏览不会授权模型。')
      action(g,'创建',async()=>{await manage('add',{name:name.value});await open(key)})
      action(g,'临时浏览',()=>{modal.close();return call('new',{persistent:false})})
      for(const p of s.people){
        const row=group(p.name+(p.id===s.primary?' · 默认':'')+(p.id===t.profile?' · 当前':''))
        row.style.borderLeft='3px solid '+p.color
        const update=async(cmd,x)=>{await manage(cmd,{person:p.id,...x});await open(key)}
        const label=input(row,'身份名',p.name),color=input(row,'颜色',p.color);color.type='color'
        color.onchange=()=>save(()=>update('color',{value:color.value}))
        action(row,'重命名',()=>update('rename',{name:label.value}))
        action(row,'打开',()=>{modal.close();return call('identity',{person:p.id})})
        action(row,'设为默认',()=>update('default'))
        action(row,p.allowed?'禁止模型使用':'允许模型使用',()=>update('allow'))
        action(row,'撤销聊天授权',()=>update('revoke'))
        action(row,'查看 Cookie 站点',async()=>add(row,'p',(await manage('cookies',{person:p.id}))?.join(' · ')||'无'))
        const range=select(row,'历史范围',[[0,'全部'],[1,'一小时'],[24,'一天'],[168,'一周']])
        for(const [kind,text] of [['cache','缓存'],['cookies','网站数据'],['history','历史']])
          action(row,'清除'+text,()=>update('clean',{kind,since:+range.value?Date.now()-3600000*range.value:0}))
        action(row,'删除身份',()=>update('delete'))
      }
      if(origin)select(g,origin,[['','临时'],...identities],s.sites[origin]||'',person=>manage('site',{url:origin,person}))
    }
    if(key==='权限'){
      const values=[['allow','允许'],['ask','询问'],['deny','拒绝']]
      const access=(cmd,x)=>call('access',{cmd,...x})
      const g=group('默认权限')
      for(const [type,label] of Object.entries(types))select(g,label,values,s.defaults[type]||(type==='read'?'allow':'ask'),async value=>{await access('default',{type,value});await open(key)})
      add(g,'p','逐项修改后切换为自定义。站点规则优先，切换预设不会删除站点规则。')
      const edit=group('添加站点规则'),url=input(edit,'完整网址，含端口',origin)
      const who=select(edit,'身份',[['','全部身份'],['private','临时'],...identities]),type=select(edit,'能力',Object.entries(types)),value=select(edit,'权限',values,'ask')
      const duration=select(edit,'有效期',[[0,'长期'],[1,'一小时'],[24,'一天']])
      action(edit,'保存规则',async()=>{await access('rule',{url:url.value,type:type.value,profile:who.value,value:value.value,until:+duration.value?Date.now()+3600000*duration.value:0});await open(key)})
      const list=group('站点规则与当前授权')
      if(!Object.keys(s.rules).length&&!a.grants.length)add(list,'p','暂无站点规则或临时授权')
      for(const [k,v] of Object.entries(s.rules))action(list,k+' · '+values.find(x=>x[0]===v)?.[1]+' ×',async()=>{await access('remove',{key:k});await open(key)})
      for(const k of a?.grants||[])action(list,k+' · 撤销',async()=>{await access('revoke',{key:k});await open(key)})
      action(list,'重置全部规则',async()=>{await access('reset');await open(key)})
      const log=group('最近授权')
      if(!a.audit.length)add(log,'p','暂无授权记录')
      for(const x of a.audit.slice(0,30))add(log,'p',new Date(x.time).toLocaleString()+' · '+x.key)
    }
    root.append(status)
    if(initial){
      delete modal.dataset.fromComposer
      dialog(title,[list=>list.append(root)])
    }else{
      resize()
      if(direction)motion.page(direction)
    }
  }
  await open('',1)
}
