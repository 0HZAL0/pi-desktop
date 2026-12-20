// Preserve Pi's original message format. Expansion and edits operate on a local view.
const sentAttachments=(()=>{
  const images=m=>Array.isArray(m.content)?m.content.filter(part=>part.type==='image'):[]
  function describe(t){
    return t.image?t.name:t.name+' · '+(1+(t.body.match(/\n/g)?.length||0)).toLocaleString('zh-CN')+' 行'
  }
  function imageItems(m){
    return images(m).map((image,i)=>({name:m.attachmentLayout?.images[i]||'图片 '+(i+1),image}))
  }
  function card(t){
    const d=el('details','sent-file'),head=el('summary','')
    head.append(icon(t.image?'image':'file-text'),el('span','',describe(t)),icon('chevron-down'))
    head.dataset.tip='查看发送原文 · '+t.name
    d.append(head)
    if(t.image){
      const img=el('img','')
      img.alt=t.name
      if(/^image\/(png|jpeg|webp|gif)$/.test(t.image.mimeType))img.src='data:'+t.image.mimeType+';base64,'+t.image.data
      d.append(img)
    }else d.append(el('pre','',t.body))
    d.ontoggle=()=>{if(d.open&&!CSS.highlights.has('search-hit'))motion.reveal(d.lastChild,3,155)}
    return d
  }
  function render(m,text){
    const {question,items}=uxRules.split(text,m.attachmentLayout)
    const n=el('div','question',question)
    for(const item of [...items,...imageItems(m)])n.append(card(item))
    return n
  }
  function editor(m,text,form,field,save){
    const split=uxRules.split(text,m.attachmentLayout)
    field.value=split.question
    const originalImages=images(m)
    const parts=[...split.items,...imageItems(m)]
    const list=el('section','edit-files'),warning=el('small','edit-warning')
    let pending=false
    const value=()=>uxRules.join(field.value,parts.filter(t=>!t.image))
    const pictures=()=>parts.filter(t=>t.image).map(t=>t.image)
    function update(){
      const current=pictures()
      save.disabled=pending||(!value().trim()&&!current.length)||
        (value()===text&&originalImages.length===current.length&&originalImages.every((p,i)=>p===current[i]))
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
    field.oninput=update
    draw()
    return ()=>{
      if(save.disabled)return
      if(pictures().length&&!model?.input?.includes('image')){warning.textContent='请先切换为支持图片的模型';return}
      branchMessage(m,'edit',value(),pictures(),uxRules.layout(field.value,parts))
    }
  }
  return {render,editor}
})()
