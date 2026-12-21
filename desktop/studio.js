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
  function open(first){
    if(!ready)return
    const d=insights.dialog('工作工具','usage-dialog studio')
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
    d.querySelector('header button').onclick=()=>d.requestClose()
    d.oncancel=e=>{if(guard?.dirty()){e.preventDefault();leave(()=>d.close())}}
    const tabs=segments(pages,pages[first]?first:'web',switchTab)
    d.append(tabs,body,err)
    body.setAttribute('aria-live','polite')
    body.textContent='正在载入…'
    d.showModal()
    switchTab(pages[first]?first:'web')
    async function draw(key,owner){
      if(!d.open)return
      d.querySelector('#popconfirm:popover-open')?.hidePopover()
      const version=++serial
      const current=()=>version===serial&&d.open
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
        const action=(op,arg)=>api('resources',{op,key,...arg})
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
                box.append(toggle('允许调用此工具',service?.allowed?.includes(item.tool)||false,value=>update('permission',{server:service.id,tool:item.tool,value})))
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
        access.append(hint('当前授权范围 · '+(chat.mode?modes[chat.mode][0]+'模式':assistantTitle(chat.assistantId))+'　自动调用需逐次批准，默认只允许手动操作。'),toggle('允许模型请求已启用的工作工具',!!config.auto,value=>update('auto',{value})))
        if(key==='web'){
          const search=field('SearXNG 搜索接口 · https://…/search',config.search)
          const q=field('输入关键词'),url=field('https://…')
          const searchBox=area('联网搜索',row(search,btn('check','保存',()=>update('search',{value:search.value.trim()}))))
          if(config.search)searchBox.append(row(q,btn('search','搜索',()=>remote('query',config.search,{q:q.value})),btn('x','停用',()=>update('search',{value:''}))))
          const readBox=area('网页读取',toggle('允许读取公开 HTTPS 网页',config.read,value=>update('read',{value})))
          if(config.read)readBox.append(row(url,btn('globe','读取',()=>remote('web',url.value))))
        }else{
          if(key==='mcp'){
            const url=field('HTTPS 服务地址')
            const service=area('MCP 服务',hint('HTTPS · Streamable HTTP · 2025-06-18'),row(url,btn('plus','添加',()=>update('add',{url:url.value}))),row(btn('file-plus','导入 mcpServers JSON',()=>update('import'))))
            const command=field('本地程序绝对路径 · .exe'),args=field('参数 · JSON 数组','[]')
            const local=settingsDetails('本地服务 · stdio',row(command,args,btn('plus','添加',()=>update('add',{command:command.value,args:args.value}))),hint('仅添加可信程序。连接和调用会以当前账户权限启动它。'))
            service.append(local)
          }else{
            const url=field('GitHub · SKILL.md 文件链接')
            area('本地技能',hint('只导入 Markdown，安装或更新后默认停用。输入 / 选择已启用的技能。'),row(btn('file-plus','导入 SKILL.md',()=>update('add')),btn('folder-open','技能目录',()=>update('directory'))),hint('目录只读取 SKILL.md 和 references 下的 Markdown，不加载脚本。'),row(url,btn('download','安装',async()=>{
              if(await ask('remote',url.value))await update('github',{url:url.value})
            })))
          }
          const filter=field(key==='skills'?'搜索技能':'搜索服务')
          const cards=[]
          filter.oninput=()=>{for(const [node,text] of cards)node.hidden=!text.toLowerCase().includes(filter.value.trim().toLowerCase())}
          if(config[key].length>1)panel.append(filter)
          for(const t of config[key]){
            const a=area(t.title||t.url,toggle('允许使用',t.on,()=>update('toggle',{value:t.id})))
            if(key==='skills'){
              a.append(el('pre','',t.body))
              if(t.source)a.append(row(hint(t.source),btn('refresh-cw','更新',async()=>{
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
                  await update('edit',{value:t.id,title:next.title,body:next.body})
                },'primary'))
                preview.showModal()
              })))
            }else{
              if(!t.command){
                const token=field(t.authenticated?'已保存令牌 · 留空保存可清除':'Bearer 令牌（可选）','','password')
                a.append(row(token,btn('key-round','保存认证',()=>update('auth',{server:t.id,token:token.value}))))
              }
              for(const tool of t.tools||[]){
                a.append(row(toggle(tool.title,t.allowed?.includes(tool.title)||false,value=>update('permission',{server:t.id,tool:tool.title,value}))))
                if(t.on&&t.allowed?.includes(tool.title)){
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
              const controls=row(btn('x','取消',refresh),btn('check','保存',()=>update('edit',{server:t.id,value:t.id,title:name.value,body:content.value,url:content.value,command:content.value,args:args.value})))
              a.replaceChildren(name,content,...(t.command?[args]:[]),hint(t.body?'修改后停用，保留上一个版本。':'保存后需重新启用并授权，地址改变将清除原认证。'),controls)
              protect(()=>name.isConnected&&(name.value!==(t.title||'')||content.value!==(t.body||t.command||t.url)||args.value!==JSON.stringify(t.args||[])))
              name.focus()
            })
            actions.append(edit)
            if(t.previous)actions.append(btn('undo-2','还原上一版',()=>update('rollback',{value:t.id})))
            if(t.body)actions.append(btn('download','导出',()=>{
              const link=el('a','')
              link.href=URL.createObjectURL(new Blob([t.body],{type:'text/markdown'}))
              link.download='SKILL.md';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)
            }))
            if(t.on)actions.append(key==='skills'?btn('plus','引用技能',()=>insert(t.body)):btn('list','连接并查看工具',()=>remote('tools',t.url,{server:t.id})))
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
        if(key==='mcp'&&config.log?.length)area('运行日志',...config.log.slice(0,8).map(t=>hint(new Date(t.time).toLocaleString()+' · '+t.title+' · '+(t.ok?'成功':'失败'))))
      }
    }
  }
  const handlers={}
  const register=(key,title,fn)=>{pages[key]=title;handlers[key]=fn}
  by('studio').onclick=()=>open()
  return {open,register,field,select:formSelect,row}
})()

const slashMenu=(()=>{
  const commands=[
    ['model','切换模型','blocks',()=>by('model').click(),()=>!by('model').disabled],
    ['new','新建会话','plus',()=>by('new').click()],
    ['search','搜索会话','search',searchChats],
    ['skills','管理技能','book-open',()=>studio.open('skills')],
    ['compact','压缩上下文','minimize-2',()=>insights.confirmCompact(),()=>!busy&&chat.title&&model&&!chat.unlinked],
    ['assistant','切换助手','user-round',()=>by('assistant').click(),()=>chat.mode===0&&!by('assistant').disabled],
    ['memory','记忆与资料','library',()=>studio.open('memory')],
    ['usage','使用统计','chart-column',()=>insights.dashboard()],
    ['settings','打开设置','settings',settings]
  ].map(([name,title,glyph,run,available])=>({name:'/'+name,title,glyph,run,available}))
  const menu=el('div','skill-menu'),list=el('div','slash-options'),hint=el('small','')
  menu.popover='auto'
  list.id='slash-options'
  list.role='listbox'
  list.ariaLabel='技能和命令'
  input.setAttribute('aria-autocomplete','list')
  input.setAttribute('aria-controls',list.id)
  menu.append(list,hint)
  document.body.append(menu)
  let session,items=[],index=-1
  const visible=()=>menu.matches(':popover-open')
  function reset(){
    input.removeAttribute('aria-activedescendant')
    session=null;items=[];index=-1
  }
  function close(){
    if(visible())menu.hidePopover()
    else reset()
  }
  menu.onbeforetoggle=e=>{if(e.newState==='closed')reset()}
  menu.onmousedown=e=>e.preventDefault()
  input.addEventListener('blur',close)
  function select(i,scroll=true){
    if(index>=0)list.children[index].ariaSelected='false'
    index=i
    const row=list.children[i]
    row.ariaSelected='true'
    input.setAttribute('aria-activedescendant',row.id)
    hint.textContent=items[i].run?'↑ ↓ 选择　Tab 补全　Enter 执行':'↑ ↓ 选择　Tab 或 Enter 插入技能'
    if(scroll)row.scrollIntoView({block:'nearest'})
  }
  function draw(preferred){
    const q=input.value.slice(1).toLowerCase()
    const matches=t=>t.title.toLowerCase().includes(q)||t.name?.includes(q)
    const actions=commands.filter(t=>(!t.available||t.available())&&matches(t))
    const skills=session.skills.filter(matches)
    items=[...skills,...actions]
    if(!items.length){
      if(!session.loading)return close()
      list.replaceChildren()
      hint.textContent='正在查找技能…'
      index=-1
      input.removeAttribute('aria-activedescendant')
      if(!visible())menu.showPopover()
      return
    }
    // An exact command always wins over a similarly named skill.
    const exact=items.findIndex(t=>t.name==='/'+q)
    index=-1
    list.replaceChildren(...items.map((item,i)=>{
      const row=button(item.glyph||'book-open',item.name||item.title,()=>apply(i,false))
      row.role='option';row.tabIndex=-1;row.id='slash-option-'+i
      row.ariaSelected='false'
      row.append(el('span','',item.run?item.title:'技能'))
      row.onpointermove=()=>{if(index!==i){session.moved=true;select(i,false)}}
      return row
    }))
    if(!visible())menu.showPopover()
    list.scrollTop=0
    select(Math.max(0,preferred?items.indexOf(preferred):exact))
  }
  function refresh(){
    if(!ready||submitting||!chat?.id||!/^\/[^\s/\\]{0,80}$/.test(input.value))return close()
    if(session?.id===chat.id){session.moved=false;return draw()}
    const current=session={id:chat.id,skills:[],loading:true}
    call('resources',{op:'slashSkills',id:current.id}).then(skills=>{
      if(session!==current||chat?.id!==current.id)return
      current.loading=false
      current.skills=skills
      draw(current.moved?items[index]:null)
    }).catch(e=>{if(session===current){close();fail(e)}})
    draw()
  }
  function apply(i,execute){
    const item=items[i]
    if(!item||!ready||session?.id!==chat?.id||submitting)return close()
    if(item.available&&!item.available())return draw()
    if(!item.run||execute)close()
    input.value=item.run?(execute?'':item.name):item.body+'\n'
    input.focus()
    input.dispatchEvent(new Event('input'))
    if(item.run&&execute)item.run()
  }
  function key(e){
    if(!visible())return false
    const k=e.key
    if(e.shiftKey||e.altKey||e.metaKey||e.ctrlKey&&k!=='Enter')return false
    if(!['ArrowDown','ArrowUp','Escape','Tab','Enter'].includes(k))return false
    e.preventDefault();e.stopPropagation()
    if(k==='Escape')close()
    else if(index<0)return true
    else if(k==='ArrowDown'||k==='ArrowUp'){
      session.moved=true
      select((index+(k==='ArrowDown'?1:-1)+items.length)%items.length)
    }
    else if(!e.repeat)apply(index,k==='Enter')
    return true
  }
  function guardSend(){
    if(!input.value.startsWith('/'))return false
    const name=input.value.toLowerCase()
    const action=commands.find(t=>t.name===name)
    if(!action)return false
    input.focus()
    if(action.available&&!action.available())note('该命令在当前会话中不可用')
    else refresh()
    return true
  }
  input.addEventListener('input',refresh)
  return {close,key,guardSend}
})()
