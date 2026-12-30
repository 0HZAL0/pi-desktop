const studio=(()=>{
  const pages={web:'联网',mcp:'MCP',skills:'Skills'}
  const row=(...nodes)=>{const r=el('div','studio-row');r.append(...nodes);return r}
  function field(label,value='',type='text'){
    const n=el(type==='area'?'textarea':'input','')
    n.ariaLabel=n.placeholder=label
    if(type==='area')n.rows=4
    else n.type=type
    n.value=value
    return n
  }
  function open(first,webMode,back){
    if(!ready)return
    const scoped=first==='web'&&webMode!==undefined&&webMode!==chat.mode
    const d=insights.dialog(scoped?'搜索接口与网页读取':'工作工具','usage-dialog studio',back)
    const id=chat.id,body=el('section','usage-report studio-body'),err=el('small','studio-error')
    const api=(method,arg={})=>call(method,{...arg,id})
    let tab,serial=0,visit=0
    const order=Object.keys(pages)
    function insert(text){
      if(!d.open||chat.id!==id)throw Error('会话已切换')
      input.value+=(input.value?'\n\n':'')+text
      input.dispatchEvent(new Event('input'));d.close();input.focus()
    }
    let guard
    const leave=async fn=>{
      if(guard?.dirty()&&!await ask('discardTool','未保存的字段将被清除'))return false
      guard=null
      fn()
      return true
    }
    const switchTab=async key=>{
      if(!await leave(()=>draw(key,++visit)))tabs.setValue(tab)
    }
    d.querySelector('header [aria-label=关闭]').onclick=()=>d.requestClose()
    const go=d.querySelector('.settings-back')
    if(go)go.onclick=()=>leave(()=>d.close('settings'))
    d.oncancel=e=>{if(guard?.dirty()){e.preventDefault();leave(()=>d.close())}}
    const tabs=segments(pages,pages[first]?first:'web',switchTab)
    if(!scoped)d.append(tabs)
    d.append(body,err)
    body.setAttribute('aria-live','polite')
    body.textContent='正在载入…'
    d.showModal()
    switchTab(pages[first]?first:'web')
    async function draw(key,owner){
      if(!d.open)return
      d.querySelector('#popconfirm:popover-open')?.hidePopover()
      const version=++serial
      const current=()=>version===serial&&d.open
      d.querySelector('header .studio-pin')?.remove()
      if(!scoped){
        const pin=el('span','studio-pin')
        pin.append(toolPins.configure('composer',key))
        d.querySelector('header').append(pin)
      }
      const panel=el('div','studio-stack')
      panel.dataset.page=key
      const direction=tab?Math.sign(order.indexOf(key)-order.indexOf(tab)):0
      // A workflow can finish after its progress view has refreshed. Accept that
      // refresh during this visit only. Only the newest draw may replace the DOM.
      const active=()=>owner===visit&&d.open
      const refresh=()=>{if(active())return draw(key,owner)}
      const report=e=>{if(active())err.textContent=providerError(e)}
      body.inert=true
      body.ariaBusy='true'
      body.firstElementChild?.getAnimations().forEach(a=>a.cancel())
      try{
        await prepare()
      }catch(e){
        if(!current())return
        panel.replaceChildren(el('small','studio-error',providerError(e)),button('refresh-cw','重新加载',refresh))
      }
      if(!current())return
      await motion.swapPage(d,body,panel,direction,current,()=>{
        tab=key
        body.inert=false
        body.ariaBusy='false'
        err.textContent=''
      })
      async function prepare(){
        function btn(glyph,title,fn,cls=''){
          const b=button(glyph,title,async()=>{
            b.disabled=true;err.textContent=''
            try{await fn()}catch(e){report(e)}finally{b.disabled=false}
          })
          b.className=cls
          if(!title)b.ariaLabel='移除'
          return b
        }
        const hint=t=>el('small','',t)
        const area=(title,...nodes)=>{const a=el('section','studio-stack studio-item');a.append(el('strong','',title),...nodes);panel.append(a);return a}
        const action=(op,arg)=>api('resources',{op,key,...arg,...(scoped?{webMode}:{})})
        const programField=input=>row(input,btn('folder-open','选择程序',async()=>{
          const file=await action('chooseProgram')
          if(file&&current()&&input.isConnected&&chat.id===id){
            input.value=file
            input.dispatchEvent(new Event('input',{bubbles:true}))
          }
        }))
        const update=async(op,arg)=>{await action(op,arg);await refresh()}
        const toggle=(label,on,fn)=>providerSwitch(label,on,async v=>{try{await fn(v)}catch(e){report(e)}})
        let config
        const results=el('div','studio-stack')
        async function remote(op,url,arg={}){
          if(!await ask('remote',[url,arg.q,arg.tool,arg.args].filter(Boolean).join(' · ')))return
          results.replaceChildren(hint('正在请求…'))
          try{
            const data=await action(op,{url,...arg})
            results.replaceChildren()
            if(!data.length)results.append(hint('没有结果'))
            for(const item of data){
              const box=el('section','studio-stack studio-item')
              box.append(el('strong','',item.title),hint(item.source||url),el('pre','',item.body))
              if(item.tool){
                const service=config.mcp.find(t=>t.id===arg.server||t.url===url)
                box.append(toggle('允许调用此工具',service?.allowed?.includes(item.tool)||false,value=>update('permission',{server:service.id,url:service.url,tool:item.tool,value})))
                const params=field('JSON 参数','{}','area')
                box.append(params,row(btn('play','调用工具',()=>remote('tools',url,{server:service.id,tool:item.tool,args:params.value}))))
              }else box.append(row(btn('plus','引用到输入框',()=>insert('[资料 · '+item.title+'] '+(item.source||url)+'\n'+item.body))))
              results.append(box)
            }
          }catch(e){results.replaceChildren();throw e}
        }
        const protect=fn=>{if(current())guard={dirty:()=>panel.isConnected&&fn()}}
        const ctx={panel,api,hint,area,draw:refresh,insert,btn,toggle,report,d,id,protect}
        const custom=handlers[key]
        if(custom)return await custom(ctx)
        config=await action('get')
        if(!current())return
        const access=el('div','studio-stack studio-access')
        panel.append(access)
        const policy=({manual:'仅手动指定',ask:'逐次申请',smart:'智能调用'})[config.policy]
        if(scoped)access.append(hint('仅修改'+(webMode?modes[webMode][0]+'模式':'聊天模式 · 默认助手')+'的联网设置。'))
        else if(policy)access.append(hint(modes[chat.mode][0]+' · '+policy+'，可在模式设置的「工具与权限」中更改。'))
        else access.append(hint('沿用原设置 · '+(chat.mode?modes[chat.mode][0]+'模式':assistantTitle(chat.assistantId))),toggle('允许模型逐次申请工作工具',!!config.auto,value=>update('auto',{value})))
        if(key==='web'){
          access.append(hint('对话搜索由各模式的「联网与浏览器」单独控制，不依赖扩展调用策略。发送搜索词前仍需逐次批准。'))
          const search=field('SearXNG 搜索接口 · https://…/search',config.search)
          const q=field('输入关键词'),url=field('https://…')
          const searchBox=area('联网搜索',row(search,btn('check','保存',()=>update('search',{value:search.value.trim()}))))
          if(config.search){
            const disable=btn('x','停用',()=>update('search',{value:''}))
            if(scoped)searchBox.querySelector('.studio-row').append(disable)
            else searchBox.append(row(q,btn('search','搜索',()=>remote('query',config.search,{q:q.value})),disable))
          }
          const readBox=area('网页读取',toggle('允许读取公开 HTTPS 网页',config.read,value=>update('read',{value})))
          if(!scoped&&config.read)readBox.append(row(url,btn('globe','读取',()=>remote('web',url.value))))
        }else{
          if(key==='mcp'){
            const url=field('HTTPS 服务地址')
            const service=area('MCP 服务',hint('HTTPS · Streamable HTTP · 2025-06-18'),row(url,btn('plus','添加',()=>update('add',{url:url.value}))),row(btn('file-plus','导入 mcpServers JSON',()=>update('import'))))
            const command=field('本地程序绝对路径 · .exe'),args=field('参数 · JSON 数组','[]')
            const local=settingsDetails('本地服务 · stdio',programField(command),row(args,btn('plus','添加',()=>update('add',{command:command.value,args:args.value}))),hint('仅添加可信程序。连接和调用会以当前账户权限启动它。'))
            service.append(local)
          }else{
            const url=field('GitHub · SKILL.md 文件链接')
            area('本地技能',hint('只导入 Markdown，安装或更新后默认停用。输入 / 选择已启用的技能。'),row(btn('file-plus','导入 SKILL.md',()=>update('add')),btn('folder-open','技能目录',()=>update('directory'))),hint('目录只读取 SKILL.md 和 references 下的 Markdown，不加载脚本。'),row(url,btn('download','安装',async()=>{
              if(await ask('remote',url.value))await update('github',{url:url.value})
            })))
          }
          for(const t of config.inherited[key]){
            const a=area(t.title||t.url,hint('继承自扩展使用范围，原登记位置管理配置及授权。'))
            if(key==='skills')a.append(row(btn('plus','引用技能',async()=>{
              const [entry]=await action('slashSkills',{value:[t.id]})
              if(!entry)throw Error('技能已停用')
              insert(entry.body)
            })))
            else for(const tool of t.allowed){
              const params=field('JSON 参数','{}')
              a.append(row(hint(tool),params,btn('play','调用',()=>remote('tools',t.url,{server:t.id,tool,args:params.value}))))
            }
          }
          const filter=field(key==='skills'?'搜索技能':'搜索服务')
          const cards=[]
          filter.oninput=()=>{for(const [node,text] of cards)node.hidden=!text.toLowerCase().includes(filter.value.trim().toLowerCase())}
          if(config[key].length>1)panel.append(filter)
          for(const t of config[key]){
            const a=area(t.title||t.url,toggle('允许使用',t.on,()=>update('toggle',{value:t.id})))
            if(t.activeHere!==t.on)a.append(hint('扩展范围已覆盖此开关，当前会话'+(t.activeHere?'可用':'停用')))
            if(key==='skills'){
              a.append(el('pre','',t.body))
              if(t.source&&!t.locked)a.append(row(hint(t.source),btn('refresh-cw','更新',async()=>{
                if(!await ask('remote',t.source))return
                const next=await action('previewUpdate',{value:t.id})
                if(next.body===t.body)return report(Error('已是最新内容'))
                const preview=insights.dialog('核对技能更新','studio usage-dialog')
                const before=el('section','studio-stack'),after=el('section','studio-stack')
                before.append(hint('当前版本'),el('pre','',t.body))
                after.append(hint('新版本'),el('pre','',next.body))
                const cols=el('div','compare-results')
                cols.append(before,after)
                const content=el('section','studio-body usage-report')
                content.append(cols)
                preview.append(content,btn('check','更新并停用',async()=>{
                  preview.close()
                  await update('edit',{value:t.id,title:next.title,body:next.body,expectedBody:t.body})
                },'primary'))
                preview.showModal()
              })))
            }else{
              if(!t.command){
                const token=field(t.authenticated?'已保存令牌 · 留空保存可清除':'Bearer 令牌（可选）','','password')
                a.append(row(token,btn('key-round','保存认证',()=>update('auth',{server:t.id,url:t.url,token:token.value}))))
              }
              for(const tool of t.tools||[]){
                a.append(row(toggle(tool.title,t.allowed?.includes(tool.title)||false,value=>update('permission',{server:t.id,url:t.url,tool:tool.title,value}))))
                if(t.activeHere&&t.allowed?.includes(tool.title)){
                  const params=field('JSON 参数','{}')
                  a.append(row(params,btn('play','调用',()=>remote('tools',t.url,{server:t.id,tool:tool.title,args:params.value}))))
                }
              }
            }
            cards.push([a,[t.title,t.url,t.body].join(' ')])
            if(t.checkedAt)a.append(hint('上次连接成功 · '+new Date(t.checkedAt).toLocaleString()))
            if(t.title&&t.url)a.append(hint(t.url))
            const actions=row()
            const edit=btn('pencil','编辑',()=>{
              const name=field('名称',t.title),content=field(t.body?'技能正文':t.command?'可执行文件':'服务地址',t.body||t.command||t.url,t.body?'area':'text')
              const args=field('参数 · JSON 数组',JSON.stringify(t.args||[]))
              const controls=row(btn('x','取消',refresh),btn('check','保存',()=>update('edit',{server:t.id,value:key==='skills'?t.id:t.url,expectedBody:t.body,title:name.value,body:content.value,url:content.value,command:content.value,args:args.value})))
              a.replaceChildren(name,t.command?programField(content):content,...(t.command?[args]:[]),hint(t.body?'修改后停用，保留上一个版本。':'保存后需重新启用并授权，地址改变将清除原认证。'),controls)
              protect(()=>name.isConnected&&(name.value!==(t.title||'')||content.value!==(t.body||t.command||t.url)||args.value!==JSON.stringify(t.args||[])))
              name.focus()
            })
            if(key==='skills'){
              actions.append(btn(t.locked?'unlock':'lock',t.locked?'解除版本锁定':'锁定当前版本',()=>update('lockSkill',{value:t.id,locked:!t.locked})))
            }else if(t.command){
              const status=hint('')
              const install=btn('download','安装依赖',async()=>{
                const result=await action('installDependency',{server:t.id,url:t.url})
                status.textContent=result.message
                if(result.available)install.hidden=true
              })
              install.hidden=true
              actions.append(btn('check','检查依赖',async()=>{
                const result=await action('dependencies',{server:t.id})
                install.hidden=!result.dependency
                status.textContent=result.available?'本地程序可用，未启动':result.dependency?'未找到 '+result.dependency:'未找到本地程序，请编辑路径或安装后重试'
              }),install,status)
            }else if(t.previousConfig){
              const restore=btn('undo-2','还原上次配置',async()=>{
                if(!await ask('restoreService',t.previousConfig.url))return
                await update('restoreConfig',{server:t.id,value:t.url,expectedPreviousUrl:t.previousConfig.url})
              })
              actions.append(restore)
            }
            if(!t.locked)actions.append(edit)
            if(t.previous&&!t.locked)actions.append(btn('undo-2','还原上一版',()=>update('rollback',{value:t.id,expectedBody:t.body})))
            if(t.body)actions.append(btn('download','导出',()=>call('exportText',{kind:'skill',text:t.body}).catch(fail)))
            if(t.activeHere)actions.append(key==='skills'?btn('plus','引用技能',async()=>{
              const [entry]=await action('slashSkills',{value:[t.id]})
              if(!entry||entry.body!==t.body)throw Error('技能已停用或内容已更改，请刷新')
              insert(entry.body)
            }):btn('list','连接并查看工具',()=>remote('tools',t.url,{server:t.id})))
            const remove=button('trash-2','移除',()=>confirmAction(remove,'delete','移除',async()=>{
              if(!current()||remove.disabled)return
              remove.disabled=true
              try{await update('remove',{value:t.id})}catch(e){report(e)}finally{remove.disabled=false}
            }))
            remove.className='remove-resource'
            remove.dataset.tip=key==='skills'?'从当前配置移除技能，保留源文件':'从当前配置移除 MCP 服务'
            actions.append(remove)
            a.append(actions)
          }
        }
        panel.append(results)
        if(key!=='web'&&config.log?.length)area('运行日志',...config.log.slice(0,8).map(t=>hint(new Date(t.time).toLocaleString()+' · '+t.title+' · '+(t.ok?'成功':'失败'))))
      }
    }
  }
  const handlers={}
  const register=(key,title,fn)=>{pages[key]=title;handlers[key]=fn}
  by('studio').onclick=()=>open()
  register('extensions','扩展范围',async({api,area,hint,toggle,draw,report,panel,btn,id})=>{
    const {entries,context}=await api('extensionScopes')
    if(chat.id!==id)return
    panel.append(hint('当前会话 · '+modes[chat.mode][0]+'。会话优先于助手或项目，其次是模式。启用不会自动授予操作权限，插件还需在市场启用。'))
    for(const t of entries){
      const save=async(layer,value,tool)=>{
        if(id!==chat.id)return
        await api('extensionScopes',{kind:t.kind,home:t.home,key:t.id,layer,value,tool})
        await draw()
      }
      const a=area(t.title,hint(({skills:'Skills',mcp:'MCP',plugin:'插件'})[t.kind]+' · '+(t.enabled?'当前范围已启用':'当前范围已停用')))
      const fold=settingsDetails('使用范围与调用限制')
      a.append(fold)
      const body=el('section','studio-stack')
      fold.lastElementChild.append(body)
      body.append(toggle('全局停用',t.disabled,v=>save('disabled',v)))
      const choices=[['inherit','跟随上级'],['on','启用'],['off','停用']]
      for(const [layer,label] of [['mode',modes[chat.mode][0]+'模式'],['context',chat.mode?'本项目':'当前助手'],['session','当前会话']]){
        if(layer==='context'&&!context)continue
        const pick=formSelect(label,choices,t[layer]==null?'inherit':t[layer]?'on':'off')
        pick.disabled=t.disabled
        pick.onchange=()=>save(layer,pick.value==='inherit'?null:pick.value==='on').catch(report)
        body.append(row(hint(label),pick))
      }
      if(t.session!=null)body.append(btn('undo-2','会话恢复跟随',()=>save('session',null)))
      if(t.kind==='plugin')continue
      body.append(toggle('仅允许手动使用',t.manual,v=>save('manualOnly',v)))
      if(t.manual)continue
      body.append(toggle('每次调用均需批准',t.ask,v=>save('askAlways',v)))
      if(t.kind==='skills'&&!t.ask)body.append(toggle('已核对为纯说明技能',t.instructions,v=>save('instructionsOnly',v)))
      for(const tool of t.tools){
        body.append(toggle(tool.name+' · 仅手动',tool.manual,v=>save('manualTools',v,tool.name)))
        if(tool.localRead&&!tool.manual&&!t.ask)body.append(toggle(tool.name+' · 已确认本地只读',tool.safe,v=>save('safeTools',v,tool.name)))
      }
    }
  })
  return {open,register,pages,field,select:formSelect,row}
})()
