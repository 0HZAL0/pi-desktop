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
  let saveButton
  d.addEventListener('keydown',e=>{if(e.ctrlKey&&e.key.toLowerCase()==='s'){e.preventDefault();if(saveButton&&pane.isConnected)saveButton.click()}})
  function show(path,text,offset){
    if(text===null)throw Error('文件已移除，请刷新文件树')
    name=path;original=text;dirty=false
    editor.value=text;editor.readOnly=readonly
    const save=btn('save','保存',async()=>{
      if(!dirty||!await ask('manualWrite',folder+'\\'+name))return
      const content=original.includes('\r\n')?editor.value.replaceAll('\n','\r\n'):editor.value
      editor.readOnly=true
      try{original=await api('write',{name,original,content});dirty=false;save.lastChild.textContent='已保存'}
      finally{editor.readOnly=readonly}
    })
    saveButton=readonly?null:save
    const line=el('small',''),preview=el('pre','')
    const position=()=>{line.textContent='第 '+editor.value.slice(0,editor.selectionStart).split('\n').length+' 行 / '+editor.value.split('\n').length+' 行 · UTF-8 · '+(original.includes('\r\n')?'CRLF':'LF')}
    editor.onkeyup=editor.onclick=position
    editor.oninput=()=>{dirty=true;save.lastChild.textContent='保存更改';position()}
    position()
    const top=row(el('small','',path))
    if(!readonly)top.append(save)
    const code=btn('code','代码预览',()=>{
      if(editor.isConnected){
        const lang=path.split('.').pop().toLowerCase()
        preview.textContent=editor.value
        if(editor.value.length<=200000&&hljs.getLanguage(lang))preview.replaceChildren(DOMPurify.sanitize(hljs.highlight(editor.value,{language:lang}).value,{RETURN_DOM_FRAGMENT:true,ALLOWED_TAGS:['span'],ALLOWED_ATTR:['class']}))
        editor.replaceWith(preview);code.lastChild.textContent='返回编辑'
      }else{preview.replaceWith(editor);code.lastChild.textContent='代码预览'}
    })
    top.append(code)
    if(/\.(md|markdown)$/i.test(path))top.append(btn('book-open','阅读',()=>{
      const dialog=insights.dialog('Markdown 预览','usage-dialog')
      const content=el('section','usage-report')
      content.append(comparisonAnswer(editor.value));dialog.append(content);dialog.showModal()
    }))
    pane.replaceChildren(top,editor,line)
    if(offset!=null){
      const pos=text.slice(0,offset).replaceAll('\r\n','\n').length
      editor.focus();editor.setSelectionRange(pos,pos+query.value.trim().length)
      editor.scrollTop=20.8*(editor.value.slice(0,pos).split('\n').length-1);position()
    }
  }
  async function tree(parent,key='',offset=0,results){
    const rows=results||await api('tree',{name:key,offset})
    for(const item of rows){
      if(item.dir){
        const node=el('details',''),title=el('summary','',item.name),children=el('div','')
        node.append(title,children)
        node.ontoggle=async()=>{
          if(node.open&&!children.childElementCount)try{await tree(children,item.file)}catch(e){error.textContent=providerError(e)}
        }
        parent.append(node)
      }else parent.append(btn('file-text',item.name,async()=>{
        if(await discard())show(item.file,await api('view',{name:item.file}),item.offset)
      }))
    }
    if(!results&&rows.length===1000){
      const more=btn('chevrons-down','加载更多',async()=>{await tree(parent,key,offset+1000);more.remove()})
      parent.append(more)
    }
  }
  const query=field('搜索文件名或正文')
  async function search(content){
    const {rows,partial}=await api('search',{name:query.value,content})
    files.replaceChildren()
    layout.classList.remove('hide-tree')
    await tree(files,'',0,rows)
    if(!rows.length)files.append(el('small','','未找到匹配文件'))
    if(partial)files.append(el('small','','结果不完整，请缩小范围或检查文件格式'))
  }
  const controls=row(query,btn('search','文件名',()=>search(false)),btn('text-search','正文',()=>search(true)),btn('refresh-cw','刷新',async()=>{files.replaceChildren();query.value='';await tree(files)}))
  const hide=btn('panel-left','文件树',()=>layout.classList.toggle('hide-tree'))
  layout.append(files,pane)
  pane.append(el('small','','选择左侧文件以预览'+(readonly?' · 当前只读':'或编辑')))
  const cmd=field('输入 PowerShell 命令'),out=el('pre','','')
  const run=btn('play','执行一次',async()=>{
    const command=cmd.value
    if(!command.trim()||!await ask('manualShell',folder+'\n'+command))return
    out.textContent='正在执行…'
    const result=await api('shell',{command})
    out.textContent=(result.ok?'执行成功':'执行失败')+'\n'+result.output
    attachmentUI.output(id,out.textContent)
  })
  run.disabled=readonly
  const git=el('pre','','')
  const read=op=>btn('',{status:'状态',diff:'未暂存',staged:'已暂存',log:'提交历史'}[op],async()=>{const result=await api(op);git.textContent=(result.ok?'':'执行失败\n')+result.output})
  function draw(tab){
    error.textContent=''
    if(tab==='files')panel.replaceChildren(row(hide,label),controls,layout)
    if(tab==='terminal')panel.replaceChildren(row(el('small','',folder)),row(cmd,run),el('small','',readonly?'只读项目不可执行命令':'单次 PowerShell · 30 秒超时 · 输出脱敏并截断'),out)
    if(tab==='git')panel.replaceChildren(row(read('status'),read('diff'),read('staged'),read('log')),git)
  }
  d.append(segments({files:'项目文件',terminal:'终端',git:'Git'},'files',draw),panel,error)
  d.showModal();draw('files')
  tree(files).catch(e=>error.textContent=providerError(e))
}
