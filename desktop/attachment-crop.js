async function cropAttachment({panel,label,id,src,accept,again,copy=false}){
  const image=new Image()
  image.src=src
  await image.decode()
  if(chat.id!==id)return
  const {d,body,footer,error}=panel(again?'预览截图':'裁剪图片')
  const width=image.naturalWidth,height=image.naturalHeight
  const frame=el('div','attachment-crop'),area=el('div',''),size=el('small','')
  const mode=formSelect('图片工具',[['crop','裁剪'],['pen','画笔'],['rect','矩形'],['arrow','箭头'],['text','文字'],['number','编号与说明'],['pixel','马赛克'],['mask','实色遮挡']],'crop')
  const caption=el('input','pref-font')
  caption.placeholder=caption.ariaLabel='输入文字或编号说明'
  caption.maxLength=100
  const toolbar=el('div','att-row'),help=el('small','')
  const canvas=el('canvas',''),ctx=canvas.getContext('2d')
  const scale=Math.min(1,1800/Math.max(width,height))
  canvas.width=Math.ceil(scale*width);canvas.height=Math.ceil(scale*height)
  ctx.scale(canvas.width/width,canvas.height/height)
  const marks=[]
  const undo=button('undo-2','撤销标注',()=>{if(!start){marks.pop();draw()}})
  mode.onchange=()=>{
    caption.hidden=!['text','number'].includes(mode.value)
    help.textContent=mode.value==='crop'?'拖动裁剪，重置可保留完整图片。应用后只加入合成图片。':
      mode.value==='pixel'?'拖动添加马赛克。敏感内容请使用实色遮挡。':
      mode.value==='mask'?'拖动实色遮挡，导出后不可还原。':'拖动标注，文字或编号可单击放置。'
  }
  mode.onchange()
  toolbar.append(mode,caption,undo)
  frame.append(image,canvas,area)
  image.style.opacity=0
  body.append(toolbar,help,frame)
  let gesture,invalidMask=false
  function render(c,mark){
    const {type,points,text,index}=mark,[a,b]=points[0],[x,y]=points.at(-1)
    const left=Math.min(a,x),top=Math.min(b,y),w=Math.abs(x-a),h=Math.abs(y-b)
    const unit=Math.max(1,Math.min(width,height)/240)
    c.save()
    c.lineWidth=unit*1.6;c.lineCap=c.lineJoin='round'
    c.fillStyle=c.strokeStyle='#ef522b'
    if(type==='mask'){
      c.fillStyle='#141414'
      c.fillRect(left,top,w,h)
    }else if(type==='pixel'&&w&&h){
      const tile=el('canvas','')
      tile.width=Math.max(1,Math.ceil(w/(unit*7)))
      tile.height=Math.max(1,Math.ceil(h/(unit*7)))
      const small=tile.getContext('2d')
      small.fillStyle='#555';small.fillRect(0,0,tile.width,tile.height)
      const m=c.getTransform()
      small.drawImage(c.canvas,left*m.a+m.e,top*m.d+m.f,w*m.a,h*m.d,0,0,tile.width,tile.height)
      c.imageSmoothingEnabled=false
      c.drawImage(tile,left,top,w,h)
    }else if(type==='rect')c.strokeRect(left,top,w,h)
    else if(type==='number'||type==='text'){
      if(type==='number'){
        if(w&&h)c.strokeRect(left,top,w,h)
        c.beginPath();c.arc(a,b,unit*6,0,Math.PI*2);c.fill()
      }
      c.font='bold '+(unit*7)+'px sans-serif';c.textBaseline='middle'
      c.fillStyle='white'
      if(type==='number'){c.textAlign='center';c.fillText(index,a,b);c.textAlign='left'}
      const tx=a+(type==='number'?unit*8:0)
      c.strokeStyle='#222';c.strokeText(text,tx,b);c.fillText(text,tx,b)
    }else if(type==='pen'||type==='arrow'){
      c.beginPath();c.moveTo(a,b)
      if(type==='pen')for(const p of points)c.lineTo(...p)
      else{
        c.lineTo(x,y)
        const angle=Math.atan2(y-b,x-a)
        for(const offset of [-.55,.55]){
          c.moveTo(x,y);c.lineTo(x-unit*7*Math.cos(angle+offset),y-unit*7*Math.sin(angle+offset))
        }
      }
      c.stroke()
    }
    c.restore()
  }
  function compose(c){
    c.clearRect(0,0,width,height)
    c.drawImage(image,0,0)
    for(const mark of marks)render(c,mark)
  }
  function draw(){
    compose(ctx)
    if(gesture)render(ctx,gesture)
    undo.disabled=!marks.length
  }
  draw()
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
    if(mode.value!=='crop'&&marks.length>=100){error.textContent='每张图片最多 100 个标注';return}
    if(mode.value==='text'&&!caption.value.trim()){caption.focus();return}
    prior=box;pointer=e.pointerId;start=point(e);apply.disabled=true
    if(mode.value!=='crop')gesture={type:mode.value,points:[start],text:caption.value,index:1+marks.filter(m=>m.type==='number').length}
  }
  frame.onpointerup=frame.onpointermove=e=>{
    if(!start||pointer!==e.pointerId)return
    const [x,y]=point(e),[a,b]=start
    if(gesture){
      if(gesture.type==='pen'&&gesture.points.length<5000)gesture.points.push([x,y])
      else gesture.points[1]=[x,y]
      if(e.type==='pointerup'){
        if(['mask','pixel'].includes(gesture.type)&&(a===x||b===y)){
          invalidMask=true
          error.textContent='未选中区域，请重新拖动遮挡'
        }else{
          if(['mask','pixel'].includes(gesture.type))invalidMask=false
          marks.push(gesture);caption.value=''
          if(!invalidMask)error.textContent=''
        }
        gesture=null;start=null;apply.disabled=false
      }
      draw()
      return
    }
    if(a!==x&&b!==y)paint(Math.min(a,x),Math.min(b,y),Math.abs(x-a),Math.abs(y-b))
    else paint(prior.x,prior.y,prior.w,prior.h)
    if(e.type==='pointerup'){start=null;apply.disabled=false}
  }
  frame.onpointercancel=frame.onlostpointercapture=e=>{
    if(!start||pointer!==e.pointerId)return
    paint(prior.x,prior.y,prior.w,prior.h)
    gesture=null;draw()
    start=null;apply.disabled=false
  }
  const apply=label(again||copy?'加入草稿':'应用裁剪',async()=>{
    apply.disabled=true
    try{
      if(invalidMask)throw Error('未选中区域，请重新拖动遮挡')
      const c=el('canvas',''),{x,y,w,h}=box
      if(w*h>32000000||w>16384||h>16384)throw Error('请缩小裁剪区域')
      c.width=w;c.height=h
      const output=c.getContext('2d')
      output.translate(-x,-y)
      compose(output)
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
