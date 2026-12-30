function createAttachments(){
  const {kind,ext,skip}=attachmentTypes
  const menu=by('attachment-menu'),drop=by('attachment-drop'),tray=by('attachments')
  const pending=new WeakMap(),sent=new Map(),terminal=new Map()
  const previews=new WeakMap()
  const localPath=file=>window.pi.filePath(file)
  function referencePath(file){
    // An extracted snapshot never needs to disclose its local origin.
    return 'pi-attachment:/'+crypto.randomUUID()+'/'+file.name.replace(/["\u0000-\u001f\u007f-\u009f]/gu,'_')
  }
  // Unsupported local files stay on disk. A synthetic File without a real
  // path cannot be referenced because there is no snapshot to read either.
  function fileInfo(file,name=file.name){
    const size=file.size
    const path=!kind(name)&&localPath(file)
    return path?{file,name,size,path,pathOnly:true,body:''}:{file,name,size}
  }
  const countButton=button('paperclip','',()=>manage())
  countButton.id='attachment-count';countButton.hidden=true
  by('add').after(countButton)
  const fmt=n=>n.toLocaleString('zh-CN')
  const size=n=>n<1024?n+' B':n<1048576?Math.ceil(n/1024)+' KB':+(n/1048576).toFixed(2)+' MB'
  const bytes=s=>new TextEncoder().encode(s).length
  const vision=()=>model?.input?.includes('image')
  const project=()=>chat.mode!==0&&chat.folder!==info.root&&!chat.unlinked
  const source=(name,value)=>new File([value],name,{type:'text/plain'})
  const label=(name,action)=>{const b=button(null,name,action);b.className='primary';return b}
  const row=(...nodes)=>{const r=el('div','att-row');r.append(...nodes);return r}
  function panel(title,tab){
    const d=tab?.node||insights.dialog(title,'usage-dialog att-panel')
    if(tab){
      d.classList.add('insight-dialog','usage-dialog','att-panel')
      d.ariaLabel=title
      Object.defineProperty(d,'open',{get:tab.active})
      d.close=tab.close
      d.tabIndex=-1
    }
    d.addEventListener('beforetoggle',e=>{if(e.newState==='open')requestAnimationFrame(()=>{if(d.open&&!d.querySelector('[autofocus]'))d.focus({preventScroll:true})})})
    const body=el('section','att-body'),error=el('small','att-error'),footer=el('footer','att-row')
    d.append(body,error,footer)
    return {d,body,footer,error}
  }
  async function requestRemoval(f){
    if(previews.get(f)?.dirty()&&!await ask('removeEditedAttachment',f.name))return false
    if(submitting||!files.includes(f))return false
    remove(f)
    return true
  }
  function remove(f){
    const i=files.indexOf(f)
    if(i>=0){files.splice(i,1);attachments();input.focus()}
  }
  function updateBody(f){
    if(f.file&&f.chosen.size!==f.rows.length&&!f.path?.startsWith('pi-attachment:/')){
      f.path=referencePath(source(f.name,''))
    }
    f.body=f.rows.map(([title,text],i)=>f.chosen.has(i)?(f.unit?'['+title+']\n':'')+text:'').filter(Boolean).join('\n\n')
    f.lines=1
    for(let i=0;i<f.body.length;i++)if(f.body.charCodeAt(i)===10)f.lines++
  }
  function problem(f){
    if(f.error)return f.error
    if(f.pending)return '解析中…'
    if(f.originalTarget)return f.originalTarget===pdfTarget()?'':'原文件的目标模型已变化，请重新选择发送方式'
    if(f.pathOnly)return f.pathApproved?'':'请确认是否发送本地路径'
    if(f.image)return vision()?'':'模型不支持图片，可识别文字'
    if(f.media)return '仅本机播放，模型不接收音视频'
    if(!f.chosen.size)return '请选择允许读取的内容'
    if(f.rows.some((r,i)=>f.chosen.has(i)&&!r[1].trim()))return '所选页无文字，请识别或取消选择'
    return ''
  }
  const meta=f=>f.originalTarget?'PDF 原文件 · '+f.rows.length+' 页':f.pathOnly?'仅发送路径':f.image?f.width+' × '+f.height:f.media?'本地预览':f.unit?f.chosen.size+'/'+f.rows.length+' '+f.unit:fmt(f.body.length)+' 字 · '+fmt(f.lines)+' 行'
  const glyph=f=>f.error?'circle-alert':f.pending?'loader-circle':f.pathOnly?'file':f.media?'play':({xlsx:'table-2',csv:'table-2',tsv:'table-2',pdf:'file-text',pptx:'presentation',docx:'file-text',epub:'book-open',zip:'file-archive',txt:'file-text',md:'file-text'})[ext(f.name)]||'file-code'
  function fileLabel(node,f){
    const index=f.quote?files.filter(t=>t.quote).indexOf(f):-1
    node.append(icon(index<0?glyph(f):'quote'),el('span','att-label',index<0?f.name:'引用 '+(index+1)))
  }
  const editor=createReferenceEditor(requestRemoval,f=>previews.get(f)?.dirty())
  const rail=el('div','att-rail')
  function arrow(direction,title){
    const b=button('chevron-'+(direction<0?'left':'right'),'',()=>{
      rail.scrollBy({left:direction*rail.clientWidth*.8,behavior:document.body.classList.contains('motion')?'smooth':'instant'})
    })
    b.className='att-arrow';b.ariaLabel=title
    return b
  }
  const back=arrow(-1,'查看前面的附件'),next=arrow(1,'查看后面的附件')
  function edges(){
    back.hidden=rail.scrollLeft<=1
    next.hidden=rail.scrollLeft+rail.clientWidth>=rail.scrollWidth-1
  }
  rail.onscroll=edges
  new ResizeObserver(edges).observe(rail)
  tray.addEventListener('wheel',e=>{
    if(e.ctrlKey||!e.deltaY||Math.abs(e.deltaX)>=Math.abs(e.deltaY)||rail.scrollWidth<=rail.clientWidth)return
    e.preventDefault()
    rail.scrollLeft+=e.deltaY*(e.deltaMode===1?20:e.deltaMode===2?rail.clientWidth:1)
  },{passive:false})
  const pictureCard=f=>f.image||f.pending&&kind(f.name)==='image'
  const quoteBar=el('details','draft-quotes')
  quoteBar.id='draft-quotes'
  by('attachments').before(quoteBar)
  function quoteMessage(c,key,text,role){
    if(opening||submitting||!ready)return note('请等待会话就绪')
    if(!text?.trim())return note('没有可引用的文字')
    if(files.some(f=>f.quote?.text===text))return note('这段文字已引用')
    const quote={source:{id:c.id,mode:c.mode,title:c.title||'当前会话'},key,text,role}
    return add([source('引用消息.txt',text)],{private:true,quote})
  }
  function renderQuotes(){
    const refs=files.filter(f=>f.quote)
    quoteBar.hidden=!refs.length
    quoteBar.replaceChildren()
    if(!refs.length)return
    const total=refs.reduce((n,f)=>n+bytes(f.quote.text),0)
    quoteBar.append(el('summary','','引用 '+refs.length+' 条 · 约 '+fmt(Math.ceil(total*.4))+' Token'))
    const owner=chat.id
    const canEdit=()=>!opening&&!submitting&&chat?.id===owner&&ready
    for(const [i,f] of refs.entries()){
      const {source:c,key,text,role}=f.quote
      const item=el('details','draft-quote')
      item.attachment=f
      const name=(i+1)+' · '+c.title+' · '+(role==='user'?'我':'助手')
      item.append(el('summary','',name+'　'+text.slice(0,70)),el('pre','context-copy',text))
      const move=delta=>{
        if(!canEdit())return
        const from=files.indexOf(f),to=files.indexOf(refs[i+delta])
        if(from<0||to<0)return
        const other=files[to]
        ;[f.offset,other.offset]=[other.offset,f.offset]
        files[from]=other;files[to]=f;cards()
      }
      const line=el('div','draft-quote-actions')
      if(key)line.append(button('arrow-up-right','查看原文',()=>favoritesUI.follow(c,key,{text},owner).catch(fail)))
      if(i)line.append(button('arrow-up','上移',()=>move(-1)))
      if(i+1<refs.length)line.append(button('arrow-down','下移',()=>move(1)))
      line.append(button('x','移除',()=>{if(canEdit())remove(f)}))
      item.append(line);quoteBar.append(item)
    }
    quoteBar.append(button('trash-2','清空引用',()=>{
      if(!canEdit())return
      for(const f of refs){const i=files.indexOf(f);if(i>=0)files.splice(i,1)}
      cards()
    }))
  }
  function cards(added=[]){
    displayScope()
    window.piWorkspace?.syncAttachments()
    for(let i=files.length-1;i>=0;i--)if(files[i].duplicate)files.splice(i,1)
    renderQuotes()
    const issues=files.filter(t=>!t.pending&&problem(t)).length
    countButton.hidden=files.length<2&&!issues
    countButton.replaceChildren(icon(issues?'circle-alert':'paperclip'),el('span','',String(files.length)))
    countButton.classList.toggle('invalid',!!issues)
    countButton.ariaLabel='管理 '+files.length+' 个附件'+(issues?' · '+issues+' 项需处理':'')
    const focus=document.activeElement
    const previous=focus?.closest('.att-card')?.attachment
    const scroll=rail.scrollLeft
    const pictures=[],documents=[]
    for(const f of files){
      const card=el('span','att-card'),issue=problem(f)
      card.attachment=f
      const open=button(null,'',()=>preview(f))
      open.className='att-open'
      open.dataset.tip=[f.name,size(f.size),issue||'就绪 · '+meta(f),f.pathOnly?f.path:f.path?.startsWith('pi-attachment:/')?'仅引用草稿副本':f.path&&'按需读取 · '+f.path].filter(Boolean).join(' · ')
      open.ariaLabel='预览 '+open.dataset.tip
      card.append(open)
      if(pictureCard(f)){
        pictures.push(card)
        card.classList.add('att-picture')
        if(f.image){
          open.append(Object.assign(el('img',''),{src:f.thumb,alt:''}))
          const options=button('ellipsis','',()=>preview(f))
          options.className='att-options'
          options.ariaLabel='图片详情和识别文字 · '+f.name;options.dataset.tip='图片详情和识别文字'
          card.append(options)
          if(issue)open.append(icon('circle-alert'))
        }else open.append(icon('loader-circle'))
      }else{
        card.contentEditable='false'
        card.onmousedown=e=>e.preventDefault()
        documents.push(card)
        fileLabel(open,f)
        if(isPdf(f))open.append(el('small','att-method',f.originalTarget?'原文件':f.chosen.size+' / '+f.rows.length+' 页 · 文字'))
      }
      card.classList.toggle('invalid',!!issue&&!f.pending)
      const x=button('x','',()=>requestRemoval(f))
      x.className='att-x';x.ariaLabel='移除附件 · '+f.name;x.dataset.tip='移除附件'
      card.append(x)
    }
    if(!pictures.length)tray.replaceChildren()
    else if(!rail.isConnected)tray.append(back,rail,next)
    rail.replaceChildren(...pictures)
    editor.show(documents,added)
    if(previous){
      const current=[...pictures,...refInput.children].find(n=>n.attachment===previous)
      current?.querySelector('.'+focus.className)?.focus({preventScroll:true})
    }
    rail.scrollLeft=added.some(pictureCard)?rail.scrollWidth:scroll
    edges()
    update()
    personal.keep()
    if(info&&chat)insights.draw()
  }
  let queue=Promise.resolve()
  async function picture(f){
    const bitmap=await createImageBitmap(f.file)
    try{
      f.width=bitmap.width;f.height=bitmap.height
      if(f.width*f.height>32000000)throw Error('图片超过 3200 万像素，请缩小后重试')
      const c=el('canvas','')
      const scale=Math.min(1,96/Math.max(f.width,f.height))
      c.width=Math.max(1,Math.round(scale*f.width));c.height=Math.max(1,Math.round(scale*f.height))
      c.getContext('2d').drawImage(bitmap,0,0,c.width,c.height)
      f.thumb=c.toDataURL('image/png')
      const mime={png:'png',jpg:'jpeg',jpeg:'jpeg',webp:'webp',gif:'gif'}[ext(f.name)]
      if(mime){
        const head=new Uint8Array(await f.file.slice(0,12).arrayBuffer())
        const signature=String.fromCharCode(...head)
        if(!({png:signature.startsWith('\x89PNG'),jpeg:head[0]===255&&head[1]===216,gif:signature.startsWith('GIF8'),webp:signature.slice(8)==='WEBP'})[mime])throw Error('图片格式与扩展名不符')
        f.image=await new Promise((resolve,reject)=>{
          const reader=new FileReader()
          reader.onload=()=>resolve('data:image/'+mime+';base64,'+reader.result.split(',')[1])
          reader.onerror=()=>reject(Error('无法读取图片'))
          reader.readAsDataURL(f.file)
        })
      }else{
        c.width=f.width;c.height=f.height;c.getContext('2d').drawImage(bitmap,0,0)
        const url=c.toDataURL('image/png')
        if(!url.startsWith('data:image/'))throw Error('图片转换失败')
        const length=Math.ceil(url.split(',')[1].length*.75)
        if(length>info.attachmentLimit.bytes)throw Error('转为 PNG 后超限，请缩小图片')
        f.size=Math.max(f.file.size,length);f.image=url
      }
    }finally{bitmap.close()}
  }
  async function replacement(file){
    const f={...fileInfo(file),private:true,group:[]}
    await parse(f)
    if(f.error)throw Error(f.error)
    if(f.image)return {name:f.name,image:{type:'image',mimeType:f.image.slice(5,f.image.indexOf(';')),data:f.image.split(',')[1]}}
    if(problem(f))throw Error(problem(f)+'，请先在输入框处理后另行发送')
    return {name:f.name,body:f.body,size:f.size,path:f.path||referencePath(file),pathOnly:f.pathOnly}
  }
  function parse(f){
    f.pending=true;f.error=''
    const task=async()=>{
      try{
        let data
        if(f.pathOnly)f.hash='path:'+f.path
        else{
          if(!kind(f.name))throw Error('此格式仅支持发送路径，未获取到本地路径，请从磁盘选择文件')
          if(!f.file.size)throw Error('文件为空')
          if(f.file.size>info.attachmentLimit.bytes)throw Error('超过当前附件上限，请调整后重试')
          data=new Uint8Array(await f.file.arrayBuffer())
          f.hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data))).join('.')
        }
        const peers=files.includes(f)?files:f.group
        if(peers.some(t=>t!==f&&t.hash===f.hash&&!t.error)){
          f.duplicate=true
          if(files.includes(f)){remove(f);note(f.name+(f.pathOnly?' · 已跳过重复路径':' · 已跳过重复内容'))}
          return
        }
        if(kind(f.name)==='image')await picture(f)
        else if(kind(f.name)==='media')f.media=true
        else if(!f.pathOnly){
          if(f.quote)f.rows=[['',f.quote.text]]
          else Object.assign(f,await call('attachmentParse',{name:f.sourceCode?'source.txt':f.name,bytes:data}))
          f.chosen=new Set()
          f.rows.forEach((r,i)=>{
            if(ext(f.name)!=='zip'&&(f.unit!=='种视图'||!i)&&r[1].trim())f.chosen.add(i)
          })
          if(f.unit==='页'&&f.chosen.size!==f.rows.length){
            f.chosen.clear()
            f.warning+=' 有空白或扫描页，请明确选择要发送的页。'
          }
          if(Array.isArray(f.restoreSelection)){
            f.chosen=new Set(f.restoreSelection.filter(i=>Number.isInteger(i)&&i>=0&&i<f.rows.length))
            delete f.restoreSelection
          }
          updateBody(f)
        }
      }catch(e){f.error=providerError(e)}
      finally{
        delete f.group
        f.pending=false
        if(files.includes(f))cards()
      }
    }
    queue=queue.then(task,task)
    pending.set(f,queue)
    return queue
  }
  function disabledNotice(){
    const message=el('span','attachment-disabled','附件已关闭。')
    const go=button(null,'前往交互与限制',()=>{
      settings('interaction')
      const toggle=by('feature-attachments')
      toggle?.scrollIntoView({block:'center'})
      toggle?.focus({preventScroll:true})
    })
    go.dataset.tip='设置 → 通用 → 交互与限制 → 文件与图片附件'
    message.append(go)
    note(message)
  }
  function add(items,options={}){
    if(!features.enabled('attachments'))return disabledNotice()
    if(!ready||submitting)return note('请等待会话就绪后再添加')
    const rejected=[],added=[],{offset,next}=options.position||editor.insertion()
    for(const file of items){
      const name=options.paths?.get(file)||file.name
      if(files.length>=32){rejected.push(name+' · 每次最多 32 项');continue}
      const f={...fileInfo(file,name),pending:true,restoreSelection:options.restoreSelection,sessionOnly:options.sessionOnly===true,private:options.private,sourceCode:options.sourceCode,editable:options.editableFiles?.has(file)??options.editable,group:files}
      if(options.quote)f.quote=options.quote
      if(options.citations)f.citations=options.citations
      if(!f.pathOnly&&attachmentSize(files)+file.size>info.attachmentLimit.bytes){rejected.push(name+' · 超过 '+info.attachmentLimit.mb+' MB');continue}
      if(kind(name)!=='image'){
        f.offset=offset
        f.path??=referencePath(file)
      }
      if(next&&files.includes(next)&&f.offset!=null)files.splice(files.indexOf(next),0,f)
      else files.push(f)
      added.push(f)
    }
    if(rejected.length){
      note(rejected[0]+(rejected.length>1?' 等 '+rejected.length+' 项':''))
      by('notice').append(button(null,'详情',()=>{
        const {d,body}=panel('未添加的文件')
        body.append(...rejected.map(t=>el('div','',t)));d.showModal()
      }))
    }else if(added.length)note()
    if(added.length)cards(added)
    for(const f of added)parse(f)
    return queue.then(()=>added.filter(f=>!f.duplicate))
  }
  function estimate(raw){
    const question=raw||(files.length?'请分析附件。':'')
    const composed=uxRules.compose(question,files.filter(f=>!f.pending&&(f.image||typeof f.body==='string')),raw).message
    const extra=Math.max(0,bytes(composed)-bytes(question))
    const images=files.filter(f=>f.image).length*2048+files.filter(f=>f.originalTarget).reduce((n,f)=>n+originalCost(f),0)
    const base=bytes(raw||(files.length?'请分析附件。':''))
    const message=Math.ceil(base*.4),total=Math.ceil((base+extra)*.4)+images+16
    return {message,total,attachments:total-message-16}
  }
  function meter(rows,line,b,n,max){
    if(!input.value.trim()&&!files.length)return
    const t=estimate(input.value.trim())
    const next=(n||0)+t.total
    rows.splice(3,0,line('本轮消息估计',fmt(t.message)),line('附件估计',files.some(f=>f.pending)?'解析中':fmt(t.attachments)),
      line('本轮合计（含开销）',fmt(t.total)+' Token'))
    if(files.some(problem))rows.splice(6,0,line('附件状态','请先处理提示'))
    else if(next>max)rows.splice(6,0,line('窗口不足','请减少内容或调大窗口'))
    const estimateLabel='本轮约 '+fmt(t.total)+' Token'
    b.dataset.tip+='\n'+estimateLabel
    b.ariaLabel+=' · '+estimateLabel
  }
  function adjust(){
    if(by('context-ring').hidden)return settings()
    by('context-card').showPopover({source:by('context-ring')})
    by('context-card').querySelector('.quick-window').open=true
  }
  function warn(message){
    note(message)
    if(files.length)by('notice').append(button(null,'管理附件',manage))
    by('notice').append(button(null,'调整窗口',adjust))
    if(!/窗口|上下文|Token/i.test(message?.textContent||message))return
    const owner=chat.id
    const recheck=async()=>{
      if(chat.id!==owner||busy||!ready||!model)return
      if(files.some(f=>f.pending))return note('请等待附件解析完成')
      const draft=input.value.trim(),total=estimate(draft).total,target=model
      try{
        const result=await call('previewModel',{chatId:owner,provider:model.provider,id:model.id,total,draft,retrieval:retrieval.get(owner)})
        if(chat.id!==owner||target!==model||input.value.trim()!==draft||estimate(draft).total!==total)return
        const parts='本轮及必要提示约 '+result.fixed+'，历史约 '+Math.max(0,result.input-result.fixed)+'，回复预留 '+result.reserve+' Token'
        if(result.shortfall)warn(parts+'，预计缺口 '+result.shortfall+' Token')
        else note(parts+'。预计可发送，草稿已保留。')
      }catch(e){fail(e)}
    }
    by('notice').append(button(null,'保留原文',()=>piWorkspace.context()),button(null,'更换模型',()=>by('model').click()),button(null,'重新检查',recheck))
  }
  function validate(){
    const pendingEdit=files.find(f=>previews.get(f)?.dirty())
    if(pendingEdit){
      note(pendingEdit.name+' · 请先应用修改，或关闭预览放弃修改后再发送')
      void preview(pendingEdit)
      return false
    }
    if(personal.pendingFiles()?.length){note('请先核对草稿附件，或移除不再需要的附件');return false}
    const f=files.find(problem)
    if(f){
      note(f.name+' · '+problem(f))
      by('notice').append(button(null,'处理附件',()=>preview(f)))
      if(!files.some(t=>t.pending)&&files.some(t=>!problem(t))){
        by('notice').append(button(null,'仅保留就绪项',()=>{files=files.filter(t=>!problem(t));cards();note()}))
      }
      return false
    }
    return true
  }
  function remember(id,raw,selected,tags=[]){
    if(!selected.length&&!tags.length)return
    sent.set(id,{raw,selected,tags})
  }
  function recover(id,failed){
    const item=sent.get(id)
    if(!item)return
    if(failed&&(chat.id!==id||opening&&!item.failed)){item.failed=true;return}
    if(!failed){sent.delete(id);return}
    item.failed=true
    if(!input.value&&!files.length&&!slashMenu.tags.length){sent.delete(id);input.value=item.raw;files=item.selected;slashMenu.restore(item.tags);cards()}
    else{
      note('上次请求失败，当前草稿已保留')
      by('notice').append(button(null,'找回附件',()=>{
        if(chat.id!==id||sent.get(id)!==item)return
        sent.delete(id)
        for(const t of item.selected)if(!files.some(f=>f.hash===t.hash))files.push(t)
        cards();note('已恢复上次选择，请核对后发送')
      }))
    }
  }
  function hasFailed(){return [...sent.values()].some(t=>t.failed)}
  function resume(id){if(sent.get(id)?.failed)recover(id,true)}
  const pdfTarget=(m=model)=>m?.api==='openai-responses'&&m.input?.includes('image')&&m.baseUrl?
    JSON.stringify([m.provider,m.id,m.baseUrl]):null
  const isPdf=f=>ext(f.name)==='pdf'&&!!f.rows?.length&&!!f.file
  const originalCost=f=>2048*f.rows.length+Math.ceil(bytes(f.rows.map(r=>r[1]).join('\n'))*.4)
  function original(f){
    const target=pdfTarget()
    if(!target||!isPdf(f)||f.chosen.size&&f.chosen.size!==f.rows.length)throw Error('不能将局部选区改为原文件')
    const name=f.name.split(/[\\/]/).pop()
    return {...f,name,private:true,originalTarget:target,path:referencePath(source(name,'')),
      body:'本轮发送 PDF 原文件 · '+f.rows.length+' 页。历史记录不保存原文件，若需再次发送请重新添加。'}
  }
  async function originals(selected){
    const result=[]
    for(const f of selected)if(f.originalTarget){
      if(problem(f))throw Error(problem(f))
      const data=await f.file.arrayBuffer()
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data))).join('.')
      if(hash!==f.hash)throw Error('PDF 内容已变化，请重新添加')
      result.push({name:f.name,path:referencePath(source(f.name,'')),target:f.originalTarget,cost:originalCost(f),data:new Uint8Array(data)})
    }
    return result.length?result:undefined
  }
  async function pageParts(f,rows,plan,valid,room,slots){
    const texts=rows.filter((r,i)=>plan[i]&&plan[i]!=='image')
    const images=plan.filter(m=>m==='image'||m==='both').length
    if(images&&!vision())throw Error('当前模型无法接收图片')
    if(images+Number(!!texts.length)>slots)throw Error('最多 32 个附件，请减少页数')
    const parts=[]
    if(texts.length)parts.push(source(f.name+' · 文字 '+texts.length+' 页.txt',texts.map(([label,text])=>'['+label+']\n'+text).join('\n\n')))
    for(const [i,mode] of plan.entries()){
      if(!mode||mode==='text')continue
      if(!valid())throw Error('草稿已变化，请重新选择')
      const canvas=await pdfPage(f.file,i)
      const blob=await new Promise(r=>canvas.toBlob(r,'image/png'))
      canvas.width=canvas.height=0
      if(!blob)throw Error('第 '+(i+1)+' 页转换失败')
      parts.push(new File([blob],f.name+' · 第 '+(i+1)+' 页.png',{type:'image/png'}))
      if(attachmentSize(parts)>room)throw Error('图片超出附件上限，请减少页数')
    }
    return parts
  }
  async function preparePart(f,file){
    const item={...fileInfo(file),private:true,allowReuse:(!f.private||f.allowReuse)&&!f.sessionOnly,group:[]}
    if(kind(file.name)!=='image'){
      item.path=referencePath(file);item.offset=f.offset??0;item.editable=true
    }
    await parse(item)
    if(problem(item))throw Error(problem(item))
    return item
  }
  function compatible(f,mode){
    if(f.pending||f.error||previews.get(f)?.dirty()||!f.rows||!f.file)return false
    if(mode==='original')return isPdf(f)&&!!pdfTarget()&&(!f.chosen.size||f.chosen.size===f.rows.length)
    if(!f.chosen.size||[...f.chosen].some(i=>!f.rows[i]?.[1].trim()))return false
    if(mode==='text')return (!!f.unit||kind(f.name)==='document')&&!f.citations?.length
    return vision()&&isPdf(f)
  }
  async function convertBatch(targets,mode,valid,progress){
    const result=new Map(),texts=new Set()
    let room=info.attachmentLimit.bytes-attachmentSize(files)+attachmentSize(targets)
    let slots=32-files.length+targets.length
    for(const f of targets){
      if(!valid()||!compatible(f,mode))throw Error('附件或模型已变化，请重新选择')
      progress(f)
      const items=[]
      if(mode==='original')items.push(original(f))
      else{
        const plan=f.rows.map((_,i)=>f.chosen.has(i)?mode:null)
        const parts=isPdf(f)?await pageParts(f,f.rows,plan,valid,room,slots):
          [source(f.name+' · 提取文字.txt',f.rows.map(([title,text],i)=>f.chosen.has(i)?(f.unit?'['+title+']\n':'')+text:'').filter(Boolean).join('\n\n'))]
        for(const part of parts){
          if(!valid())throw Error('草稿已变化，请重新选择')
          const item=await preparePart(f,part)
          if(files.some(other=>!targets.includes(other)&&other.hash===item.hash&&!other.error))throw Error('转换结果与其他附件重复')
          if(!item.image){
            if(texts.has(item.hash))throw Error('多个附件的提取文字相同，请分别核对')
            texts.add(item.hash)
          }
          items.push(item)
        }
      }
      room-=attachmentSize(items);slots-=items.length
      if(room<0||slots<0)throw Error('转换后超出附件数量或大小限制')
      result.set(f,items)
    }
    if(!valid()||targets.some(f=>!compatible(f,mode)))throw Error('附件或模型已变化，请重新选择')
    const next=files.flatMap(f=>result.get(f)||[f])
    if(attachmentSize(next)>info.attachmentLimit.bytes||next.length>32)throw Error('转换后超出附件限制')
    files.splice(0,files.length,...next)
    cards([...result.values()].flat())
  }
  function manage(){
    const {d,body,footer,error}=panel('管理附件')
    const owner=chat.id,selected=new Set()
    const methods=[['text','提取文字']]
    if(vision())methods.push(['image','页面图片'],['both','图文组合'])
    if(pdfTarget())methods.push(['original','PDF 原文件'])
    const method=formSelect('批量发送方式',methods,'text')
    const summary=el('small','att-hint')
    const apply=label('应用到所选',async()=>{
      const list=files.slice(),targets=list.filter(f=>selected.has(f)&&compatible(f,method.value))
      if(!targets.length)return
      const mode=method.value,target=pdfTarget()
      const valid=()=>d.open&&chat.id===owner&&ready&&!submitting&&pdfTarget()===target&&files.length===list.length&&list.every((f,i)=>files[i]===f)
      body.inert=footer.inert=true;error.textContent=''
      try{
        if(mode==='original'&&!await ask('sendOriginalPdf',targets.map(f=>f.name).join('、')))return
        await convertBatch(targets,mode,valid,f=>summary.textContent='正在处理 '+f.name)
        d.close();note('已调整 '+targets.length+' 个附件，请核对草稿后发送')
      }catch(e){draw();error.textContent=providerError(e)+' · 原附件已保留'}
      finally{body.inert=footer.inert=false}
    })
    const all=button('list-checks','选择兼容项',()=>{
      selected.clear()
      for(const f of files)if(compatible(f,method.value))selected.add(f)
      draw()
    })
    method.onchange=()=>{selected.clear();error.textContent='';draw()}
    function draw(){
      const multi=files.some(f=>(f.unit||kind(f.name)==='document')&&f.rows&&f.file&&!f.citations?.length)
      const allowed=files.filter(f=>compatible(f,method.value))
      function update(){
        const n=allowed.filter(f=>selected.has(f)).length
        apply.disabled=!n;all.disabled=!allowed.length
        summary.textContent='已选 '+n+' / '+allowed.length+' 个兼容附件 · '+(method.value==='original'?'包含完整 PDF 和元数据':'仅转换已选范围，未勾选的附件保持不变')
      }
      body.replaceChildren(el('small','',files.length+' 项 · '+size(attachmentSize(files))+' / '+info.attachmentLimit.mb+' MB · 约 '+fmt(estimate(input.value.trim()).attachments)+' Token'))
      apply.hidden=!multi
      if(multi)body.append(row(method,all),summary)
      for(const f of files){
        const x=button('x','',async()=>{if(await requestRemoval(f))draw()});x.ariaLabel='移除 '+f.name
        const open=button(glyph(f),f.name,()=>{d.close();preview(f)})
        open.className='att-grow'
        const status=previews.get(f)?.dirty()?'请先应用修改':problem(f)||meta(f)
        const line=row(open,el('small','',status),x)
        if(multi){
          const check=el('input','')
          check.type='checkbox';check.ariaLabel='批量选择 '+f.name
          check.disabled=!allowed.includes(f);check.checked=!check.disabled&&selected.has(f)
          check.onchange=()=>{if(check.checked)selected.add(f);else selected.delete(f);update()}
          line.prepend(check)
        }
        body.append(line)
      }
      update()
    }
    footer.append(button('settings-2','调整窗口',()=>{d.close();adjust()}),button(null,'完成',()=>d.close()),apply)
    draw();d.showModal()
  }
  async function ocr(image){
    const c=el('canvas',''),w=image.naturalWidth||image.width,h=image.naturalHeight||image.height
    const k=Math.min(1,2600/Math.max(w,h))
    c.width=Math.round(w*k);c.height=Math.round(h*k)
    const ctx=c.getContext('2d')
    ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height)
    ctx.drawImage(image,0,0,c.width,c.height)
    return call('attachmentOcr',c.toDataURL('image/png').split(',')[1])
  }
  async function pdfPage(file,index){
    const pdf=await import('../node_modules/pdfjs-dist/build/pdf.mjs')
    pdf.GlobalWorkerOptions.workerSrc=new URL('../node_modules/pdfjs-dist/build/pdf.worker.mjs',location.href).href
    const task=pdf.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,disableFontFace:false,maxImageSize:24000000,stopAtErrors:true,useSystemFonts:true,
      cMapUrl:new URL('../node_modules/pdfjs-dist/cmaps/',location.href).href,cMapPacked:true,
      standardFontDataUrl:new URL('../node_modules/pdfjs-dist/standard_fonts/',location.href).href})
    try{
      const page=await (await task.promise).getPage(index+1)
      const box=page.getViewport({scale:1})
      const viewport=page.getViewport({scale:Math.min(3,2400/Math.max(box.width,box.height))})
      const c=el('canvas','att-sheet')
      c.width=viewport.width;c.height=viewport.height
      await page.render({canvasContext:c.getContext('2d'),viewport}).promise
      return c
    }catch(e){throw Error('第 '+(index+1)+' 页无法完整渲染，请检查文件或降低扫描分辨率')}
    finally{await task.destroy()}
  }
  async function preview(f){
    if(!files.includes(f))return
    if(f.quote){
      const item=[...quoteBar.children].find(t=>t.attachment===f)
      if(item){quoteBar.open=item.open=true;item.scrollIntoView({block:'nearest'})}
      return
    }
    if(f.pending)await pending.get(f)
    if(!files.includes(f))return
    if(window.piWorkspace?.previewTab&&!document.querySelector('dialog:modal'))
      return window.piWorkspace.previewTab(f,f.name,glyph(f),tab=>drawPreview(f,tab),true)
    return drawPreview(f)
  }
  function drawPreview(f,tab){
    const {d,body,footer,error}=panel(f.name,tab)
    const owner=chat.id
    d.classList.add('attachment-preview')
    let preparing=false,processing=0,edited=()=>false
    if(tab){
      tab.dirty=()=>!tab.closed&&(preparing||processing>0||edited())
      previews.set(f,tab)
      d.addEventListener('close',()=>{if(previews.get(f)===tab)previews.delete(f)},{once:true})
    }
    async function swap(parts){
      if(preparing)throw Error('正在生成附件')
      preparing=true
      const valid=()=>d.open&&chat.id===owner&&ready&&!submitting&&files.includes(f)
      const batch=[],limit=()=>files.length-1+parts.length<=32&&attachmentSize(files)-f.size+parts.reduce((n,p)=>n+p.size,0)<=info.attachmentLimit.bytes
      try{
        if(!valid()||!parts.length)throw Error('草稿已变化，请重新打开')
        if(!limit())throw Error('选区超出附件数量或大小限制，请减少内容')
        for(const file of parts){
          const item=await preparePart(f,file)
          if(!valid())return
          batch.push(item)
        }
        if(!valid())return
        if(!limit())throw Error('附件总量超限，请减少内容')
        if(batch.some(item=>files.some(other=>other!==f&&!other.error&&other.hash===item.hash)))
          throw Error('与草稿中的其他附件重复，已保留原附件')
        files.splice(files.indexOf(f),1,...batch)
        d.close();cards(batch)
      }finally{preparing=false}
    }
    const issue=problem(f)
    const hint=el('small','att-hint',[ext(f.name).toUpperCase(),size(f.size),issue||(f.unit?'共 '+f.rows.length+' '+f.unit:meta(f)),f.image?(vision()?'发送图片':'仅供预览'):f.media?'不发送原文件':f.rows?(f.path?.startsWith('pi-attachment:/')?'本地副本':'原文件 · '+f.path):''].filter(Boolean).join(' · '))
    if(f.originalTarget)hint.textContent=meta(f)+' · 包含全部页面，应用选区将替换原文件'
    body.before(hint)
    const saved=modelOriginals.get(f)
    if(saved){
      const restore=button('rotate-ccw','恢复转换前的附件',()=>{
        if(chat.id!==owner||!files.includes(f)||submitting||edited())return note('请先保存当前编辑')
        if(saved.originalTarget&&saved.originalTarget!==pdfTarget()||saved.image&&!vision())return note('请先切回兼容的原模型')
        if(attachmentSize(files)-f.size+saved.size>info.attachmentLimit.bytes)return note('恢复后附件超过大小上限')
        files.splice(files.indexOf(f),1,saved)
        d.close();cards([saved])
      })
      body.before(restore)
    }
    if(f.file&&!f.error&&!f.pending&&(f.image||f.rows?.length)&&(!f.private||f.allowReuse)&&!f.pathOnly&&!f.media&&!f.originalTarget){
      const check=el('input',''),policy=el('label','att-row')
      check.type='checkbox';check.checked=!!f.sessionOnly
      check.onchange=()=>{f.sessionOnly=check.checked;personal.keep()}
      policy.append(check,'仅本会话使用')
      const saveCopy=button('save','另存原件供复用',async()=>{
        if(saveCopy.disabled)return
        saveCopy.disabled=true
        delete saveCopy.dataset.wholeFile
        const valid=()=>d.open&&owner===chat.id&&files.includes(f)&&!f.sessionOnly&&!f.error&&!f.pending&&(f.image||f.rows?.length)&&!edited()&&
          (!f.rows||f.chosen.size===f.rows.length)
        try{
          if(!valid())throw Error('仅完整且未修改的附件可以另存原件')
          const bytes=new Uint8Array(await f.file.arrayBuffer())
          const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join('.')
          if(hash!==f.hash||!valid())throw Error('文件或选区已变化，请重新打开')
          await call('attachmentHistory',{id:owner,op:'saveCopy',name:f.name.split(/[\\/]/).pop(),bytes})
          error.textContent=''
          saveCopy.querySelector('span').textContent='已另存 · 可在最近使用中清理'
        }catch(e){error.textContent=providerError(e);saveCopy.dataset.wholeFile='';saveCopy.disabled=false}
      })
      saveCopy.dataset.wholeFile=''
      saveCopy.title='加密保存在本机，独立于会话，最大 10 MB'
      body.before(row(policy,...(f.size<=10*1024**2?[saveCopy]:[])))
    }
    const del=button('trash-2','移除',async()=>{if(await requestRemoval(f))d.close()})
    footer.append(del)
    const action=(glyph,title,fn)=>button(glyph,title,async e=>{
      const b=e.currentTarget
      b.disabled=true;error.textContent='';processing++
      try{await fn()}catch(e){error.textContent=providerError(e)}finally{processing--;b.disabled=false}
    })
    if(tab)d.addEventListener('click',e=>{if(!d.open||submitting){e.preventDefault();e.stopImmediatePropagation()}},true)
    if(f.error||f.pending){
      body.append(el('p','',issue))
      if(f.pending)pending.get(f)?.then(()=>{if(d.open){d.close();preview(f)}})
      else footer.append(label('重试',()=>{d.close();f.group=files;parse(f);cards()}))
    }else if(f.pathOnly){
      body.append(el('p','','此格式暂不支持解析。仅发送路径会向模型服务提供下方完整路径，不上传文件内容。'),el('pre','',f.path))
      if(!f.pathApproved)footer.append(label('允许仅发送路径',()=>{
        if(!d.open||submitting||chat.id!==owner||!files.includes(f))return
        f.pathApproved=true;d.close();cards()
      }))
    }else if(f.media){
      const video=/\.(mp4|webm|mov)$/i.test(f.name)
      const player=el(video?'video':'audio','')
      player.controls=true;player.src=URL.createObjectURL(f.file)
      player.onerror=()=>error.textContent='当前系统无法播放，请转换编码或添加字幕文件'
      if(tab)d.addEventListener('deactivate',()=>player.pause())
      body.append(player,el('small','','Pi 当前仅支持文字和图片。可添加 SRT 或 VTT 字幕'+(video?'，或用当前帧替换视频。':'。')))
      d.addEventListener('close',()=>{player.pause();URL.revokeObjectURL(player.src)})
      if(video)footer.append(action('camera','改用当前帧',async()=>{
        const c=el('canvas','')
        if(!player.videoWidth)throw Error('请先播放视频')
        c.width=player.videoWidth;c.height=player.videoHeight
        c.getContext('2d').drawImage(player,0,0)
        const blob=await new Promise(r=>c.toBlob(r))
        if(d.open&&blob)await swap([new File([blob],f.name+'.png',{type:'image/png'})])
      }))
    }else if(f.image){
      const img=el('img','att-image')
      img.src=f.image;img.alt=f.name;img.onclick=()=>img.classList.toggle('enlarged')
      body.append(img)
      footer.append(button('zoom-in','缩放',()=>img.click()),
        action('crop','裁剪',()=>cropAttachment({panel,label,id:chat.id,src:f.image,accept:file=>swap([file])})),action('scan-text','识别文字',async()=>{
        const text=await ocr(img)
        if(d.open)editText(text,f.name+'.txt')
      }))
    }else{
      const chosen=new Set(f.chosen),rows=f.rows.map(r=>[...r])
      let current=0,version=0,partial=null,changes=0
      function picked(part){
        const name=[f.name,f.unit?rows[current][0]:null,part.label].filter(Boolean).join(' · ')
        return {name:name+'.txt',body:'['+name+']\n'+part.text}
      }
      const applyPart=part=>{
        const item=picked(part)
        return swap([source(item.name,item.body)])
      }
      const disk=!f.private&&f.file&&localPath(f.file)
      if(disk&&chosen.size===rows.length&&!f.originalTarget){
        const paths=el('input',''),browser=el('input','')
        paths.type=browser.type='checkbox'
        paths.checked=f.path===disk;browser.checked=!!f.allowBrowser
        browser.disabled=!paths.checked
        const policy=row()
        for(const [field,title] of [[paths,'附带本地路径'],[browser,'允许浏览器引用原件']]){
          const l=el('label','att-row')
          l.append(field,title);policy.append(l)
        }
        policy.dataset.wholeFile=''
        policy.title=disk
        body.append(policy)
        paths.onchange=browser.onchange=()=>{
          if(!d.open||submitting||!files.includes(f))return
          if(!paths.checked)browser.checked=false
          browser.disabled=!paths.checked
          f.path=paths.checked?disk:referencePath(f.file)
          f.allowBrowser=browser.checked
          hint.textContent=originalHint=paths.checked?'发送完整路径 · '+disk:'仅引用草稿副本 · '+f.name
          cards()
        }
      }
      let originalHint=hint.textContent
      function changed(next){
        partial=next
        hint.textContent=partial?'应用选区后，仅将这部分内容作为独立副本加入草稿。':originalHint
        resetPart.hidden=!partial
        list.inert=!!partial
        for(const control of toolbar.querySelectorAll('button'))control.disabled=!!partial
        for(const control of content.querySelectorAll('.att-page-options'))control.inert=!!partial
        for(const control of d.querySelectorAll('button[data-whole-file]'))control.disabled=!!partial
        for(const policy of body.querySelectorAll('div[data-whole-file]'))policy.inert=!!partial||chosen.size!==rows.length
        const primary=footer.querySelector('.primary span')
        if(primary)primary.textContent=partial?'应用当前选区':f.unit?'应用选择':'完成'
        if(f.unit&&partial){summary.textContent='仅引用当前选区，其他内容不加入草稿';summary.dataset.tip=summary.textContent}
        else if(f.unit)infoText()
      }
      const pdf=ext(f.name)==='pdf',pageModes=rows.map(()=> 'text')
      edited=()=>!!partial||chosen.size!==f.chosen.size||[...chosen].some(i=>
        !f.chosen.has(i)||pageModes[i]!=='text'||rows[i][1]!==f.rows[i][1])
      const usesImage=i=>pdf&&pageModes[i]!=='text'
      const usesText=i=>!pdf||pageModes[i]!=='image'
      const content=el('div','att-content'),list=el('div','att-sections')
      const summary=el('small','')
      const multi=!!f.unit,html=f.unit==='种视图'
      const infoText=()=>{
        const selections=rows.filter((r,i)=>chosen.has(i)).map(r=>r[0])
        summary.textContent='允许读取 '+chosen.size+'/'+rows.length+' · '+fmt(rows.reduce((sum,r,i)=>sum+(chosen.has(i)?r[1].length:0),0))+' 字'+(selections.length?' · '+selections.slice(0,3).join('、')+(selections.length>3?' 等':''):'')
        if(pdf){
          const pages=[...chosen]
          summary.textContent='已选 '+pages.length+' / '+rows.length+' 页 · 文字 '+pages.filter(usesText).length+' 页 · 图片 '+pages.filter(usesImage).length+' 页'
        }
        summary.dataset.tip=selections.join('、')||'尚未选择'
        for(const policy of body.querySelectorAll('div[data-whole-file]'))policy.inert=!!partial||chosen.size!==rows.length
      }
      function select(){
        list.replaceChildren()
        rows.forEach(([name,value],i)=>{
          const check=el('input','')
          check.type=html?'radio':'checkbox';check.checked=chosen.has(i);check.disabled=!value.trim()&&!usesImage(i)
          check.ariaLabel='允许读取 '+name
          check.onchange=()=>{
            changes++
            if(html)chosen.clear()
            if(check.checked)chosen.add(i)
            else chosen.delete(i)
            if(html)select()
            infoText()
          }
          const b=button(null,name+(usesImage(i)?usesText(i)?' · 图文':' · 图片':!value.trim()?' · 无文字':''),()=>view(i))
          b.ariaPressed=String(i===current);b.dataset.tip=name
          list.append(row(check,b))
        })
        infoText()
      }
      function view(i){
        changed(null)
        current=i
        const seq=++version,[name,text]=rows[i]
        for(const [j,b] of list.querySelectorAll('button').entries())b.ariaPressed=String(i===j)
        const pre=el('pre','code-block',text||'未提取到文字')
        const lang=ext(name.includes('.')&&ext(f.name)==='zip'?name:f.name)
        if(text.length<=150000&&hljs.getLanguage(lang)){
          pre.replaceChildren(DOMPurify.sanitize(hljs.highlight(text,{language:lang}).value,{RETURN_DOM_FRAGMENT:true,ALLOWED_TAGS:['span'],ALLOWED_ATTR:['class']}))
        }
        content.replaceChildren(pre);content.scrollTop=0
        attachmentRangeTools({content,pre,text,sheet:f.tables?.[i],format:lang,error,apply:applyPart,changed})
        if(ext(f.name)==='pdf'){
          const methods=[['text','提取文字']]
          if(vision())methods.push(['image','页面图片'],['both','图文组合'])
          const method=formSelect('本页发送方式',methods,pageModes[i])
          const setMode=(index,mode)=>{
            if(mode!=='image'&&!rows[index][1].trim())return false
            changes++;pageModes[index]=mode;chosen.add(index)
            return true
          }
          method.onchange=()=>{
            error.textContent=''
            if(!setMode(i,method.value)){
              error.textContent='本页没有文字，请先识别或选择页面图片'
              method.value=pageModes[i];return
            }
            select()
          }
          const batch=button('list-checks','应用到已选兼容页',()=>{
            let n=0
            for(const j of chosen)if(setMode(j,method.value))n++
            select()
            error.textContent='已调整 '+n+' 页，跳过 '+(chosen.size-n)+' 页'
          })
          const modes=row(method,batch)
          modes.classList.add('att-page-options')
          const pageButton=action('file','查看原页',async()=>{
            const canvas=await pdfPage(f.file,i)
            if(!d.open||seq!==version||partial)return
            canvas.onclick=()=>canvas.classList.toggle('enlarged')
            changed(null)
            content.replaceChildren(modes,row(button('text','提取文字',()=>view(i)),action('scan-text','识别本页',async()=>{
              const snapshot=changes
              const text=await ocr(canvas)
              if(!d.open||seq!==version)return
              if(changes!==snapshot)throw Error('所选页面已变化，请重新识别')
              rows[i][1]=text;chosen.add(i);select();view(i)
            })),canvas)
          })
          pageButton.dataset.wholeFile=''
          content.prepend(modes,pageButton)
          if(!text.trim())pageButton.click()
        }
      }
      const resetPart=button('x','清除选区',()=>view(current))
      resetPart.hidden=true;footer.append(resetPart)
      const toolbar=row(summary)
      if(multi&&!html){
        toolbar.append(button(null,'全选可读项',()=>{changes++;rows.forEach((r,i)=>{if(r[1].trim())chosen.add(i)});select()}),button(null,'全不选',()=>{changes++;chosen.clear();select()}))
      }
      if(pdf&&pdfTarget()&&!f.originalTarget){
        const originalButton=action('file','使用原文件',async()=>{
          if(partial||chosen.size&&chosen.size!==rows.length||edited())throw Error('请先清除局部选择或改在管理附件中选择完整 PDF')
          const target=pdfTarget()
          if(!await ask('sendOriginalPdf',f.name))return
          if(!d.open||submitting||chat.id!==owner||!files.includes(f)||target!==pdfTarget())return
          const next=original(f)
          files.splice(files.indexOf(f),1,next)
          d.close();cards([next])
        })
        toolbar.append(originalButton)
      }
      if(f.warning)body.append(el('small','',f.warning))
      if(multi){
        const layout=el('div','att-layout')
        layout.append(list,content);body.append(toolbar,layout);select()
      }else body.append(content)
      view(0)
      if(f.editable){
        footer.append(button('pencil','编辑',()=>editText(f.body,f.name)),button('undo-2','还原到输入框',()=>{
          const pos=input.selectionStart
          input.setRangeText(f.body,pos,pos,'end');d.close();remove(f);input.dispatchEvent(new Event('input'))
        }))
        for(const btn of [...footer.children].slice(-2))btn.dataset.wholeFile=''
      }
      function selection(){
        if(partial)return picked(partial())
        if(!chosen.size)throw Error('请先选取可读内容')
        if([...chosen].some(usesImage))throw Error('请先改为提取文字，知识库仅保存文字')
        const result={name:f.name,unit:f.unit,chosen,rows}
        updateBody(result)
        return result
      }
      footer.append(action('book-plus','转知识库',()=>saveDoc(selection(),f,d)))
      if(multi){
        const apply=action('check','应用选择',async()=>{
          if(partial)return applyPart(partial())
          if(!chosen.size)throw Error('请先选择内容')
          if(!pdf||![...chosen].some(usesImage)){
            const result=selection()
            if(pdf||chosen.size!==rows.length)return swap([source(f.name+' · 已选 '+chosen.size+f.unit+'.txt',result.body)])
            Object.assign(f,result);d.close();cards();return
          }
          if(!vision())throw Error('当前模型无法接收图片')
          const plan=rows.map((r,i)=>chosen.has(i)?pageModes[i]:null)
          const layout=d.querySelector('.att-layout')
          layout.inert=true;toolbar.inert=true
          try{
            const parts=await pageParts(f,rows,plan,()=>d.open&&chat.id===owner,info.attachmentLimit.bytes-attachmentSize(files)+f.size,33-files.length)
            if(d.open)await swap(parts)
          }finally{layout.inert=false;toolbar.inert=false}
        })
        apply.className='primary';footer.append(apply)
      }else{
        const done=action('check','完成',()=>partial?applyPart(partial()):d.close())
        done.className='primary';footer.append(done)
      }
    }
    if(!footer.querySelector('.primary'))footer.append(label('完成',()=>d.close()))
    if(tab)d.setAttribute('open','')
    else d.showModal()
    function editText(value,name){
      const field=el('textarea','')
      field.value=value;field.ariaLabel='编辑文字附件'
      edited=()=>field.value!==f.body
      body.replaceChildren(field);hint.textContent='内容仅保留在当前窗口，保存后将替换原附件。'
      footer.replaceChildren(button(null,'取消',()=>{d.close();preview(f)}),action('check','保存文字',async()=>{
        try{
          if(!field.value.trim())throw Error('请输入内容')
          field.readOnly=true
          await swap([source(name,field.value)])
        }finally{field.readOnly=false}
      }))
      footer.lastChild.className='primary'
      field.focus()
    }
  }
  async function saveDoc(selection,f,parent){
    const id=chat.id
    const {choices,docScopes}=await call('memory',{op:'get',id})
    if(!parent.open||chat.id!==id)return
    const {d,body,footer,error}=panel('保存到本地知识库')
    const scopes=Object.entries({...choices,...docScopes})
    const select=formSelect('知识库保存范围',scopes,scopes.at(-1)?.[0])
    body.append(el('p','',selection.name+' · '+fmt(selection.body.length)+' 字。保存后移除原附件，改为检索并挑选片段。资料会保留在本机。'),select)
    footer.append(button(null,'取消',()=>d.close()),label('保存并检索',async e=>{
      const b=e.currentTarget;b.disabled=true
      try{
        await call('memory',{id,op:'attachment',scope:select.value,title:selection.name,body:selection.body})
        if(!d.open||id!==chat.id)return
        d.close();parent.close();remove(f);knowledge()
      }catch(e){error.textContent=providerError(e);b.disabled=false}
    }))
    d.showModal()
  }
  const searchOnce=new Map(),searchRevision=new Map()
  const searchChoice=id=>({key:searchOnce.get(id),revision:searchRevision.get(id)})
  function setSearch(id,key){
    if(key==='inherit'||!key){searchOnce.delete(id);searchRevision.delete(id)}
    else {searchOnce.set(id,key);searchRevision.set(id,crypto.randomUUID())}
  }
  function consumeSearch(id,choice){
    if(choice&&choice.key===searchOnce.get(id)&&choice.revision===searchRevision.get(id)){
      setSearch(id,null)
      if(id===chat?.id)displayScope()
    }
  }
  const searchNames={inherit:'跟随模式',search:'本次搜索',skip:'本次不搜索',compare:'多源核对 · Bing 和 SearXNG'}
  function chooseSearch(){
    const id=chat.id,{d,body}=panel('联网搜索')
    body.append(el('small','','只对下一条消息生效。发送搜索词前逐个确认来源。'))
    for(const [key,name] of Object.entries(searchNames)){
      const b=button((searchOnce.get(id)||'inherit')===key?'check':'globe',name,()=>{
        if(chat.id!==id)return d.close()
        setSearch(id,key)
        displayScope();d.close();input.focus()
      })
      body.append(row(b))
    }
    d.showModal()
  }
  const retrieval=new Map()
  const scopeBar=el('div','retrieval-scope')
  scopeBar.hidden=true
  tray.before(scopeBar)
  function displayScope(){
    const selection=retrieval.get(chat?.id)
    const search=searchOnce.get(chat?.id)
    scopeBar.hidden=!selection&&!search
    scopeBar.replaceChildren()
    if(search){
      const restricted=selection?.only||preferencesUI.active().webPolicy==='off'
      const reset=button('x','',()=>{setSearch(chat.id,null);displayScope()})
      reset.ariaLabel='取消本次搜索设置'
      scopeBar.append(button('globe',restricted?'本次不搜索':searchNames[search],chooseSearch),reset)
    }
    if(!selection)return
    const count=selection.documents?.length?selection.documents.length+' 篇文档':selection.ids?.length+' 个库'
    const text=selection.skip?'本次不检索':(selection.only?'仅依据所选资料':'本次检索')+' · '+count
    const open=button('book-open',text,knowledge)
    const clear=button('x','',()=>{retrieval.delete(chat.id);displayScope()})
    clear.ariaLabel='取消本次资料限定'
    scopeBar.append(open,clear)
  }
  function knowledge(){
    const id=chat.id,{d,body,footer,error}=panel('从知识库引用')
    const q=el('input',''),list=el('div','')
    q.placeholder='搜索已启用的资料片段';q.autofocus=true
    const selected=new Map()
    const filters=el('div','att-row'),bases=el('details','')
    bases.append(el('summary','','本会话知识库'))
    const targets=new Set(retrieval.get(id)?.ids||[])
    const documents=new Set(retrieval.get(id)?.documents||[])
    const picker=el('details',''),choices=el('div','knowledge-filter att-row')
    const summary=el('summary')
    picker.append(summary,choices)
    let available=[]
    function refresh(){
      const docs=available.filter(t=>!targets.size||targets.has(t.scope.slice(3)))
      for(const key of documents)if(!docs.some(t=>t.id===key))documents.delete(key)
      picker.hidden=!docs.length
      summary.textContent=documents.size?'已选 '+documents.size+' 篇文档':'限定文档范围'
      choices.replaceChildren()
      for(const t of docs){
        const pick=button('file-text',t.title,()=>{
          if(documents.has(t.id))documents.delete(t.id);else documents.add(t.id)
          selected.clear();addBtn.disabled=true;refresh();search()
        })
        pick.ariaPressed=String(documents.has(t.id))
        choices.append(pick)
      }
    }
    function choose(only){
      const ids=documents.size?[...new Set(available.filter(t=>documents.has(t.id)).map(t=>t.scope.slice(3)))]:[...targets]
      if(!ids.length){error.textContent='请先选择知识库或文档';return}
      retrieval.set(id,{ids,documents:[...documents],only});displayScope()
      d.close()
      note((only?'仅依据所选资料回答 · ':'本次检索 · ')+(documents.size?documents.size+' 篇文档':ids.length+' 个知识库'))
    }
    let seq=0,timer
    async function load(){
      const result=await call('memory',{id,op:'get'})
      if(!d.open||id!==chat.id)return
      const enabled=result.bases.filter(b=>b.enabled)
      for(const key of targets)if(!enabled.some(b=>b.id===key))targets.delete(key)
      available=result.items.filter(t=>t.doc&&t.on&&enabled.some(b=>b.scope===t.scope))
      refresh()
      filters.replaceChildren();bases.replaceChildren(el('summary','','本会话知识库'))
      for(const b of result.bases){
        bases.append(providerSwitch(b.name,b.enabled,async on=>{
          try{
            await call('memory',{id,op:'baseUse',key:b.id,on})
            if(!on)targets.delete(b.id)
            selected.clear();addBtn.disabled=true;await load()
          }catch(e){error.textContent=providerError(e)}
        }))
        if(b.enabled){
          const pick=button('book',b.name,()=>{
            if(targets.has(b.id))targets.delete(b.id);else targets.add(b.id)
            pick.ariaPressed=String(targets.has(b.id))
            selected.clear();addBtn.disabled=true;refresh();search()
          })
          pick.ariaPressed=String(targets.has(b.id));filters.append(pick)
        }
      }
      bases.append(button('rotate-ccw','恢复默认关联',async()=>{await call('memory',{id,op:'baseReset'});targets.clear();selected.clear();addBtn.disabled=true;await load()}))
      bases.hidden=!result.bases.length
      search()
    }
    async function search(){
      const version=++seq
      try{
        const rows=await call('memory',{id,op:'rank',q:q.value,budget:20000,baseIds:[...targets],documentIds:[...documents]})
        if(!d.open||version!==seq)return
        list.replaceChildren()
        for(const t of rows){
          const b=button('book-open',t.title+' · '+t.location,()=>{
            if(selected.has(t.key))selected.delete(t.key)
            else selected.set(t.key,t)
            b.ariaPressed=String(selected.has(t.key))
            addBtn.disabled=!selected.size
          })
          b.ariaPressed=String(selected.has(t.key))
          list.append(b,el('pre','',t.text))
        }
        if(!rows.length)list.append(el('p','','没有匹配片段，请在工作工具的资料页添加或启用文档。'))
      }catch(e){error.textContent=providerError(e)}
    }
    q.oninput=()=>{clearTimeout(timer);timer=setTimeout(search,200)}
    const addBtn=label('引用所选片段',()=>{
      d.close()
      if(id===chat.id)add([source('知识库摘录.txt',[...selected.values()].map(t=>t.text).join('\n\n'))],{private:true,editable:true,citations:[...selected.values()].map(t=>t.citation).filter(Boolean)})
    })
    addBtn.disabled=true
    filters.classList.add('knowledge-filter')
    body.append(bases,filters,picker,list);body.before(q)
    footer.append(button('book-open','仅依据所选资料回答',()=>choose(true)))
    if(preferencesUI.active().retrieval!=='manual'){
      footer.append(button('search','本次检索所选资料',()=>choose(false)),button('search-x','本次不检索',()=>{retrieval.set(id,{skip:true});displayScope();d.close();note('本次不检索知识库')}))
    }
    if(retrieval.has(id))footer.append(button('x','取消本次限定',()=>{retrieval.delete(id);displayScope();d.close();note('已恢复默认检索')}))
    footer.append(button('library','管理资料',()=>{d.close();studio.open('memory')}),addBtn)
    d.showModal();load().catch(e=>error.textContent=providerError(e))
  }
  function checklist(title,items,onAccept,hint){
    const {d,body,footer,error}=panel(title),q=el('input',''),selected=new Set()
    q.placeholder='筛选文件名或路径';q.autofocus=true
    const total=el('small','')
    const confirm=label('添加所选',async()=>{
      confirm.disabled=true
      try{await onAccept([...selected]);d.close()}catch(e){error.textContent=providerError(e);confirm.disabled=false}
    })
    const filtered=()=>items.filter(f=>f.name.toLowerCase().includes(q.value.toLowerCase()))
    function count(){
      const n=[...selected].reduce((sum,f)=>sum+(kind(f.name)?f.file.size:0),0)
      total.textContent='已选 '+selected.size+' / '+items.length+' · '+size(n)
      confirm.disabled=!selected.size
    }
    function draw(){
      body.replaceChildren()
      for(const t of filtered()){
        const check=el('input','')
        check.type='checkbox';check.checked=selected.has(t)
        const line=el('label','att-row')
        check.onchange=()=>{if(check.checked)selected.add(t);else selected.delete(t);count()}
        line.append(check,el('span','att-grow',t.name),el('small','',kind(t.name)?size(t.file.size):'仅发送路径'))
        body.append(line)
      }
      if(!body.childElementCount)body.append(el('p','','没有可选文件'))
      count()
    }
    q.oninput=draw
    body.before(q,el('small','',hint))
    footer.append(total,button(null,'选中筛选项',()=>{filtered().forEach(t=>selected.add(t));draw()}),button(null,'清空',()=>{selected.clear();draw()}),confirm)
    draw();d.showModal()
    return d
  }
  function folder(items){
    const id=chat.id
    const valid=items.filter(f=>!skip(f.name)&&(kind(f.name)||localPath(f.file)))
    if(valid.length>2000)return note('文件夹超过 2000 个可选项，请选择子目录')
    checklist('选择文件夹内容',valid,selected=>{
      if(chat.id!==id)throw Error('会话已切换')
      add(selected.map(t=>t.file),{paths:new Map(selected.map(t=>[t.file,t.name]))})
    },'仅添加勾选项，不支持解析的文件仅发送路径。已排除 '+(items.length-valid.length)+' 个隐藏、依赖或无可用路径的文件。')
  }
  function native(directory){
    const id=chat.id,field=el('input','')
    field.type='file';field.multiple=true;field.webkitdirectory=directory
    field.hidden=true;document.body.append(field)
    field.oncancel=()=>field.remove()
    field.onchange=()=>{
      field.remove()
      if(chat.id!==id)return
      if(directory)folder([...field.files].map(file=>({name:file.webkitRelativePath,file})))
      else add(field.files)
    }
    field.click()
  }
  // Local visibility is independent of the sent message and the encrypted copy.
  const hiddenKey=t=>'pi.recent.hidden.'+(t.owner||'copy')+'.'+t.key
  const isHidden=t=>localStorage.getItem(hiddenKey(t))==='1'
  const recentMatches=(t,query)=>(t.name+' '+t.title).toLowerCase().includes(query.trim().toLowerCase())
  const recentTitle=t=>(['聊天','查阅','编程'][t.mode]||'本机')+' · '+t.title
  const recentOrder=(a,b)=>(b.at||0)-(a.at||0)
  async function recentPage(id,all,valid,prior){
    const api=(op,extra={})=>call('attachmentHistory',{op,id,all,...extra})
    let state=prior
    if(!state){
      const copies=await api('copies')
      if(!valid())return
      const sessions=await api('sessions')
      state={sessions,results:copies.map(t=>({...t,title:'本机原件副本'})),page:0,skipped:0}
    }
    const end=Math.min(state.sessions.length,state.page+12)
    while(state.page<end&&valid()){
      const {id:owner,mode,title}=state.sessions[state.page++]
      try{
        const list=await api('list',{owner})
        for(const item of list)state.results.push({...item,mode,title,owner})
      }catch{state.skipped++}
    }
    if(valid())return state
  }
  function reuse(onAccept,query='',initial){
    const {d,body,footer,error}=panel('最近使用'),id=chat.id
    const q=el('input','att-grow'),all=el('input',''),hidden=el('input','')
    q.placeholder='搜索已发送的附件';q.value=query;q.autofocus=true
    all.type=hidden.type='checkbox'
    const toggle=el('label','att-row'),hiddenToggle=el('label','att-row')
    toggle.append(all,'查找其他模式、助手和项目');hiddenToggle.append(hidden,'已隐藏')
    const options=row(q,toggle,hiddenToggle),status=el('small','')
    options.classList.add('att-recent-options')
    body.before(options,status)
    const selected=new Set()
    let state,seq=0
    const valid=n=>n===seq&&d.open&&chat.id===id
    const api=(op,extra={})=>call('attachmentHistory',{op,id,all:all.checked,...extra})
    const get=t=>api(t.copy?'readCopy':'preview',{owner:t.owner,key:t.key})
    const lock=value=>{body.inert=options.inert=footer.inert=value}
    function show(){
      options.hidden=false
      body.replaceChildren()
      const {results,page,sessions,skipped}=state
      const visible=results.filter(t=>isHidden(t)===hidden.checked&&recentMatches(t,q.value)).sort(recentOrder)
      const hide=button('eye-off',hidden.checked?'取消隐藏':'隐藏记录',()=>{
        try{
          for(const t of selected){
            if(hidden.checked)localStorage.removeItem(hiddenKey(t))
            else localStorage.setItem(hiddenKey(t),'1')
          }
        }catch{error.textContent='本机存储空间不足，未能更新全部记录'}
        selected.clear();show()
      })
      const remove=button('trash-2','清理副本',()=>confirmRemove([...selected]))
      const insert=label('加入草稿',()=>insertFiles([...selected]))
      function update(){
        const count=selected.size
        hide.disabled=!count
        remove.hidden=!count||[...selected].some(t=>!t.copy)
        insert.disabled=!count||[...selected].some(t=>t.broken)
        status.textContent=(count?'已选 '+count+' 项 · ':'')+'已查找 '+page+' / '+sessions.length+' 个会话'+(skipped?' · 跳过 '+skipped+' 个不可用会话':'')
      }
      for(const t of visible){
        const check=el('input','')
        check.type='checkbox';check.ariaLabel='选择 '+t.name;check.checked=selected.has(t)
        check.onchange=()=>{if(check.checked)selected.add(t);else selected.delete(t);update()}
        const open=button(t.type?'image':'file',t.name,()=>inspect(t))
        open.disabled=!!t.broken;open.classList.add('att-grow');open.dataset.tip=t.name+' · '+recentTitle(t)
        const item=row(check,open,el('small','',recentTitle(t)))
        item.classList.add('att-recent')
        if(t.copy)item.append(button('trash-2','清理副本',()=>confirmRemove([t])))
        body.append(item)
      }
      if(!visible.length)body.append(el('p','',hidden.checked?'暂无匹配的隐藏记录':'暂无匹配的已发送附件或原件副本'))
      footer.replaceChildren(button(null,'关闭',()=>d.close()))
      if(page<sessions.length)footer.append(button(null,'继续查找',()=>load(false)))
      footer.append(hide,remove,insert);update()
    }
    function confirmRemove(items){
      if(!items.length||items.some(t=>!t.copy))return
      error.textContent='';options.hidden=true
      body.replaceChildren(el('p','','将永久删除以下 '+items.length+' 个本机原件副本。源文件、已发送的附件和原会话均保留。'),
        ...items.map(t=>el('div','',t.name)))
      const confirm=button('trash-2','确认清理',async()=>{
        const n=++seq
        lock(true)
        let removed=0
        try{
          for(const t of items){
            if(!valid(n))return
            await api('removeCopy',{key:t.key})
            state.results.splice(state.results.indexOf(t),1)
            selected.delete(t);removed++;localStorage.removeItem(hiddenKey(t))
          }
        }catch(e){error.textContent='已清理 '+removed+' 个副本，剩余操作已停止。'+providerError(e)}
        finally{if(valid(n)){lock(false);show()}}
      })
      confirm.classList.add('danger')
      footer.replaceChildren(button(null,'取消',show),confirm)
      footer.firstChild.focus()
    }
    async function load(reset){
      const n=++seq
      lock(true);error.textContent='';status.textContent='正在查找…'
      if(reset){state=null;selected.clear();body.replaceChildren();footer.replaceChildren()}
      try{
        const result=await recentPage(id,all.checked,()=>valid(n),reset?null:state)
        if(!result)return
        state=result;show()
      }catch(e){
        if(valid(n)){
          error.textContent=providerError(e);status.textContent='查找失败'
          footer.replaceChildren(button(null,'关闭',()=>d.close()),button('refresh-cw','重试',()=>load(true)))
        }
      }
      finally{if(valid(n))lock(false)}
    }
    async function insertFiles(items){
      const n=++seq,group=files
      lock(true);error.textContent=''
      try{
        if(!items.length||group.length+items.length>32)throw Error('每次最多添加 32 个附件')
        const editable=new Set(),batch=[]
        let total=0
        for(const t of items){
          // Recheck the source and current scope even after a successful preview.
          const value=await get(t)
          if(!valid(n))return
          const {name,type,body}=value
          let file
          if(t.copy)file=new File([value.bytes],name)
          else if(type){
            const matches=kind(name)==='image'&&ext(name).replace(/^jpg$/,'jpeg')===type.slice(6)
            file=new File([Uint8Array.from(atob(body),c=>c.charCodeAt(0))],matches?name:name+'.'+type.slice(6),{type})
          }else{
            file=source(name.endsWith('.txt')?name:name+'.txt',body)
            editable.add(file)
          }
          total+=file.size
          if(attachmentSize(files)+total>info.attachmentLimit.bytes)throw Error('所选附件超过当前大小上限')
          batch.push(file)
        }
        if(group!==files||!ready||submitting||!features.enabled('attachments')||group.length+batch.length>32)
          throw Error('草稿已变化，请重新选择')
        if(typeof onAccept==='function')onAccept()
        d.close();add(batch,{private:true,editableFiles:editable})
      }catch(e){if(valid(n))error.textContent=providerError(e)}
      finally{if(valid(n))lock(false)}
    }
    async function inspectCopy(p){
      if(!p.bytes||p.bytes.length>info.attachmentLimit.bytes)throw Error('超过当前附件上限')
      if(kind(p.name)==='image'){
        const item={...fileInfo(new File([p.bytes],p.name)),private:true,group:[]}
        await picture(item)
        return {body:item.image.split(',')[1],type:item.image.slice(5,item.image.indexOf(';'))}
      }
      const {rows}=await call('attachmentParse',{name:p.name,bytes:p.bytes})
      return {body:rows.map(r=>r[1]).join('\n\n')}
    }
    async function inspect(t){
      const n=++seq
      error.textContent='';lock(true)
      try{
        const p=await get(t)
        if(!valid(n))return
        if(t.copy)Object.assign(p,await inspectCopy(p))
        if(!valid(n))return
        options.hidden=true
        status.textContent=recentTitle(t)+' · '+t.name
        const preview=el(p.type?'img':'pre','att-snapshot')
        if(p.type)preview.src='data:'+p.type+';base64,'+p.body
        else preview.textContent=p.body
        body.replaceChildren(preview)
        footer.replaceChildren(button(null,'返回',()=>initial?d.close():show()),label('加入草稿',()=>insertFiles([t])))
      }catch(e){if(valid(n))error.textContent=providerError(e)}
      finally{if(valid(n))lock(false)}
    }
    all.onchange=()=>load(true)
    hidden.onchange=q.oninput=()=>{selected.clear();error.textContent='';if(state)show()}
    d.showModal()
    if(initial){options.hidden=true;void inspect(initial)}
    else void load(true)
    return d
  }
  function references(trigger){
    const unified=trigger?.key==='@'
    const {d,body,footer,error}=panel(unified?'引用内容':'引用项目内容')
    const id=chat.id,q=el('input',''),list=el('div',''),where=el('small','')
    q.placeholder=unified?'搜索最近文件、知识库、消息和项目文件':'搜索文件或文件夹';q.autofocus=true
    if(trigger)d.addEventListener('close',()=>{
      if(!trigger.accepted&&chat.id===id&&input.value===trigger.value){
        input.setRangeText(trigger.key||'#',trigger.start,trigger.end,'end');input.dispatchEvent(new Event('input'))
      }
    })
    const accept=()=>{if(trigger)trigger.accepted=true;d.close()}
    const api=(op,name)=>call('attachmentProject',{id,op,name})
    let seq=0,timer,location='',catalog=[],partial=false
    const categories=el('div','att-row')
    let category='全部',loaded=false,recent
    function showResults(){
      const request=++seq,query=q.value.trim().toLowerCase()
      if(!d.open||chat.id!==id)return
      const matches=value=>value.toLowerCase().includes(query)
      error.textContent=''
      list.replaceChildren()
      footer.replaceChildren(button(null,'取消',()=>d.close()))
      where.textContent='选择内容加入草稿。'+(project()?'项目文件可预览并选择行号。':'')
      const group=name=>{
        if(category!=='全部'&&category!==name)return
        const section=el('section','reference-list')
        section.append(el('small','',name))
        list.append(section)
        return buttons=>{
          if(request!==seq||!d.open)return
          section.append(...buttons)
          if(!buttons.length)section.append(el('small','','暂无匹配内容'))
        }
      }
      const filesGroup=group('最近文件')
      if(filesGroup){
        const more=button('history','查看更多',()=>{
          const dialog=reuse(accept,q.value)
          dialog.addEventListener('close',()=>{
            if(d.open&&chat.id===id){recent=null;draw()}
          },{once:true})
        })
        // Share the first page across keystrokes, never across dialogs or owners.
        recent??=recentPage(id,false,()=>d.open&&chat.id===id)
        recent.then(state=>{
          if(!state||request!==seq||!d.open||chat.id!==id)return
          const hits=state.results.filter(t=>!t.broken&&!isHidden(t)&&recentMatches(t,query)).sort(recentOrder).slice(0,5)
          filesGroup([...hits.map(t=>{
            const open=button(t.type?'image':'file',t.name,()=>reuse(accept,q.value,t))
            open.append(el('small','',recentTitle(t)))
            return open
          }),more])
        }).catch(()=>{recent=null;filesGroup([more])})
      }
      const docs=group('知识库')
      if(docs){
        call('memory',{op:'referenceSearch',q:query,id}).then(hits=>docs(hits.map(t=>{
          const card=el('div','reference-hit')
          const attach=button('book-open',[t.title,t.location].filter(Boolean).join(' · '),()=>{
            if(id!==chat.id)return
            accept();add([source('知识库摘录.txt',t.text)],{private:true,editable:true,citations:[t.citation]})
          })
          card.append(attach,el('small','',t.block.slice(0,120)))
          return card
        }))).catch(e=>{if(request===seq)error.textContent=providerError(e)})
      }
      const messages=group('当前会话')
      if(messages){
        const nodes=[...article.querySelectorAll('.question,.final-answer')].reverse()
        messages(nodes.filter(n=>n.authored&&matches(n.authored)).slice(0,50).map(n=>{
          const role=n.classList.contains('question')?'我':'助手'
          return button('quote',role+' · '+(n.innerText||n.authored).slice(0,120),()=>{
            if(id!==chat.id)return
            accept();add([source('会话引用.txt',role+'\n'+n.authored)],{private:true,editable:true})
          })
        }))
      }
      if(!project())return
      const projectGroup=group('项目文件')
      const matchesProject=catalog.filter(t=>!t.dir&&matches(t.file)&&kind(t.file)==='text')
      if(projectGroup&&!loaded)return projectGroup([el('small','','正在加载项目文件…')])
      if(projectGroup&&(partial||matchesProject.length>100))where.textContent='仅展示部分项目文件，请继续缩小搜索范围'
      if(projectGroup)projectGroup(matchesProject.slice(0,100).map(t=>button('file-code',t.file,async()=>{
        const rev=++seq
        try{
          const value=await api('view',t.file)
          if(rev===seq&&d.open){if(value==null)throw Error('文件已变化，请重新选择');snippet(t.file,value)}
        }catch(e){if(rev===seq)error.textContent=providerError(e)}
      })))
    }
    function snippet(name,value){
      where.textContent=name+' · 仅引用所选行的当前副本'
      const lines=value.split(/\r?\n/),start=el('input',''),end=el('input',''),pre=el('pre','')
      for(const [field,title,n] of [[start,'起始行',1],[end,'结束行',lines.length]]){
        field.type='number';field.min=1;field.max=lines.length;field.value=n;field.ariaLabel=title
        field.oninput=()=>{pre.textContent=lines.slice(+start.value-1,+end.value).join('\n')}
      }
      start.oninput()
      const pick=label('添加代码行',()=>{
        const a=start.valueAsNumber,b=end.valueAsNumber
        if(!start.checkValidity()||!end.checkValidity()||!(a<=b))return error.textContent='请检查行号'
        const text='['+name+' · 行 '+a+'–'+b+']\n'+lines.slice(a-1,b).join('\n')
        accept()
        if(id===chat.id)add([source(name,text)],{private:true,sourceCode:true})
      })
      list.replaceChildren(row(button('arrow-left','返回',draw),'第',start,'至',end,'行',pick),pre)
    }
    function draw(){
      if(unified)return showResults()
      ++seq
      error.textContent=''
      const query=q.value.trim().toLowerCase()
      const rows=catalog.filter(t=>query?t.file.toLowerCase().includes(query):t.parent===location)
      where.textContent=(query?'搜索结果':location||'项目根目录')+(partial?' · 仅列出部分路径，请缩小项目范围':'')+' · 点击文件预览并选择行号'
      list.replaceChildren()
      if(location&&!query)list.append(button('arrow-left','上级目录',()=>{location=catalog.find(t=>t.file===location)?.parent||'';draw()}))
      for(const t of rows.slice(0,200)){
        const b=button(t.dir?'folder':'file-code',query?t.file:t.name,async()=>{
          if(t.dir){location=t.file;q.value='';draw();return}
          const version=++seq
          try{
            const value=await api('view',t.file)
            if(version===seq&&d.open){if(value==null)throw Error('文件已变化，请重新选择');snippet(t.file,value)}
          }catch(e){if(version===seq)error.textContent=providerError(e)}
        })
        list.append(b)
      }
      if(!rows.length)list.append(el('p','','未找到可引用的文件'))
      if(rows.length>200)list.append(el('small','','仅展示前 200 项，请继续筛选'))
      footer.replaceChildren(button('list','引用当前清单',()=>{
        if(!rows.length||chat.id!==id)return
        const text=rows.slice(0,200).map(t=>t.file+(t.dir?'/':'')).join('\n')
        accept();add([source('项目清单.txt',text)],{private:true,editable:true})
      }))
      if(chat.mode===2){
        for(const [op,title] of [['diff','未暂存差异'],['staged','已暂存差异']]){
          footer.append(button('git-branch',title,async()=>{
            try{
              const result=await call('workbench',{id,op})
              if(!result.ok)throw Error(result.output)
              if(!d.open||id!==chat.id)return
              if(!result.output.startsWith('diff '))throw Error('没有可引用的差异')
              accept();add([source(title+'.diff',result.output)],{private:true,editable:true})
            }catch(e){error.textContent=providerError(e)}
          }))
        }
        footer.append(button('terminal','终端输出',()=>{
          const output=terminal.get(id)
          if(!output)return error.textContent='请先在当前会话的「终端」执行命令，再引用已脱敏的输出。'
          accept();add([source('终端输出.txt',output)],{private:true,editable:true})
        }))
      }
    }
    body.before(q,where);body.append(list)
    where.textContent='正在列出项目路径…'
    q.oninput=()=>{++seq;clearTimeout(timer);list.replaceChildren();footer.replaceChildren();timer=setTimeout(draw,120)}
    d.addEventListener('close',()=>{++seq;clearTimeout(timer)},{once:true})
    if(unified){
      q.after(categories)
      for(const title of ['全部','最近文件','知识库','当前会话',...(project()?['项目文件']:[])]){
        const tab=button(null,title,()=>{
          clearTimeout(timer);category=title
          for(const b of categories.children)b.ariaPressed=String(b===tab)
          draw()
        })
        tab.ariaPressed=String(category===title);categories.append(tab)
      }
    }
    d.showModal()
    if(unified)draw()
    if(!project())return
    api('list','').then(result=>{if(d.open){loaded=true;catalog=result.rows;partial=result.partial;draw()}}).catch(e=>error.textContent=providerError(e))
  }
  // Keep originals in this draft only. Never serialize their bytes or attach them automatically.
  const modelOriginals=new WeakMap()
  function convertForModel(target,again){
    const original=files.slice(),owner=chat
    const affected=original.filter(f=>f.image&&!target.input?.includes('image')||f.originalTarget&&f.originalTarget!==pdfTarget(target))
    if(!affected.length)return false
    const {d,body,footer,error}=panel('切换前处理附件')
    body.append(el('p','','目标模型无法直接接收以下原件。可以在本机识别图片文字、提取 PDF 正文。转换后请核对草稿，不会自动发送。发送前可切回原模型，在附件预览中恢复原件。'))
    for(const f of affected)body.append(el('small','',f.name))
    const valid=()=>d.open&&ready&&!submitting&&chat===owner&&files.length===original.length&&original.every((f,i)=>files[i]===f)
    const convert=label('转为文字',async()=>{
      convert.disabled=true
      try{
        const next=[]
        for(const f of original){
          if(!valid())throw Error('草稿已变化')
          if(!affected.includes(f)){next.push(f);continue}
          let text
          if(f.image){
            const img=new Image()
            img.src=f.image
            await img.decode()
            text=await ocr(img)
          }else text=f.rows.map(r=>r[1]).join('\n\n')
          if(!text?.trim())throw Error('无法提取文字，请先处理 '+f.name)
          const converted=await preparePart(f,source(f.name.split(/[\\/]/).pop()+'.txt',text))
          modelOriginals.set(converted,f)
          next.push(converted)
        }
        if(!valid()||attachmentSize(next)>info.attachmentLimit.bytes)throw Error('草稿已变化或附件超限')
        files.splice(0,files.length,...next)
        cards(next);d.close();again()
      }catch(e){error.textContent=providerError(e);convert.disabled=false}
    })
    footer.append(button(null,'保留当前模型',()=>d.close()),convert)
    d.showModal()
    return true
  }
  async function screenshot(observe=false){
    const id=chat.id
    const request=(action,token)=>call('attachmentCapture',{id,action,token})
    const method=observe?preferencesUI.active().observation:'image'
    if(method==='off')return
    const choices=await request(observe?'observe':'list')
    if(!choices||chat.id!==id)return
    const {d,body,footer}=panel(observe?'仅观察一次窗口':'选择截图目标')
    const list=el('section','reference-list')
    let taking=false,received=false
    body.append(el('small','',method==='ocr'?'截图仅用于本机识别，只有提取的文字会加入草稿。':observe?'仅将本次选定的画面加入草稿。发送后模型才能看到，不能操作窗口。':'可在下一步选择区域。截取屏幕时会短暂最小化当前窗口。'),list)
    for(const item of choices)list.append(button(item.screen?'monitor':'app-window',item.name,async()=>{
      if(taking||id!==chat.id)return
      taking=true
      try{
        const src=await request('capture',item.token)
        if(!src||!d.open||id!==chat.id){d.close();return}
        received=true
        d.close()
        await cropAttachment({panel,label,id,src,again:()=>screenshot(observe).catch(fail),accept:async file=>{
          if(observe&&method!==preferencesUI.active().observation)throw Error('观察设置已变化，请重新选择')
          if(method==='ocr'){
            const bitmap=await createImageBitmap(file)
            try{
              const text=await ocr(bitmap)
              if(!text.trim())throw Error('未识别到文字，请重新选择范围')
              file=source('窗口文字.txt',text)
            }finally{bitmap.close()}
            if(chat.id!==id||method!==preferencesUI.active().observation)throw Error('会话或观察设置已变化')
          }
          if(files.length>=32||file.size+attachmentSize(files)>info.attachmentLimit.bytes)throw Error('截图超过附件限制，请缩小区域')
          add([file],{private:true})
        }})
      }catch(e){d.close();fail(e)}
    }))
    if(!choices.length)list.append(el('small','','没有可用的截图目标'))
    d.addEventListener('close',()=>{if(!received)request('cancel').catch(()=>{})},{once:true})
    footer.append(button(null,'取消',()=>d.close()))
    d.showModal()
  }
  function initMenu(){
    const options=el('div','attachment-options')
    menu.replaceChildren(options)
    function item(glyph,name,fn,key){
      const b=button(glyph,name,()=>{
        menu.hidePopover();input.focus()
        Promise.resolve(fn()).catch(fail)
      })
      if(key)b.id='attachment-'+key
      options.append(b);return b
    }
    item('paperclip','添加文件或图片',()=>native(false),'file').autofocus=true
    item('folder-plus','添加文件夹',()=>native(true),'folder')
    item('camera','截图',screenshot,'capture')
    if(chat.mode===1&&preferencesUI.active().observation!=='off')item('app-window','仅观察一次窗口',()=>screenshot(true),'observe')
    item('clipboard','从剪贴板添加',()=>call('attachmentPaste',chat.id),'clipboard')
    item('history','最近使用',reuse,'recent')
    item('quote','引用消息',()=>chatFinder.open(true),'quote')
    item('bookmark','我的收藏',personal.favorites,'favorites')
    options.append(el('hr',''))
    item('at-sign','搜索引用内容',()=>references({key:'@',accepted:true}),'reference').append(el('kbd','','@'))
    item('library','从知识库引用',knowledge,'knowledge')
    if(preferencesUI.active().webPolicy!=='off'&&!retrieval.get(chat.id)?.only)
      item('globe','联网搜索',chooseSearch,'search')
    if(project())item('folder-code','引用项目内容',references,'project').append(el('kbd','','#'))
    menu.append(el('small','','总计 '+size(attachmentSize(files))+' / '+info.attachmentLimit.mb+' MB · '+(vision()?'文字和图片':'仅文字')))
  }
  menu.onbeforetoggle=e=>{
    if(e.newState!=='open')return
    if(!ready||submitting||!features.enabled('attachments'))return e.preventDefault()
    initMenu()
  }
  menu.onkeydown=e=>{
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
    const options=[...menu.querySelectorAll('button:not([hidden])')]
    e.preventDefault()
    const index=options.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)
    options[e.key==='Home'?0:e.key==='End'?options.length-1:(index+options.length)%options.length].focus()
  }
  function drag(e){
    if(!e.dataTransfer.types.includes('Files'))return
    e.preventDefault()
    if(!ready||$('dialog[open]')||!features.enabled('attachments'))return
    drop.hidden=false
  }
  document.addEventListener('dragover',drag)
  document.addEventListener('dragleave',e=>{if(!e.relatedTarget)drop.hidden=true})
  window.addEventListener('blur',()=>drop.hidden=true)
  async function receive(dt){
    if(!features.enabled('attachments'))return disabledNotice()
    const id=chat.id,entries=[...dt.items].map(t=>t.webkitGetAsEntry?.()).filter(Boolean)
    const direct=[...dt.files]
    if(!entries.some(t=>t.isDirectory))return add(direct)
    const picked=[],loose=[]
    let count=0
    async function walk(t,depth){
      if(depth>12||++count>5000)throw Error('目录层级或项目过多，请选择较小的文件夹')
      if(t.isFile){
        const file=await new Promise((resolve,reject)=>t.file(resolve,reject))
        if(depth)picked.push({name:t.fullPath.slice(1),file})
        else loose.push(file)
      }else if(t.isDirectory&&!skip(t.name)){
        const reader=t.createReader()
        while(true){
          const children=await new Promise((resolve,reject)=>reader.readEntries(resolve,reject))
          if(!children.length)break
          for(const child of children)await walk(child,depth+1)
        }
      }
    }
    for(const t of entries)try{await walk(t,0)}catch(e){if(id===chat.id)fail(e)}
    if(id===chat.id){
      if(loose.length)add(loose)
      if(picked.length)folder(picked)
    }
  }
  document.addEventListener('drop',e=>{
    drop.hidden=true
    if(!e.dataTransfer.types.includes('Files'))return
    e.preventDefault()
    if(ready&&!$('dialog[open]'))receive(e.dataTransfer).catch(fail)
  })
  let pasteIndex=0
  onComposer('paste',e=>{
    if(input.readOnly){e.preventDefault();return}
    const dt=e.clipboardData
    if(dt.files.length){e.preventDefault();receive(dt).catch(fail);return}
    const text=dt.getData('text/plain')
    if(features.enabled('attachments')&&(text.length>=2000||text.split('\n').length>=40)){
      e.preventDefault()
      add([source('粘贴文本 '+(++pasteIndex)+'.txt',text)],{private:true,editable:true})
    }
  })
  onComposer('keydown',e=>{
    if(e.defaultPrevented||e.keyCode===229||slashMenu.composing)return
    if((e.key==='@'||e.key==='#'&&project())&&!input.readOnly&&!e.isComposing&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&ready&&features.enabled('attachments')&&
      (!input.selectionStart||/\s/.test(input.value[input.selectionStart-1]))){
      e.preventDefault();references({key:e.key,value:input.value,start:input.selectionStart,end:input.selectionEnd})
    }
  })
  let timer
  onComposer('input',()=>{clearTimeout(timer);timer=setTimeout(()=>insights.draw(),120)})
  function output(id,text){
    terminal.set(id,text)
    if(terminal.size>8)terminal.delete(terminal.keys().next().value)
  }
  function annotate(src){
    return cropAttachment({panel,label,id:chat.id,src,copy:true,accept:file=>{
      if(files.length>=32||file.size+attachmentSize(files)>info.attachmentLimit.bytes)throw Error('超出附件限制，请缩小区域')
      add([file],{private:true})
    }})
  }
  return {quoteMessage,convertForModel,annotate,searchOnce,searchChoice,consumeSearch,retrieval,displayScope,native,pdfTarget,originals,replacement,hasFailed,cards,add,meter,estimate,validate,warn,remember,recover,resume,output,preview,manage,fileLabel,size}
}
