async function cropAttachment({panel,label,id,src,accept,again}){
  const image=new Image()
  image.src=src
  await image.decode()
  if(chat.id!==id)return
  const {d,body,footer,error}=panel(again?'预览截图':'裁剪图片')
  const width=image.naturalWidth,height=image.naturalHeight
  const frame=el('div','attachment-crop'),area=el('div',''),size=el('small','')
  frame.append(image,area)
  body.append(el('small','','在图片上拖动选择区域，仅保留框内内容。'),frame)
  let box,start,prior,pointer
  function paint(x=0,y=0,w=width,h=height){
    box={x,y,w,h}
    size.textContent=w+' × '+h
    Object.assign(area.style,{left:100*x/width+'%',top:100*y/height+'%',width:100*w/width+'%',height:100*h/height+'%'})
  }
  function point(e){
    const r=frame.getBoundingClientRect()
    return [Math.max(0,Math.min(width,Math.round(width*(e.clientX-r.left)/r.width))),
      Math.max(0,Math.min(height,Math.round(height*(e.clientY-r.top)/r.height)))]
  }
  frame.onpointerdown=e=>{
    if(e.button||!e.isPrimary||apply.disabled)return
    e.preventDefault()
    frame.setPointerCapture(e.pointerId)
    prior=box;pointer=e.pointerId;start=point(e);apply.disabled=true
  }
  frame.onpointerup=frame.onpointermove=e=>{
    if(!start||pointer!==e.pointerId)return
    const [x,y]=point(e),[a,b]=start
    if(a!==x&&b!==y)paint(Math.min(a,x),Math.min(b,y),Math.abs(x-a),Math.abs(y-b))
    else paint(prior.x,prior.y,prior.w,prior.h)
    if(e.type==='pointerup'){start=null;apply.disabled=false}
  }
  frame.onpointercancel=frame.onlostpointercapture=e=>{
    if(!start||pointer!==e.pointerId)return
    paint(prior.x,prior.y,prior.w,prior.h)
    start=null;apply.disabled=false
  }
  const apply=label(again?'加入草稿':'应用裁剪',async()=>{
    apply.disabled=true
    try{
      const c=el('canvas',''),{x,y,w,h}=box
      c.width=w;c.height=h
      c.getContext('2d').drawImage(image,x,y,w,h,0,0,w,h)
      const blob=await new Promise(r=>c.toBlob(r,'image/png'))
      if(!blob||!d.open||chat.id!==id||submitting||!ready)throw Error('请重新选择图片')
      await accept(new File([blob],(again?'截图':'裁剪')+'-'+Date.now()+'.png',{type:'image/png'}))
      d.close()
    }catch(e){error.textContent=providerError(e);apply.disabled=false}
  })
  paint()
  footer.append(size,button('rotate-ccw','重置',()=>paint()))
  if(again)footer.append(button('camera','重截',()=>{d.close();again()}))
  footer.append(button(null,'取消',()=>d.close()),apply)
  d.showModal()
}
