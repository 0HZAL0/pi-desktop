const singleFile=(()=>{
  const extensions={javascript:'js',typescript:'ts',markdown:'md',python:'py',csharp:'cs',shell:'sh',powershell:'ps1',rust:'rs',ruby:'rb'}
  function suggested(text,lang){
    const first=text.split('\n',1)[0].match(/^\s*(?:\/\/|#|<!--|\/\*)\s*(?:file|文件名?|path)\s*[:：]\s*([a-zA-Z0-9_.-]+\.[a-zA-Z0-9]+)\s*(?:-->|\*\/)?\s*$/i)
    return first?.[1]||'snippet.'+(Object.hasOwn(extensions,lang)?extensions[lang]:/^[a-z0-9]{1,12}$/i.test(lang)?lang:'txt')
  }
  function confirmChange(file,before,after){
    const d=insights.dialog(before===null?'新建项目文件？':'确认覆盖项目文件？','file-review')
    const panel=el('div','diff-code split')
    const left=el('pre','',before??'（新文件）'),right=el('pre','',after)
    const oldLines=(before||'').split('\n'),newLines=after.split('\n')
    let start=0,end=0
    while(start<oldLines.length&&oldLines[start]===newLines[start])start++
    while(end<Math.min(oldLines.length,newLines.length)-start&&oldLines.at(-end-1)===newLines.at(-end-1))end++
    for(const [target,lines,cls] of [[left,oldLines,'del'],[right,newLines,'add']]){
      if(target===left&&before===null)continue
      target.replaceChildren(lines.slice(0,start).join('\n')+(start?'\n':''),
        el('span',cls,lines.slice(start,lines.length-end).join('\n')),
        end?'\n'+lines.slice(-end).join('\n'):'')
    }
    panel.append(left,right)
    const footer=el('footer','media-bar')
    footer.append(button(null,'取消',()=>d.close()),button('save','确认保存',()=>d.close('save')))
    d.append(el('strong','',file),el('small','work-muted','左侧为磁盘内容，右侧为待保存内容。保存前创建检查点，可在修改记录中撤销。'),panel,footer)
    return new Promise(resolve=>{
      d.addEventListener('close',()=>resolve(d.returnValue==='save'),{once:true})
      d.showModal()
    })
  }
  function open(source,language='',existing='',saveAs=false){
    const owner=chat.id,folder=chat.folder
    const writable=chat.mode===2&&folder!==info.root&&info.permission!=='read'&&!chat.unlinked
    if(saveAs&&!writable)return note('请在允许写入的编程项目中使用')
    const label=existing||suggested(source,language)
    return piWorkspace.previewTab('single-editor',label,'file-pen',entry=>{
      const {node}=entry
      entry.singleFile=entry.media=true
      const editor=el('textarea','file-view'),name=el('input','pref-filter'),find=el('input','pref-filter'),replace=el('input','pref-filter')
      const top=el('div','media-bar'),search=el('div','media-bar'),bottom=el('div','media-bar'),status=el('small','work-muted')
      name.value=label;name.ariaLabel='项目内相对路径';name.readOnly=true
      editor.spellcheck=false;editor.value=source;editor.ariaLabel='单文件源码'
      find.ariaLabel=find.placeholder='查找';replace.ariaLabel=replace.placeholder='替换为'
      let original=existing?source:undefined,knownName=existing,baseline=editor.value,saving=false
      const active=()=>entry.active()&&chat.id===owner&&chat.folder===folder
      entry.dirty=()=>saving||editor.value!==baseline
      function update(){
        status.textContent=(entry.dirty()?'未保存 · ':'')+editor.value.split('\n').length+' 行 · '+(knownName?'项目文件':'独立副本')
      }
      function locate(){
        const value=find.value
        if(!value)return find.focus()
        let at=editor.value.indexOf(value,editor.selectionEnd)
        if(at<0)at=editor.value.indexOf(value)
        if(at<0){status.textContent='没有匹配内容';return}
        editor.focus();editor.setSelectionRange(at,at+value.length)
        editor.scrollTop=Math.max(0,(editor.value.slice(0,at).split('\n').length-3)*parseFloat(getComputedStyle(editor).lineHeight))
      }
      function insert(text){
        editor.focus()
        if(!editor.ownerDocument.execCommand('insertText',false,text))editor.setRangeText(text,editor.selectionStart,editor.selectionEnd,'end')
        update()
      }
      function replaceAll(){
        if(!find.value||!editor.value.includes(find.value))return locate()
        const value=editor.value,needle=find.value,text=replace.value
        let size=value.length
        if(text.length>needle.length){
          for(let at=value.indexOf(needle);at!==-1;at=value.indexOf(needle,at+needle.length)){
            size+=text.length-needle.length
            if(size>2097152)return note('替换结果超过 2 MB，未修改')
          }
        }
        const next=value.replaceAll(needle,()=>text)
        if(new Blob([next]).size>2097152)return note('替换结果超过 2 MB，未修改')
        editor.select();insert(next)
      }
      function format(){
        try{
          // Validate syntax separately so formatting never converts numbers or merges duplicate keys.
          const source=editor.value
          JSON.parse(source)
          let result='',depth=0,previous=''
          const newline=()=>'\n'+'  '.repeat(depth)
          for(const [token] of source.matchAll(/"(?:\\.|[^"\\])*"|[^\s"{}[\],:]+|[{}[\],:]/g)){
            const closing=token==='}'||token===']',opened=previous==='{'||previous==='['
            if(closing)depth--
            if((opened&&!closing)||(!opened&&closing)||previous===',')result+=newline()
            result+=token===':'?': ':token
            if(token==='{'||token==='[')depth++
            if(depth>256||result.length>2097152)return note('格式化结果过大或嵌套过深，未修改')
            previous=token
          }
          if(new Blob([result]).size>2097152)return note('格式化结果超过 2 MB，未修改')
          JSON.parse(result)
          editor.select();insert(result)
        }catch{status.textContent='不是有效的 JSON，未修改'}
      }
      async function save(choose=false){
        if(saving||!active()||!writable)return
        saving=true;editor.readOnly=true
        try{
          const path=choose||!knownName?await call('projectTarget',{id:owner,name:name.value}):knownName
          if(!path||!active())return
          if(path.trim()!==path||/^[@~\\/]|[:\x00-\x1f]/.test(path)||path.split(/[\\/]/).some(p=>!p||p==='..'||p==='.'||p.toLowerCase()==='.git'))throw Error('请选择有效的项目文件')
          const api=(op,args)=>call('workbench',{id:owner,name:path,op,...args})
          const before=await api('view')
          if(!active())return
          const fileKey=value=>value.replaceAll('\\','/').toLowerCase()
          if(fileKey(path)===fileKey(knownName)&&before!==original)throw Error('文件已在外部修改，请重新打开后核对')
          const after=before?.includes('\r\n')?editor.value.replaceAll('\n','\r\n'):editor.value
          if(after===before){original=before;name.value=knownName=path;baseline=editor.value;status.textContent='文件内容相同';return}
          if(!await confirmChange(folder+' / '+path,before,after)||!active())return
          original=await api('write',{original:before,content:after})
          name.value=knownName=path;baseline=editor.value
          status.textContent='已保存 · '+path
        }catch(e){status.textContent=providerError(e)}
        finally{saving=false;editor.readOnly=false}
      }
      editor.oninput=update
      node.editorAction=id=>{
        if(!active()||saving)return
        if(id==='fileFind')find.focus()
        if(id==='fileSave'&&writable)save()
        if(id==='fileFormat')format()
      }
      find.onkeydown=e=>{if(e.key==='Enter')locate()}
      top.append(name)
      if(writable)top.append(button('save','保存到项目',()=>save(true)))
      search.append(find,button('search','下一处',locate),replace,button(null,'全部替换',replaceAll))
      bottom.append(button('undo-2','撤销',()=>{editor.focus();editor.ownerDocument.execCommand('undo');update()}),
        button('redo-2','重做',()=>{editor.focus();editor.ownerDocument.execCommand('redo');update()}),
        button('braces','格式化 JSON',format),
        button('download','下载',()=>call('exportContent',[{language:name.value.split('.').at(-1),text:editor.value}]).catch(fail)))
      node.classList.add('single-editor')
      node.append(top,search,editor,status,bottom)
      update()
      if(saveAs)void save(true)
    },false,'single-file')
  }
  return {open}
})()
