// Shared by sent messages, branch edits and tool results. Use only inline snapshots.
const imagePreview=(()=>{
  async function convert(item,format,width,quality){
    if(!format)return item
    const image=new Image()
    image.src=item.src
    await image.decode()
    const canvas=document.createElement('canvas')
    const w=width||image.naturalWidth,h=Math.max(1,Math.round(image.naturalHeight*w/image.naturalWidth))
    if(w>16384||h>16384||w*h>32000000)throw Error('转换尺寸过大，请减小宽度')
    canvas.width=w;canvas.height=h
    const ctx=canvas.getContext('2d')
    if(format==='jpeg'){ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h)}
    ctx.drawImage(image,0,0,w,h)
    return {name:item.name,src:canvas.toDataURL('image/'+format,quality/100)}
  }
  function batch(items){
    const d=insights.dialog('导出图片','pref-transfer')
    const format=el('select',''),width=el('input',''),quality=el('input','')
    for(const value of ['','png','jpeg','webp'])format.add(new Option(value?value.toUpperCase():'保留原图',value))
    format.ariaLabel='图片格式'
    width.type=quality.type='number';width.min=quality.min=1;width.max=16384;quality.max=100;quality.required=true
    width.placeholder='原始宽度';quality.value=92
    format.onchange=()=>{width.disabled=!format.value;quality.disabled=!['jpeg','webp'].includes(format.value)}
    format.onchange()
    d.append(format)
    for(const [text,control] of [['宽度（像素，等比缩放）',width],['质量（1–100）',quality]]){
      const row=el('label','',text);row.append(control);d.append(row)
    }
    d.append(el('small','','转换动画图片只保留一帧。批量保存时自动避开已有文件。'))
    const checks=items.map(({name})=>{
      const check=el('input',''),row=el('label','')
      check.type='checkbox';check.checked=true
      row.append(check,el('span','',name));d.append(row)
      return check
    })
    const footer=el('footer',''),error=el('small','')
    async function run(op){
      for(const btn of footer.children)btn.disabled=true
      try{
        if(!width.reportValidity()||!quality.reportValidity())throw Error('请检查尺寸及质量')
        const chosen=items.filter((_,i)=>checks[i].checked)
        if(!chosen.length||chosen.length>100)throw Error('请选择 1–100 张图片')
        const type=format.value,w=Number(width.value),q=Number(quality.value)
        const data=[]
        let size=0
        for(const item of chosen){
          const row=await convert(item,type,w,q)
          if((size+=row.src.length)>89500000)throw Error('本次图片导出超过 64 MB')
          data.push(row)
        }
        if(await call('exportImages',{op,items:data}))d.close()
      }catch(e){error.textContent=providerError(e)}
      finally{for(const btn of footer.children)btn.disabled=false}
    }
    footer.append(button(null,'取消',()=>d.close()),button('archive','下载 ZIP',()=>run('zip')),button('download','保存所选',()=>run(checks.filter(c=>c.checked).length===1?'save':'directory')))
    d.append(error,footer);d.showModal()
  }
  function preview(name,src,items=[{name,src}]){
    const dialog=el('dialog','image-preview'),view=el('div',''),img=el('img','')
    dialog.ariaLabel=name
    dialog.setAttribute('closedby','any')
    img.alt=name;img.src=src;img.draggable=false
    const close=button('x','',()=>dialog.close())
    close.ariaLabel='关闭图片预览'
    let zoom=1,x=0,y=0,drag,rotation=0,index=Math.max(0,items.findIndex(t=>t.src===src&&t.name===name))
    const clamp=(n,limit)=>Math.max(-limit,Math.min(limit,n))
    function draw(){
      const w=view.clientWidth,h=view.clientHeight,iw=(rotation%180?img.height:img.width)*zoom,ih=(rotation%180?img.width:img.height)*zoom
      // Keep smaller images in view and avoid blank margins when panning larger ones.
      x=clamp(x,Math.abs(w-iw)/2)
      y=clamp(y,Math.abs(h-ih)/2)
      img.style.transform='translate('+x+'px,'+y+'px) scale('+zoom+') rotate('+rotation+'deg)'
      img.classList.toggle('enlarged',zoom>1)
      close.style.left=(w/2+clamp(iw<w?x:0,w/2-18))+'px'
      close.style.top=Math.min(h,(h+ih)/2+y)+'px'
    }
    function scale(next,e){
      const r=view.getBoundingClientRect(),ratio=next/zoom
      // Preserve the image point under the cursor until we reach an edge.
      x+=(e.clientX-r.left-r.width/2-x)*(1-ratio)
      y+=(e.clientY-r.top-r.height/2-y)*(1-ratio)
      zoom=next
      draw()
    }
    dialog.addEventListener('wheel',e=>{
      e.preventDefault()
      const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?view.clientHeight:1)
      scale(Math.min(8,Math.max(.25,zoom*Math.exp(-clamp(delta,240)*.0018))),e)
    },{passive:false})
    img.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0)return
      img.setPointerCapture(e.pointerId)
      drag={id:e.pointerId,startX:e.clientX,startY:e.clientY,x,y}
    }
    img.onpointermove=e=>{
      if(drag?.id!==e.pointerId||!img.hasPointerCapture(e.pointerId)||zoom<=1)return
      const dx=e.clientX-drag.startX,dy=e.clientY-drag.startY
      if(!drag.moved&&Math.hypot(dx,dy)<4)return
      drag.moved=true
      x=drag.x+dx;y=drag.y+dy
      draw()
    }
    img.onpointercancel=()=>{drag=null}
    img.onclick=e=>{
      const moved=drag?.moved
      drag=null
      if(moved)return
      if(Math.abs(zoom-1)<.001)scale(2,e)
      else{zoom=1;x=y=0;draw()}
    }
    dialog.onclick=e=>{if(e.target===dialog||e.target===view)dialog.close()}
    function step(offset){
      index=(index+offset+items.length)%items.length
      name=items[index].name;src=items[index].src
      img.alt=dialog.ariaLabel=name
      zoom=1;x=y=rotation=0
      img.src=src;draw()
    }
    dialog.onkeydown=e=>{
      if(items.length>1&&['ArrowRight','ArrowLeft'].includes(e.key)){e.preventDefault();step(e.key==='ArrowRight'?1:-1);return}
      if(e.key!=='Escape')return
      e.preventDefault();e.stopPropagation()
      dialog.close()
    }
    view.append(img)
    const tools=el('footer','image-actions')
    const send=op=>Promise.resolve(op==='copy'?convert({name,src},'png',0,100):{name,src}).then(item=>call('exportImages',{op,items:[item]})).then(ok=>{if(ok)note(op==='copy'?'已复制图片':'已保存图片')}).catch(fail)
    tools.append(button('copy','复制',()=>send('copy')),button('download','另存为',()=>send('save')),button('images','批量与转换',()=>batch(items)))
    const iconAction=(glyph,title,fn)=>{
      const b=button(glyph,'',fn)
      b.ariaLabel=b.dataset.tip=title
      tools.append(b)
    }
    if(items.length>1){
      iconAction('chevron-left','上一张',()=>step(-1))
      iconAction('chevron-right','下一张',()=>step(1))
    }
    iconAction('pencil','标注后加入草稿',()=>{dialog.close();attachmentUI.annotate(src).catch(fail)})
    iconAction('rotate-cw','旋转',()=>{rotation=(rotation+90)%360;draw()})
    iconAction('maximize-2','适合宽度',()=>{x=y=0;zoom=view.clientWidth/(rotation%180?img.height:img.width);draw()})
    iconAction('info','图片信息',()=>{details.hidden=!details.hidden})
    const details=el('small','image-info')
    details.hidden=true
    img.onload=()=>{details.textContent=(index+1)+' / '+items.length+' · '+name+' · '+img.naturalWidth+' × '+img.naturalHeight;draw()}
    iconAction('panel-right','在工作面板打开',()=>{
      dialog.close()
      window.piWorkspace.sentPreview(crypto.randomUUID(),name,src,null,items)
    })
    iconAction('maximize','全屏',()=>dialog.classList.toggle('image-full'))
    dialog.append(view,close,tools,details)
    motion.disposeDialog(dialog)
    document.body.append(dialog)
    dialog.showModal()
    dialog.focus({preventScroll:true})
    const resize=new ResizeObserver(draw)
    resize.observe(view);resize.observe(img)
    dialog.addEventListener('close',()=>resize.disconnect(),{once:true})
  }
  function thumbnail(name,src){
    const unavailable=()=>el('span','image-unavailable','图片无法预览')
    if(!src)return unavailable()
    const open=button(null,'',()=>preview(name,src,Array.from(open.closest('.tool-images,.sent-attachments,.question')?.querySelectorAll('.image-thumb')||[open],n=>n.snapshot).filter(Boolean)))
    open.snapshot={name,src}
    open.draggable=true
    open.ondragstart=e=>{
      const type=src.slice(5,src.indexOf(';'))
      e.dataTransfer.setData('DownloadURL',type+':图片.'+type.slice(6)+':'+src)
    }
    open.className='image-thumb'
    open.type='button'
    open.ariaLabel='预览 '+name
    open.setAttribute('aria-haspopup','dialog')
    const img=el('img','')
    img.alt='';img.decoding='async';img.loading='lazy'
    img.onerror=()=>open.replaceWith(unavailable())
    open.append(img)
    img.src=src
    return open
  }
  return {thumbnail,preview}
})()
