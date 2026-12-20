// Shared by the mode switch, provider settings and variable-width library tabs.
function bindSlider(group,choose){
  const vertical=group.classList.contains('vertical')
  const axis=vertical?'clientY':'clientX'
  const previous=vertical?'ArrowUp':'ArrowLeft',nextKey=vertical?'ArrowDown':'ArrowRight'
  const buttons=Array.from(group.querySelectorAll('button'))
  const last=buttons.length-1
  function select(index,keyboard){
    const b=buttons[index]
    if(!b||b.disabled||b.closest('[inert]'))return
    if(choose)return choose(index,keyboard)
    if(keyboard)b.focus({preventScroll:true})
    b.click()
  }
  buttons.forEach((button,i)=>{
    button.onkeydown=e=>{
      const next={[previous]:i?i-1:last,[nextKey]:i===last?0:i+1,Home:0,End:last}[e.key]
      if(next===undefined)return
      e.preventDefault()
      select(next,true)
    }
  })
  bindSliderDrag(group,buttons,axis,(drag,position)=>{
    const rects=buttons.map(b=>b.getBoundingClientRect())
    const centers=rects.map(r=>vertical?r.top+r.height/2:r.left+r.width/2)
    let i=0
    while(i<last-1&&position>centers[i+1])i++
    const fraction=Math.max(0,Math.min(1,(position-centers[i])/(centers[i+1]-centers[i])))
    if(!Number.isFinite(fraction))return
    drag.position=i+fraction
    group.previewOption?.(buttons[Math.round(drag.position)].value)
    const marker=group.querySelector('[aria-pressed=true]>.option-marker')
    if(marker){
      // Interpolate the marker width between adjacent tabs without stretching text.
      const origin=marker.parentElement.getBoundingClientRect()
      const lerp=key=>rects[i][key]+fraction*(rects[i+1][key]-rects[i][key])
      if(!drag.marker){
        drag.marker=marker
        for(const a of marker.getAnimations())a.cancel()
      }
      marker.style.translate=(lerp('left')-origin.left)+'px 0'
      marker.style.scale=(lerp('width')/origin.width)+' 1'
    }else group.style.setProperty('--drag-index',drag.position)
  },(drag,commit)=>{
    if(drag.marker){
      drag.marker.style.removeProperty('translate')
      drag.marker.style.removeProperty('scale')
    }
    if(commit&&Number.isFinite(drag.position))select(Math.round(drag.position),false)
    else group.previewOption?.()
  })
}

function bindSliderDrag(group,targets,axis,preview,finish,grabOffset){
  let drag
  for(const target of targets){
    target.onpointerdown=e=>{
      if(e.button!==0||!e.isPrimary||target.disabled)return
      // A zero offset is a grab at the exact centre, not a track click.
      const offset=grabOffset?.(e)
      drag={id:e.pointerId,start:e[axis],offset:offset??0,grabbed:offset!=null}
      target.setPointerCapture(e.pointerId)
    }
  }
  // Pointer capture sends the trailing click to the original button after release.
  group.addEventListener('click',e=>{
    if(e.detail&&(drag?.moved||drag?.grabbed)){
      e.preventDefault()
      e.stopPropagation()
    }
  },true)
  group.onpointermove=e=>{
    const position=e[axis]
    if(drag?.id!==e.pointerId||(!drag.moved&&Math.abs(position-drag.start)<4))return
    drag.moved=true
    group.classList.add('dragging')
    preview(drag,position-drag.offset)
  }
  group.onpointerup=group.onpointercancel=group.onlostpointercapture=e=>{
    if(drag?.id!==e.pointerId)return
    drag.id=null
    if(!drag.moved)return
    group.classList.remove('dragging')
    group.style.removeProperty('--drag-index')
    finish(drag,e.type==='pointerup')
  }
}

function numberSlider({id,min,max,value,unit,oninput,onchange,allowOverflow=false,marks=[min,25,50,75,max],format=String}){
  const track=el('div','number-slider'),thumb=el('span','number-thumb')
  Object.assign(track,{id,tabIndex:0,role:'slider',ariaValueMin:String(min),ariaValueMax:String(max)})
  thumb.setAttribute('aria-hidden','true')
  track.append(thumb)
  let last
  const ticks=[]
  // Keep the focusable track, pointer capture and thumb when the unit changes.
  track.configure=next=>{
    ;({min,max,marks,unit,format,allowOverflow}=next)
    last=marks.length-1
    track.ariaValueMin=String(min)
    track.style.setProperty('--count',marks.length)
    while(ticks.length>marks.length)ticks.pop().remove()
    marks.forEach((n,i)=>{
      if(!ticks[i]){
        const tick=el('span','number-tick')
        tick.setAttribute('aria-hidden','true')
        track.append(tick)
        ticks.push(tick)
      }
      ticks[i].textContent=format(n)
    })
  }
  track.configure({min,max,marks,unit,format,allowOverflow})
  const clamp=n=>Math.max(min,Math.min(max,Math.round(n)))
  function index(n){
    const i=marks.findIndex(t=>t>=n)
    return i<0?last:i===0?0:i-1+(n-marks[i-1])/(marks[i]-marks[i-1])
  }
  function display(n){
    track.ariaValueNow=String(n)
    track.ariaValueText=n+unit
    // Render the active value once, on the moving thumb. Leave enough space
    // for the widest tick (100) on either side, even on the narrow track.
    const center=index(clamp(n))
    thumb.textContent=format(n)
    ticks.forEach((tick,i)=>tick.classList.toggle('covered',Math.abs(center-i)<.84))
  }
  track.setValue=n=>{
    // A linked numeric field may accept values beyond the last quick selection.
    value=allowOverflow&&Number.isSafeInteger(n)&&n>max?n:clamp(n)
    track.ariaValueMax=String(Math.max(max,value))
    track.style.setProperty('--index',index(clamp(value)))
    display(value)
  }
  function commit(n){
    const previous=value
    track.setValue(n)
    oninput(value)
    if(value!==previous)onchange?.(value)
  }
  function position(x){
    const rect=ticks[0].getBoundingClientRect()
    return (x-rect.left)/rect.width-.5
  }
  function offset(e){
    const rect=thumb.getBoundingClientRect()
    if(e.clientX>=rect.left&&e.clientX<=rect.right&&e.clientY>=rect.top&&e.clientY<=rect.bottom)
      return e.clientX-rect.left-rect.width/2
  }
  track.onclick=e=>{
    if(e.detail)commit(marks[Math.max(0,Math.min(marks.length-1,Math.round(position(e.clientX))))])
  }
  track.onkeydown=e=>{
    const next={ArrowLeft:value-1,ArrowDown:value-1,ArrowRight:value+1,ArrowUp:value+1,
      PageDown:value-10,PageUp:value+10,Home:min,End:max}[e.key]
    if(next===undefined)return
    e.preventDefault()
    commit(value>max?Math.min(next,Number.MAX_SAFE_INTEGER):clamp(next))
  }
  bindSliderDrag(track,[track],'clientX',(drag,x)=>{
    const progress=position(x)
    if(!last){drag.position=value;return}
    const i=Math.max(0,Math.min(last-1,Math.floor(progress)))
    drag.position=clamp(marks[i]+(progress-i)*(marks[i+1]-marks[i]))
    track.style.setProperty('--drag-index',Math.max(0,Math.min(marks.length-1,progress)))
    display(drag.position)
    oninput(drag.position)
  },(drag,accept)=>{
    const changed=accept&&drag.position!==value
    commit(accept?drag.position:value)
    if(!changed)track.onrevert?.()
  },offset)
  track.setValue(value)
  return track
}
