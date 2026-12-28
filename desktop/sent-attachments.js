// Preserve Pi's original message format. Expansion and edits operate on a local view.
const sentAttachments=(()=>{
  const images=m=>Array.isArray(m.content)?m.content.filter(part=>part.type==='image'):[]
  function imageItems(m){
    return images(m).map((image,i)=>({name:m.attachmentLayout?.images?.[i]||'图片 '+(i+1),image}))
  }
  function card(t,single=false,key){
    if(t.image){
      const {mimeType,data}=t.image
      const src=/^image\/(png|jpeg|webp|gif)$/.test(mimeType)&&typeof data==='string'&&data?
        'data:'+mimeType+';base64,'+data:null
      const item=el('div','sent-image')
      item.previewKey=key
      item.dataset.tip=t.name
      item.append(imagePreview.thumbnail(t.name,src))
      if(key&&src)item.dataset.previewKey=key
      const img=item.querySelector('img')
      if(single&&img)img.onload=()=>{
        // Keep panoramic and scrolling screenshots usable without cropping the full preview.
        const w=img.naturalWidth,h=img.naturalHeight
        if(w<=4*h&&h<=4*w)return
        const edge=Math.min(240,Math.max(w,h))
        img.style.width=(w>h?edge:edge/4)+'px'
        img.style.aspectRatio=w>h?'4 / 1':'1 / 4'
      }
      return item
    }
    const d=el('details','sent-file'),head=el('summary','')
    d.previewKey=key
    const lines=(1+(t.body.match(/\n/g)?.length||0)).toLocaleString('zh-CN')
    attachmentUI.fileLabel(head,t)
    head.dataset.tip=t.pathOnly?'仅发送路径 · '+t.path:
      [t.path?'查看引用内容':'查看发送原文',t.path||t.name,t.size!=null&&attachmentUI.size(t.size),lines+' 行'].filter(Boolean).join(' · ')
    d.append(head,el('pre','',t.pathOnly?t.path:t.body))
    if(t.quoteRef){
      const ref=t.quoteRef
      d.append(button('arrow-up-right','查看引用来源',()=>{
        favoritesUI.follow({id:ref.id,mode:ref.mode,title:'引用来源'},ref.key,{text:t.body},chat.id).catch(fail)
      }))
    }
    head.onclick=e=>{
      if(t.quoteRef)return
      if(!key||!window.piWorkspace||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return
      e.preventDefault()
      window.piWorkspace.sentPreview(key,t.name,null,t.pathOnly?t.path:t.body)
    }
    d.ontoggle=()=>{if(d.open&&!CSS.highlights.has('search-hit'))motion.reveal(d.lastChild,3,155)}
    return d
  }
  function partsOf(m,items){
    return uxRules.orderedParts(items,imageItems(m),m.attachmentLayout?.order)
  }
  const implicit=(m,question)=>m.attachmentLayout?.implicitPrompt===true&&question==='请分析附件。'
  function render(m,text){
    const {question,items}=uxRules.split(text,m.attachmentLayout)
    const pictures=imageItems(m),id=m.entryId||m.timestamp!=null?messageIdentity.key(m):crypto.randomUUID()
    if(!items.length&&!pictures.length)return el('div','question',question)
    const n=el('div','question with-attachments')
    if(pictures.length){
      const gallery=el('div','sent-attachments')
      gallery.append(...pictures.map((t,i)=>card(t,pictures.length===1,id+'/image/'+i)))
      n.append(gallery)
    }
    const body=implicit(m,question)?'':question
    if(items.length||body){
      const bubble=el('div','question-text')
      let start=0
      for(const t of items.sort((a,b)=>(a.offset||0)-(b.offset||0))){
        const end=Math.min(t.offset||0,body.length)
        if(start<end)bubble.append(el('span','question-body',body.slice(start,end)))
        bubble.append(card(t,false,id+'/file/'+items.indexOf(t)))
        start=end
      }
      if(start<body.length)bubble.append(el('span','question-body',body.slice(start)))
      n.append(bubble)
    }
    return n
  }
  function editor(m,text,form,field,save){
    const split=uxRules.split(text,m.attachmentLayout)
    const parts=partsOf(m,split.items)
    const originals=parts.slice()
    const autoPrompt=parts.length&&implicit(m,split.question)
    field.value=autoPrompt?'':split.question
    const list=el('section','edit-files'),warning=el('small','edit-warning')
    let pending=false,previous=field.value
    const question=()=>autoPrompt&&parts.length&&!field.value?split.question:field.value
    const pictures=()=>parts.filter(t=>t.image).map(t=>t.image)
    function update(){
      // A replacement can use the same path but contain different text.
      save.disabled=pending||(!question().trim()&&!parts.length)||
        (parts.length===originals.length&&parts.every((p,i)=>p===originals[i])&&uxRules.compose(question(),parts).message===text)
    }
    function draw(){
      list.replaceChildren()
      for(const [i,item] of parts.entries()){
        const row=el('div','edit-file')
        const change=button('replace','替换',()=>{
          const picker=el('input','');picker.type='file';picker.hidden=true
          document.body.append(picker);picker.oncancel=()=>picker.remove()
          picker.onchange=async()=>{
            const file=picker.files[0];picker.remove()
            if(!form.isConnected||!file||pending||parts[i]!==item)return
            pending=true;list.inert=true;warning.textContent='正在解析…';update()
            try{
              const replacement=await attachmentUI.replacement(file)
              if(!form.isConnected)return
              if(!replacement.image)replacement.offset=item.offset??field.value.length
              parts[i]=replacement;warning.textContent='';draw()
            }catch(e){warning.textContent=providerError(e)}
            finally{list.inert=pending=false;update()}
          }
          picker.click()
        })
        const remove=button('x','',()=>{parts.splice(i,1);warning.textContent='';draw();field.focus()})
        remove.ariaLabel='移除 '+item.name
        change.type=remove.type='button'
        row.append(card(item),change,remove);list.append(row)
      }
      update()
    }
    field.after(list,warning)
    field.oninput=()=>{
      const next=field.value
      let start=0,end=previous.length,tail=next.length
      while(start<end&&start<tail&&previous[start]===next[start])start++
      while(end>start&&tail>start&&previous[end-1]===next[tail-1]){end--;tail--}
      for(const part of parts)if(part.offset>start)part.offset=Math.max(tail,part.offset+tail-end)
      previous=next
      update()
    }
    draw()
    return (fork=false)=>{
      if(save.disabled)return
      if(pictures().length&&!model?.input?.includes('image')){warning.textContent='请先切换为支持图片的模型';return}
      const {message,attachmentLayout:layout}=uxRules.compose(question(),parts)
      if(Array.isArray(m.attachmentLayout?.reuse))layout.reuse=parts.map(p=>{
        const index=originals.indexOf(p)
        return index>=0&&m.attachmentLayout.reuse[index]===true
      })
      if(autoPrompt&&!field.value)layout.implicitPrompt=true
      branchMessage(m,'edit',message,pictures(),layout,fork)
    }
  }
  return {render,editor}
})()
