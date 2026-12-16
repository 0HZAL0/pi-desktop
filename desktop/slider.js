// Shared by the mode switch, provider settings and variable-width library tabs.
function bindSlider(group,choose){
  const vertical=group.classList.contains('vertical')
  const axis=vertical?'clientY':'clientX'
  const previous=vertical?'ArrowUp':'ArrowLeft',nextKey=vertical?'ArrowDown':'ArrowRight'
  const buttons=Array.from(group.querySelectorAll('button'))
  const last=buttons.length-1
  let drag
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
    button.onpointerdown=e=>{
      if(e.button!==0||!e.isPrimary||button.disabled)return
      drag={id:e.pointerId,start:e[axis]}
      button.setPointerCapture(e.pointerId)
    }
  })
  // Pointer capture sends the trailing click to the original button after release.
  group.addEventListener('click',e=>{
    if(e.detail&&drag?.moved){
      e.preventDefault()
      e.stopPropagation()
    }
  },true)
  group.onpointermove=e=>{
    const position=e[axis]
    if(drag?.id!==e.pointerId||(!drag.moved&&Math.abs(position-drag.start)<4))return
    const rects=buttons.map(b=>b.getBoundingClientRect())
    const centers=rects.map(r=>vertical?r.top+r.height/2:r.left+r.width/2)
    let i=0
    while(i<last-1&&position>centers[i+1])i++
    const fraction=Math.max(0,Math.min(1,(position-centers[i])/(centers[i+1]-centers[i])))
    if(!Number.isFinite(fraction))return
    drag.moved=true
    drag.position=i+fraction
    group.classList.add('dragging')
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
  }
  group.onpointerup=group.onpointercancel=group.onlostpointercapture=e=>{
    if(drag?.id!==e.pointerId)return
    drag.id=null
    if(!drag.moved)return
    group.classList.remove('dragging')
    group.style.removeProperty('--drag-index')
    if(drag.marker){
      drag.marker.style.removeProperty('translate')
      drag.marker.style.removeProperty('scale')
    }
    if(e.type==='pointerup')select(Math.round(drag.position),false)
  }
}
