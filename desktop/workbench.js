// Local pages share the current project's existing IPC checks and tab lifetime.
const projectViews=(()=>{
  const available=(owner=chat?.id)=>chat?.mode===2&&chat.id===owner&&!!chat.folder&&chat.folder!==info.root&&!chat.unlinked
  const active=(node,owner,folder)=>available(owner)&&chat.folder===folder&&node.isConnected&&!node.closest('[inert],[hidden]')
  function pathBar(folder){
    const row=el('div','work-line'),path=el('span','',folder)
    path.dataset.tip=folder
    row.append(icon('folder-open'),path)
    return row
  }
  function files(owner,show,attachments){
    const folder=chat.folder,view=el('section','project-files')
    const bar=pathBar(folder),search=el('div','media-bar'),query=el('input','pref-filter')
    const list=el('div','file-list'),error=el('small','studio-error')
    const api=(op,args)=>call('workbench',{id:owner,op,...args})
    let revision=0
    query.ariaLabel=query.placeholder='搜索文件名或正文'
    query.maxLength=200
    function action(glyph,label,fn){
      const b=button(glyph,label,async()=>{
        if(!active(view,owner,folder)||b.disabled)return
        b.disabled=true;error.textContent=''
        try{await fn()}catch(e){error.textContent=providerError(e)}finally{b.disabled=false}
      })
      return b
    }
    async function tree(parent,key='',offset=0,revisionAtStart=revision){
      const rows=await api('tree',{name:key,offset})
      if(revisionAtStart!==revision)return
      for(const item of rows){
        if(!item.dir){parent.append(file(item));continue}
        const details=el('details',''),title=el('summary','',item.name),children=el('div','')
        let loading=false
        details.append(title,children)
        details.ontoggle=async()=>{
          if(!details.open||loading||children.childElementCount||!active(view,owner,folder))return
          loading=true
          try{await tree(children,item.file)}catch(e){error.textContent=providerError(e)}finally{loading=false}
        }
        parent.append(details)
      }
      if(!rows.length&&!offset)parent.append(el('small','work-muted','此目录为空'))
      if(rows.length===1000){
        const more=action('chevrons-down','加载更多',async()=>{
          await tree(parent,key,offset+rows.length)
          more.remove()
        })
        parent.append(more)
      }
    }
    function file(item,needle){
      const b=action('file-text',item.name,()=>show(item.file,item.offset,needle))
      b.dataset.tip=item.file
      return b
    }
    async function reload(){
      ++revision
      query.value='';list.replaceChildren()
      await tree(list)
    }
    async function find(content){
      const needle=query.value.trim()
      if(!needle)return reload()
      const ticket=++revision
      const {rows,partial}=await api('search',{name:needle,content})
      if(ticket!==revision)return
      list.replaceChildren(...rows.map(item=>file(item,needle)))
      if(!rows.length)list.append(el('small','work-muted','未找到匹配文件'))
      if(partial)list.append(el('small','work-muted','结果不完整，请缩小范围或检查文件格式'))
    }
    const byName=action('search','文件名',()=>find(false))
    query.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&!e.repeat)byName.click()}
    bar.append(action('paperclip','会话附件',attachments),action('refresh-cw','刷新',reload))
    search.append(query,byName,action('text-search','正文',()=>find(true)))
    view.append(bar,search,error,list)
    reload().catch(e=>error.textContent=providerError(e))
    return view
  }
  function terminal(node,owner){
    const folder=chat.folder,cmd=el('input','pref-filter'),out=el('pre','work-log')
    const line=el('div','media-bar'),hint=el('small','work-muted')
    let running=false
    const writable=()=>available(owner)&&info.permission!=='read'
    const run=button('play','执行一次',async()=>{
      if(running||!writable()||!active(node,owner,folder)||!cmd.value.trim())return
      const command=cmd.value
      running=true;sync()
      try{
        if(!await ask('manualShell',folder+'\n'+command)||!active(node,owner,folder)||!writable())return
        out.textContent='正在执行…'
        const result=await call('workbench',{id:owner,op:'shell',command})
        out.textContent=(result.ok?'执行成功':'执行失败')+'\n'+result.output
        attachmentUI.output(owner,out.textContent)
      }catch(e){out.textContent=providerError(e)}
      finally{running=false;sync()}
    })
    function sync(){
      const read=!writable()
      cmd.readOnly=read||running
      run.disabled=read||running||!cmd.value.trim()
      hint.textContent=read?'只读项目不可执行命令':'单次 PowerShell · 30 秒超时 · 输出脱敏并截断'
    }
    cmd.ariaLabel=cmd.placeholder='输入 PowerShell 命令'
    cmd.maxLength=4096;cmd.spellcheck=false
    cmd.oninput=sync
    cmd.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&!e.repeat)run.click()}
    out.setAttribute('role','status')
    node.refreshTools=sync
    line.append(cmd,run);node.append(pathBar(folder),line,hint,out);sync()
  }
  function git(node,owner){
    const folder=chat.folder,bar=pathBar(folder),output=el('pre','work-log')
    const labels={status:'状态',diff:'未暂存',staged:'已暂存',log:'提交历史'}
    let current='status',loading=false
    async function read(op){
      current=op
      if(loading)return
      loading=true
      output.textContent='正在读取…'
      try{
        const result=await call('workbench',{id:owner,op})
        output.textContent=(result.ok?'':'读取失败\n')+result.output
      }catch(e){output.textContent=providerError(e)}
      finally{
        loading=false
        if(current!==op&&available(owner))void read(current)
      }
    }
    const tabs=segments(labels,current,op=>{if(active(node,owner,folder))void read(op)})
    tabs.ariaLabel='Git'
    bar.append(button('refresh-cw','刷新',()=>{if(active(node,owner,folder))void read(current)}))
    node.append(bar,tabs,output)
    void read(current)
  }
  return {available,files,terminal,git}
})()
