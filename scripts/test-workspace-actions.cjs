// Evaluated inside the renderer by both layout and screenshot checks.
module.exports=function workspaceActionIssues(){
  const bar=document.getElementById('run-actions')
  if(!bar?.getClientRects().length)return []
  const issues=[],small=matchMedia('(max-width:660px)').matches
  const y=bar.getBoundingClientRect().top+bar.offsetHeight/2
  const caption=navigator.windowControlsOverlay?.getTitlebarAreaRect()
  if(caption?.height&&Math.abs(y-caption.height/2)>1)issues.push('caption axis '+y)
  if(!document.querySelector('#pi-browser:not([hidden])')){
    for(const id of ['summary-toggle','web-toggle']){
      if(!bar.querySelector('#'+id)?.offsetWidth)issues.push(id+' missing')
    }
  }
  for(const b of bar.querySelectorAll('button')){
    if(!b.getClientRects().length)continue
    if(b.id==='task-list')issues.push('duplicate task-list')
    const size=small?28:32
    const r=b.getBoundingClientRect()
    if(b.offsetWidth!==size||b.offsetHeight!==size||Math.abs(r.top+r.height/2-y)>.6)
      issues.push(b.id+' '+b.offsetWidth+'x'+b.offsetHeight+' offset '+(r.top+r.height/2-y))
  }
  return issues
}
