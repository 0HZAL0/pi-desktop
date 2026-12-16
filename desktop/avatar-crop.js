async function cropAvatar(file){
  const image=await createImageBitmap(new Blob([file.bytes],{type:file.type}))
    .catch(()=>{throw Error('无法读取这张图片，请选择其他图片')})
  const dialog=by('avatar-crop'),stage=by('crop-stage'),preview=by('crop-preview')
  const ctx=stage.getContext('2d'),output=preview.getContext('2d')
  const events=new AbortController()
  const listen=(node,type,fn)=>node.addEventListener(type,fn,{signal:events.signal,passive:false})
  const base=Math.min(image.width,image.height),diameter=stage.width*5/6
  const mid=stage.width/2,maxZoom=8
  let x=image.width/2,y=image.height/2,zoom=1,drag
  const clamp=(value,low,high)=>Math.min(high,Math.max(low,value))
  // Store the crop center in source pixels so resizing the dialog leaves it intact.
  function draw(){
    const size=base/zoom,half=size/2
    x=clamp(x,half,image.width-half)
    y=clamp(y,half,image.height-half)
    const extent=size*stage.width/diameter
    ctx.clearRect(0,0,stage.width,stage.height)
    ctx.drawImage(image,x-extent/2,y-extent/2,extent,extent,0,0,stage.width,stage.height)
    ctx.beginPath()
    ctx.rect(0,0,stage.width,stage.height)
    ctx.arc(mid,mid,diameter/2,0,2*Math.PI)
    ctx.fillStyle='rgba(0,0,0,.52)'
    ctx.fill('evenodd')
    ctx.beginPath()
    ctx.arc(mid,mid,diameter/2,0,2*Math.PI)
    ctx.strokeStyle='rgba(255,255,255,.95)'
    ctx.lineWidth=3
    ctx.stroke()
    output.clearRect(0,0,preview.width,preview.height)
    output.imageSmoothingQuality='high'
    output.drawImage(image,x-half,y-half,size,size,0,0,preview.width,preview.height)
    by('crop-percent').textContent=Math.round(zoom*100)+'%'
    by('crop-out').disabled=zoom<=1
    by('crop-in').disabled=zoom>=maxZoom
  }
  function adjust(factor,dx=0,dy=0){
    const next=clamp(zoom*factor,1,maxZoom)
    // Keep the pixel under the pointer stationary until an image edge is reached.
    const change=base/zoom-base/next
    x+=dx*change
    y+=dy*change
    zoom=next
    draw()
  }
  const screenDiameter=rect=>rect.width*diameter/stage.width
  listen(stage,'wheel',e=>{
    e.preventDefault()
    const r=stage.getBoundingClientRect(),d=screenDiameter(r)
    const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?r.height:1)
    adjust(Math.exp(-clamp(delta,-240,240)*.0018),(e.clientX-r.left-r.width/2)/d,(e.clientY-r.top-r.height/2)/d)
  })
  listen(stage,'pointerdown',e=>{
    if(!e.isPrimary||e.button!==0)return
    stage.setPointerCapture(e.pointerId)
    drag=e
  })
  listen(stage,'pointermove',e=>{
    if(drag?.pointerId!==e.pointerId)return
    const scale=base/zoom/screenDiameter(stage.getBoundingClientRect())
    x-=(e.clientX-drag.clientX)*scale
    y-=(e.clientY-drag.clientY)*scale
    drag=e
    draw()
  })
  listen(stage,'lostpointercapture',()=>{drag=null})
  listen(stage,'keydown',e=>{
    const step=base/zoom*(e.shiftKey ? .05 : .005)
    if(e.key==='ArrowLeft')x+=step
    else if(e.key==='ArrowRight')x-=step
    else if(e.key==='ArrowUp')y+=step
    else if(e.key==='ArrowDown')y-=step
    else if(e.key==='+'||e.key==='=')adjust(1.2)
    else if(e.key==='-')adjust(1/1.2)
    else if(e.key==='Enter')dialog.close('apply')
    else return
    e.preventDefault()
    if(e.key.startsWith('Arrow'))draw()
  })
  listen(by('crop-in'),'click',()=>adjust(1.2))
  listen(by('crop-out'),'click',()=>adjust(1/1.2))
  listen(by('crop-reset'),'click',()=>{
    x=image.width/2;y=image.height/2;zoom=1
    draw()
  })
  try{
    draw()
    dialog.returnValue='cancel'
    dialog.showModal()
    await new Promise(resolve=>listen(dialog,'close',resolve))
    return dialog.returnValue==='apply'?preview.toDataURL('image/webp',.9):null
  }finally{
    events.abort()
    image.close()
  }
}
