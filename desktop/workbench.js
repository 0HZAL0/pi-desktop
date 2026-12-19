by('bench').onclick=()=>{
  const {field,row}=studio,id=chat.id,folder=chat.folder
  const d=insights.dialog('项目工作台','studio usage-dialog workbench')
  const panel=el('section','usage-report studio-body studio-stack'),error=el('small','studio-error')
  const label=el('small','',folder),files=el('div','file-list'),pane=el('div','studio-stack')
  const layout=el('div','bench-layout'),editor=field('文件内容','','area')
  const api=(op,args)=>call('workbench',{id,op,...args})
  const readonly=info.permission==='read'
  let name,original,dirty=false
  function btn(icon,text,action){
    const b=button(icon,text,async()=>{
      b.disabled=true;error.textContent=''
      try{await action()}catch(e){error.textContent=providerError(e)}finally{b.disabled=false}
    })
    return b
  }
  async function discard(){
    return !dirty||await ask('discardFile',name)
  }
  const exit=async e=>{
    e.preventDefault()
    if(await discard())d.close()
  }
  d.setAttribute('closedby','closerequest')
  d.querySelector('header button').onclick=d.oncancel=exit
  function show(path,text){
    name=path;original=text;dirty=false
    editor.value=text;editor.readOnly=readonly
    const save=btn('save','保存',async()=>{
      if(!dirty||!await ask('manualWrite',folder+'\\'+name))return
      const content=original.includes('\r\n')?editor.value.replaceAll('\n','\r\n'):editor.value
      editor.readOnly=true
      try{original=await api('write',{name,original,content});dirty=false;save.lastChild.textContent='已保存'}
      finally{editor.readOnly=readonly}
    })
    editor.oninput=()=>{dirty=true;save.lastChild.textContent='保存更改'}
    const top=row(el('small','',path))
    if(!readonly)top.append(save)
    pane.replaceChildren(top,editor)
  }
  async function tree(parent,key=''){
    const rows=await api('tree',{name:key})
    for(const item of rows){
      if(item.dir){
        const node=el('details',''),title=el('summary','',item.name),children=el('div','')
        node.append(title,children)
        node.ontoggle=async()=>{
          if(node.open&&!children.childElementCount)try{await tree(children,item.file)}catch(e){error.textContent=providerError(e)}
        }
        parent.append(node)
      }else parent.append(btn('file-text',item.name,async()=>{
        if(await discard())show(item.file,await api('view',{name:item.file}))
      }))
    }
  }
  const hide=btn('panel-left','文件树',()=>layout.classList.toggle('hide-tree'))
  layout.append(files,pane)
  pane.append(el('small','','选择左侧文件以预览'+(readonly?' · 当前只读':'或编辑')))
  const cmd=field('输入 PowerShell 命令'),out=el('pre','','')
  const run=btn('play','执行一次',async()=>{
    const command=cmd.value
    if(!command.trim()||!await ask('manualShell',folder+'\n'+command))return
    out.textContent='正在执行…'
    const result=await api('shell',{command})
    out.textContent=result.output
  })
  run.disabled=readonly
  const git=el('pre','','')
  const read=op=>btn('',{status:'状态',diff:'未暂存',staged:'已暂存'}[op],async()=>{git.textContent=(await api(op)).output})
  function draw(tab){
    error.textContent=''
    if(tab==='files')panel.replaceChildren(row(hide,label),layout)
    if(tab==='terminal')panel.replaceChildren(row(el('small','',folder)),row(cmd,run),el('small','',readonly?'只读项目不可执行命令':'单次 PowerShell · 30 秒超时 · 输出脱敏并截断'),out)
    if(tab==='git')panel.replaceChildren(row(read('status'),read('diff'),read('staged')),git)
  }
  d.append(segments({files:'项目文件',terminal:'终端',git:'Git'},'files',draw),panel,error)
  d.showModal();draw('files')
  tree(files).catch(e=>error.textContent=providerError(e))
}
