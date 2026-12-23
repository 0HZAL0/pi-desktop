// Shared by sent messages, branch edits and tool results. Use only inline snapshots.
const imagePreview=(()=>{
  function preview(name,src){
    const dialog=el('dialog','image-preview'),view=el('div',''),img=el('img','')
    dialog.ariaLabel=name
    dialog.setAttribute('closedby','any')
    img.alt=name;img.src=src;img.draggable=false
    const close=button('x','',()=>dialog.close())
    close.ariaLabel='关闭图片预览'
    let zoom=1,x=0,y=0,drag
    const clamp=(n,limit)=>Math.max(-limit,Math.min(limit,n))
    function draw(){
      const w=view.clientWidth,h=view.clientHeight,iw=img.width*zoom,ih=img.height*zoom
      // Keep smaller images in view and avoid blank margins when panning larger ones.
      x=clamp(x,Math.abs(w-iw)/2)
      y=clamp(y,Math.abs(h-ih)/2)
      img.style.transform='translate('+x+'px,'+y+'px) scale('+zoom+')'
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
    dialog.onkeydown=e=>{
      if(e.key!=='Escape')return
      e.preventDefault();e.stopPropagation()
      dialog.close()
    }
    view.append(img)
    dialog.append(view,close)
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
    const open=button(null,'',()=>preview(name,src))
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
