function createAttachments(){
  const {kind,ext,skip}=attachmentTypes
  const menu=by('attachment-menu'),drop=by('attachment-drop'),tray=by('attachments')
  const pending=new WeakMap(),recent=[],sent=new Map(),terminal=new Map()
  const pickedFiles=new WeakMap()
  const localPath=file=>pickedFiles.get(file)?.path||window.pi.filePath(file)
  function referencePath(file){
    const path=localPath(file)
    // Clipboard text, excerpts and OCR have no filesystem path. Give each
    // selection its own address, never the path of the unselected original.
    return path||'pi-attachment:/'+crypto.randomUUID()+'/'+file.name.replace(/["\u0000-\u001f\u007f-\u009f]/gu,'_')
  }
  // Unsupported local files stay on disk. A synthetic File without a real
  // path cannot be referenced because there is no snapshot to read either.
  function fileInfo(file,name=file.name){
    const size=pickedFiles.get(file)?.size??file.size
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
  const scope=()=>JSON.stringify([chat.mode,chat.assistantId,chat.folder])
  const project=()=>chat.mode!==0&&chat.folder!==info.root&&!chat.unlinked
  const source=(name,value)=>new File([value],name,{type:'text/plain'})
  const label=(name,action)=>{const b=button(null,name,action);b.className='primary';return b}
  const row=(...nodes)=>{const r=el('div','att-row');r.append(...nodes);return r}
  function panel(title){
    const d=insights.dialog(title,'usage-dialog att-panel')
    d.addEventListener('beforetoggle',e=>{if(e.newState==='open')requestAnimationFrame(()=>{if(d.open&&!d.querySelector('[autofocus]'))d.focus({preventScroll:true})})})
    const body=el('section','att-body'),error=el('small','att-error'),footer=el('footer','att-row')
    d.append(body,error,footer)
    return {d,body,footer,error}
  }
  function remove(f){
    const i=files.indexOf(f)
    if(i>=0){files.splice(i,1);attachments();input.focus()}
  }
  function updateBody(f){
    f.body=f.rows.map(([title,text],i)=>f.chosen.has(i)?(f.unit?'['+title+']\n':'')+text:'').filter(Boolean).join('\n\n')
    f.lines=1
    for(let i=0;i<f.body.length;i++)if(f.body.charCodeAt(i)===10)f.lines++
  }
  function problem(f){
    if(f.error)return f.error
    if(f.pending)return '解析中…'
    if(f.pathOnly)return ''
    if(f.image)return vision()?'':'模型不支持图片，可识别文字'
    if(f.media)return '仅本机播放，模型不接收音视频'
    if(!f.chosen.size)return '请选择允许读取的内容'
    if(f.rows.some((r,i)=>f.chosen.has(i)&&!r[1].trim()))return '所选页无文字，请识别或取消选择'
    return ''
  }
  const meta=f=>f.pathOnly?'仅发送路径':f.image?f.width+' × '+f.height:f.media?'本地预览':f.unit?f.chosen.size+'/'+f.rows.length+' '+f.unit:fmt(f.body.length)+' 字 · '+fmt(f.lines)+' 行'
  const glyph=f=>f.error?'circle-alert':f.pending?'loader-circle':f.pathOnly?'file':f.media?'play':({xlsx:'table-2',csv:'table-2',tsv:'table-2',pdf:'file-text',pptx:'presentation',docx:'file-text',epub:'book-open',zip:'file-archive',txt:'file-text',md:'file-text'})[ext(f.name)]||'file-code'
  function fileLabel(node,f){
    node.append(icon(glyph(f)),el('span','att-label',f.name))
  }
  const editor=createReferenceEditor(remove)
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
  function cards(added=[]){
    for(let i=files.length-1;i>=0;i--)if(files[i].duplicate)files.splice(i,1)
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
      const open=button(null,'',()=>f.image?imagePreview.preview(f.name,f.image):preview(f))
      open.className='att-open'
      open.dataset.tip=[f.name,size(f.size),issue||'就绪 · '+meta(f),f.pathOnly?f.path:f.path&&'按需读取 · '+f.path].filter(Boolean).join(' · ')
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
      }
      card.classList.toggle('invalid',!!issue&&!f.pending)
      const x=button('x','',()=>remove(f))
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
          Object.assign(f,await call('attachmentParse',{name:f.sourceCode?'source.txt':f.name,bytes:data}))
          f.chosen=new Set()
          f.rows.forEach((r,i)=>{
            if(ext(f.name)!=='zip'&&(f.unit!=='种视图'||!i)&&r[1].trim())f.chosen.add(i)
          })
          if(f.unit==='页'&&f.chosen.size!==f.rows.length){
            f.chosen.clear()
            f.warning+=' 有空白或扫描页，请明确选择要发送的页。'
          }
          updateBody(f)
        }
        if(!f.private&&!f.media&&f.file.size<=10*1024**2){
          const i=recent.findIndex(t=>t.hash===f.hash&&t.scope===f.scope)
          if(i>=0)recent.splice(i,1)
          recent.unshift({name:f.name,file:f.file,hash:f.hash,scope:f.scope})
          while(recent.length>12||recent.reduce((n,t)=>n+t.file.size,0)>24*1024**2)recent.pop()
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
  function add(items,options={}){
    if(!features.enabled('attachments'))return note('附件已关闭，可在设置的「功能与偏好」中开启')
    if(!ready||submitting)return note('请等待会话就绪后再添加')
    const rejected=[],added=[],{offset,next}=options.position||editor.insertion()
    for(const file of items){
      const name=options.paths?.get(file)||file.name
      if(files.length>=32){rejected.push(name+' · 每次最多 32 项');continue}
      const f={...fileInfo(file,name),pending:true,scope:scope(),private:options.private,sourceCode:options.sourceCode,editable:options.editable,group:files}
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
    const extra=files.reduce((n,f)=>n+(f.path?bytes(uxRules.mention(f.path))+2:0),0)
    const images=files.filter(f=>f.image).length*2048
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
  }
  function validate(){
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
  function manage(){
    const {d,body,footer}=panel('管理附件')
    function draw(){
      body.replaceChildren(el('small','',files.length+' 项 · '+size(attachmentSize(files))+' / '+info.attachmentLimit.mb+' MB · 约 '+fmt(estimate(input.value.trim()).attachments)+' Token'))
      for(const f of files){
        const x=button('x','',()=>{remove(f);draw()});x.ariaLabel='移除 '+f.name
        const open=button(glyph(f),f.name,()=>{d.close();preview(f)})
        open.className='att-grow'
        body.append(row(open,el('small','',problem(f)||(f.pathOnly?meta(f):size(f.size))),x))
      }
    }
    footer.append(button('settings-2','调整窗口',()=>{d.close();adjust()}),label('完成',()=>d.close()))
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
    const task=pdf.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,disableFontFace:false,maxImageSize:24000000,useSystemFonts:true,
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
    }finally{await task.destroy()}
  }
  function preview(f){
    if(!files.includes(f))return
    const {d,body,footer,error}=panel(f.name)
    const issue=problem(f)
    const hint=el('small','att-hint',[ext(f.name).toUpperCase(),size(f.size),issue||meta(f),f.image?(vision()?'发送图片':'仅供预览'):f.media?'不发送原文件':f.rows?'发送路径，按需读取'+(f.unit?'勾选内容 · 应用后生效':'全文 · 鼠标选中仅用于复制')+' · '+f.path:''].filter(Boolean).join(' · '))
    body.before(hint)
    const del=button('trash-2','移除',()=>{d.close();remove(f)})
    footer.append(del)
    const action=(glyph,title,fn)=>button(glyph,title,async e=>{
      const b=e.currentTarget
      b.disabled=true;error.textContent=''
      try{await fn()}catch(e){error.textContent=providerError(e)}finally{b.disabled=false}
    })
    if(f.error||f.pending){
      body.append(el('p','',issue))
      if(f.pending)pending.get(f)?.then(()=>{if(d.open){d.close();preview(f)}})
      else footer.append(label('重试',()=>{d.close();f.group=files;parse(f);cards()}))
    }else if(f.pathOnly){
      body.append(el('p','','此格式暂不支持解析，将仅发送以下文件路径。'),el('pre','',f.path))
    }else if(f.media){
      const video=/\.(mp4|webm|mov)$/i.test(f.name)
      const player=el(video?'video':'audio','')
      player.controls=true;player.src=URL.createObjectURL(f.file)
      player.onerror=()=>error.textContent='当前系统无法播放，请转换编码或添加字幕文件'
      body.append(player,el('small','','Pi 当前仅支持文字和图片。可添加 SRT 或 VTT 字幕'+(video?'，或用当前帧替换视频。':'。')))
      d.addEventListener('close',()=>{player.pause();URL.revokeObjectURL(player.src)})
      if(video)footer.append(action('camera','改用当前帧',async()=>{
        const c=el('canvas','')
        if(!player.videoWidth)throw Error('请先播放视频')
        c.width=player.videoWidth;c.height=player.videoHeight
        c.getContext('2d').drawImage(player,0,0)
        const blob=await new Promise(r=>c.toBlob(r))
        if(d.open&&blob)replace(new File([blob],f.name+'.png',{type:'image/png'}))
      }))
    }else if(f.image){
      const img=el('img','att-image')
      img.src=f.image;img.alt=f.name;img.onclick=()=>img.classList.toggle('enlarged')
      body.append(img)
      footer.append(button('zoom-in','缩放',()=>img.click()),action('scan-text','识别文字',async()=>{
        const text=await ocr(img)
        if(d.open)editText(text,f.name+'.txt')
      }))
    }else{
      const chosen=new Set(f.chosen),rows=f.rows.map(r=>[...r])
      let current=0,version=0
      const content=el('div','att-content'),list=el('div','att-sections')
      const summary=el('small','')
      const multi=!!f.unit,html=f.unit==='种视图'
      const infoText=()=>{
        const selections=rows.filter((r,i)=>chosen.has(i)).map(r=>r[0])
        summary.textContent='允许读取 '+chosen.size+'/'+rows.length+' · '+fmt(rows.reduce((sum,r,i)=>sum+(chosen.has(i)?r[1].length:0),0))+' 字'+(selections.length?' · '+selections.slice(0,3).join('、')+(selections.length>3?' 等':''):'')
        summary.dataset.tip=selections.join('、')||'尚未选择'
      }
      function select(){
        list.replaceChildren()
        rows.forEach(([name,value],i)=>{
          const check=el('input','')
          check.type=html?'radio':'checkbox';check.checked=chosen.has(i);check.disabled=!value.trim()
          check.ariaLabel='允许读取 '+name
          check.onchange=()=>{
            if(html)chosen.clear()
            if(check.checked)chosen.add(i)
            else chosen.delete(i)
            if(html)select()
            infoText()
          }
          const b=button(null,name+(!value.trim()?' · 无文字':''),()=>view(i))
          b.ariaPressed=String(i===current);b.dataset.tip=name
          list.append(row(check,b))
        })
        infoText()
      }
      function view(i){
        current=i
        const seq=++version,[name,text]=rows[i]
        for(const [j,b] of list.querySelectorAll('button').entries())b.ariaPressed=String(i===j)
        const pre=el('pre','code-block',text||'未提取到文字')
        const lang=ext(name.includes('.')&&ext(f.name)==='zip'?name:f.name)
        if(text.length<=150000&&hljs.getLanguage(lang)){
          pre.replaceChildren(DOMPurify.sanitize(hljs.highlight(text,{language:lang}).value,{RETURN_DOM_FRAGMENT:true,ALLOWED_TAGS:['span'],ALLOWED_ATTR:['class']}))
        }
        content.replaceChildren(pre);content.scrollTop=0
        if(['xlsx','tsv','csv'].includes(lang)&&text.length<200000&&!(lang==='csv'&&text.includes('"'))){
          const lines=text.split(/\r?\n/).map(line=>line.split(lang==='csv'?',':'\t'))
          if(lines.length<=500&&lines.every(t=>t.length<=60)&&lines.reduce((n,t)=>n+t.length,0)<=5000){
            const table=el('table','att-grid')
            for(const cells of lines){
              const tr=el('tr','')
              cells.forEach((cell,index)=>tr.append(el(lang==='xlsx'&&!index?'th':'td','',cell)))
              table.append(tr)
            }
            const toggle=button('table-2','查看发送文本',()=>{
              const showText=table.isConnected
              if(showText)table.replaceWith(pre)
              else pre.replaceWith(table)
              toggle.lastChild.textContent=showText?'查看表格':'查看发送文本'
            })
            content.replaceChildren(toggle,table)
          }
        }
        if(ext(f.name)==='pdf'){
          const pageButton=action('file','查看原页',async()=>{
            const canvas=await pdfPage(f.file,i)
            if(!d.open||seq!==version)return
            canvas.onclick=()=>canvas.classList.toggle('enlarged')
            content.replaceChildren(row(button('text','提取文字',()=>view(i)),action('scan-text','识别本页',async()=>{
              const text=await ocr(canvas)
              if(!d.open||seq!==version)return
              rows[i][1]=text;chosen.add(i);select();view(i)
            })),canvas)
          })
          content.prepend(pageButton)
          if(!text.trim())pageButton.click()
        }
      }
      const toolbar=row(summary)
      if(multi&&!html){
        toolbar.append(button(null,'全选可读项',()=>{rows.forEach((r,i)=>{if(r[1].trim())chosen.add(i)});select()}),button(null,'全不选',()=>{chosen.clear();select()}))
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
      }
      function selection(){
        if(!chosen.size)throw Error('请先选取可读内容')
        const result={name:f.name,unit:f.unit,chosen,rows}
        updateBody(result)
        return result
      }
      footer.append(action('book-plus','转知识库',()=>saveDoc(selection(),f,d)))
      if(multi){
        const apply=action('check','应用选择',()=>{Object.assign(f,selection());d.close();cards()})
        apply.className='primary';footer.append(apply)
      }
    }
    if(!footer.querySelector('.primary'))footer.append(label('完成',()=>d.close()))
    d.showModal()
    function replace(file,editable=false){
      if(!files.includes(f))return
      if(attachmentSize(files)-f.size+file.size>info.attachmentLimit.bytes)throw Error('替换后超出附件限制')
      const position=editor.insertion(f)
      d.close();remove(f);add([file],{private:true,editable,position})
    }
    function editText(value,name){
      const field=el('textarea','')
      field.value=value;field.ariaLabel='编辑文字附件'
      body.replaceChildren(field);hint.textContent='内容仅保留在当前窗口，保存后将替换原附件。'
      footer.replaceChildren(button(null,'取消',()=>{d.close();preview(f)}),label('保存文字',()=>{
        try{
          if(!field.value.trim())throw Error('请输入内容')
          replace(source(name,field.value),true)
        }catch(e){error.textContent=e.message}
      }))
      field.focus()
    }
  }
  async function saveDoc(selection,f,parent){
    const id=chat.id
    const {choices}=await call('memory',{op:'get',id})
    if(!parent.open||chat.id!==id)return
    const {d,body,footer,error}=panel('保存到本地知识库')
    const scopes=Object.entries(choices)
    const select=formSelect('知识库保存范围',scopes,scopes.at(-1)?.[0])
    body.append(el('p','',f.name+' · '+fmt(selection.body.length)+' 字。保存后移除原附件，改为检索并挑选片段。资料会保留在本机。'),select)
    footer.append(button(null,'取消',()=>d.close()),label('保存并检索',async e=>{
      const b=e.currentTarget;b.disabled=true
      try{
        await call('memory',{id,op:'attachment',scope:select.value,title:f.name,body:selection.body})
        if(!d.open||id!==chat.id)return
        d.close();parent.close();remove(f);knowledge()
      }catch(e){error.textContent=providerError(e);b.disabled=false}
    }))
    d.showModal()
  }
  function knowledge(){
    const id=chat.id,{d,body,footer,error}=panel('从知识库引用')
    const q=el('input',''),list=el('div','')
    q.placeholder='搜索已启用的资料片段';q.autofocus=true
    const selected=new Map()
    let seq=0,timer
    async function search(){
      const version=++seq
      try{
        const rows=await call('memory',{id,op:'rank',q:q.value,budget:20000})
        if(!d.open||version!==seq)return
        list.replaceChildren()
        for(const t of rows){
          const b=button('book-open',t.title+' · '+t.location,()=>{
            if(selected.has(t.key))selected.delete(t.key)
            else selected.set(t.key,t.text)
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
      if(id===chat.id)add([source('知识库摘录.txt',[...selected.values()].join('\n\n'))],{private:true,editable:true})
    })
    addBtn.disabled=true
    body.append(list);body.before(q)
    footer.append(button('library','管理资料',()=>{d.close();studio.open('memory')}),addBtn)
    d.showModal();search()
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
  function reuse(){
    const items=recent.filter(t=>t.scope===scope())
    const d=checklist('最近使用',items,selected=>{add(selected.map(t=>t.file),{paths:new Map(selected.map(t=>[t.file,t.name]))})},'仅保留当前窗口、当前助手或项目中的文件。文件发生变化时请重新选择。')
    d.querySelector('footer').prepend(button('trash-2','清除记录',()=>{
      for(const t of items)if(recent.includes(t))recent.splice(recent.indexOf(t),1)
      d.close()
    }))
  }
  function references(trigger){
    const {d,body,footer,error}=panel('引用项目内容')
    const id=chat.id,q=el('input',''),list=el('div',''),where=el('small','')
    q.placeholder='搜索文件或文件夹';q.autofocus=true
    if(trigger)d.addEventListener('close',()=>{
      if(!trigger.accepted&&chat.id===id&&input.value===trigger.value){
        input.setRangeText('#',trigger.start,trigger.end,'end');input.dispatchEvent(new Event('input'))
      }
    })
    const accept=()=>{if(trigger)trigger.accepted=true;d.close()}
    const api=(op,name)=>call('attachmentProject',{id,op,name})
    let seq=0,timer,location='',catalog=[],partial=false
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
            if(version===seq&&d.open&&value!=null)snippet(t.file,value)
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
          if(!output)return error.textContent='请先在当前会话的工作台执行命令，再引用已脱敏的输出。'
          accept();add([source('终端输出.txt',output)],{private:true,editable:true})
        }))
      }
    }
    body.before(q,where);body.append(list)
    where.textContent='正在列出项目路径…'
    q.oninput=()=>{clearTimeout(timer);timer=setTimeout(draw,120)}
    d.showModal()
    api('list','').then(result=>{if(d.open){catalog=result.rows;partial=result.partial;draw()}}).catch(e=>error.textContent=providerError(e))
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
    item('clipboard','从剪贴板添加',()=>call('attachmentPaste',chat.id),'clipboard')
    item('history','最近使用',reuse,'recent')
    options.append(el('hr',''))
    item('library','从知识库引用',knowledge,'knowledge')
    if(project())item('folder-code','引用项目内容',references,'project').append(el('kbd','','#'))
    if(files.length)item('files','管理附件',manage,'manage').append(el('kbd','',files.length+''))
    item('folder-open','内置文件选择器',async()=>{
      const id=chat.id
      const picked=await call('attachments',attachmentSize(files))
      if(id===chat.id&&picked?.length)add(picked.map(f=>{
        const file=new File(f.bytes?[f.bytes]:[],f.name,{type:f.type})
        pickedFiles.set(file,{path:f.path,size:f.size})
        return file
      }))
    },'browse')
    menu.append(el('small','','总计 '+size(attachmentSize(files))+' / '+info.attachmentLimit.mb+' MB · '+(vision()?'文字和图片':'仅文字')))
  }
  menu.onbeforetoggle=e=>{
    if(e.newState!=='open')return
    if(!ready||submitting||!features.enabled('attachments'))return e.preventDefault()
    initMenu()
  }
  menu.onkeydown=e=>{
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
    const options=[...menu.querySelectorAll('button')]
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
    if(e.key==='#'&&!e.isComposing&&!e.ctrlKey&&!e.altKey&&project()&&ready&&features.enabled('attachments')&&
      (!input.selectionStart||/\s/.test(input.value[input.selectionStart-1]))){
      e.preventDefault();references({value:input.value,start:input.selectionStart,end:input.selectionEnd})
    }
  })
  let timer
  onComposer('input',()=>{clearTimeout(timer);timer=setTimeout(()=>insights.draw(),120)})
  function output(id,text){
    terminal.set(id,text)
    if(terminal.size>8)terminal.delete(terminal.keys().next().value)
  }
  return {native,replacement,hasFailed,cards,add,meter,estimate,validate,warn,remember,recover,resume,output,preview,manage,fileLabel,size}
}
