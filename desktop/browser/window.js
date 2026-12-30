// Adopt the live controls into an app-created blank document. There is only one
// instance of each tab, its draft, permission checks and native web contents.
window.workspaceWindow=({panel,panes,call,layout,error,glyph,arrangement,toggle})=>{
  let child,token,opening=false
  const full=panel.querySelector('[data-op=full]')
  const active=()=>!!child&&!child.closed
  const focus=()=>call('show-window')
  const theme=new MutationObserver(syncTheme)
  // File reviews, command approvals and settings still belong to the main
  // window. Don't leave a second set of controls active behind a modal.
  function syncDialog(){
    if(!active())return
    const blocked=!!document.querySelector('dialog:modal')
    if(blocked&&!panel.inert)void call('show-owner')
    panel.inert=blocked
  }
  function syncTheme(){
    if(!active())return
    const doc=child.document
    doc.body.style.cssText=document.body.style.cssText
    for(const name of ['dark','motion'])doc.body.classList.toggle(name,document.body.classList.contains(name))
    for(const key of ['spacing','reading','codeTheme'])doc.body.dataset[key]=document.body.dataset[key]||''
  }
  function restore(){
    if(!child)return
    const host=child
    child=null
    token=null
    theme.disconnect()
    document.removeEventListener('toggle',syncDialog,true)
    panel.inert=false
    if(panel.parentNode!==panes)panes.append(panel)
    full.setAttribute('aria-haspopup','dialog')
    full.setAttribute('aria-controls','wb-layout')
    const filled=panel.classList.contains('wb-full')
    glyph('full',filled?'minimize-2':'maximize-2',filled?'恢复工作面板分屏':'全屏显示工作面板')
    glyph('hide','x','收起工作面板')
    toggle.ariaLabel=toggle.dataset.tip=panel.hidden?'打开工作面板':'收起工作面板'
    arrangement.reset()
    layout()
    if(!host.closed)host.close()
  }
  window.pi.listen(e=>{
    if(e.type==='workspace-window-closed'&&e.token===token)restore()
  })
  async function open(){
    if(active())return focus()
    if(opening||panel.hidden)return
    opening=true
    try{
      token=await call('prepare-window')
      if(!token||panel.hidden)return
      const host=window.open('about:blank',token,'popup')
      if(!host)throw Error('无法打开工作面板窗口')
      child=host
      const doc=host.document
      doc.documentElement.lang='zh-CN'
      doc.title='Pi Desktop · 工作面板'
      doc.body.className='workspace-window'
      syncTheme()
      theme.observe(document.body,{attributeFilter:['class','style','data-spacing','data-reading','data-code-theme']})
      const styles=[...document.querySelectorAll('link[rel=stylesheet]')].map(source=>new Promise((resolve,reject)=>{
        const link=doc.createElement('link')
        link.rel='stylesheet'
        link.onload=resolve
        link.onerror=()=>reject(Error('无法载入工作面板样式'))
        link.href=source.href
        doc.head.append(link)
      }))
      await Promise.all(styles)
      if(host!==child)return
      if(panel.hidden||host.closed)return restore()
      installTooltips(host)
      installScrollbars(host)
      watchPixelRatio(scale=>alignInsets(scale,doc.documentElement),host)
      doc.addEventListener('keydown',e=>{
        if(e.target?.closest?.('.single-editor')&&!document.querySelector('dialog[open]'))preferencesUI.key(e)
        if(!e.defaultPrevented&&e.key==='Escape')panel.querySelector('.local-page')?.closeFind?.()
      })
      doc.body.append(panel)
      document.addEventListener('toggle',syncDialog,true)
      full.removeAttribute('aria-haspopup')
      full.removeAttribute('aria-controls')
      host.addEventListener('resize',layout)
      host.addEventListener('pagehide',()=>{if(child===host)restore()},{once:true})
      glyph('full','panel-right-open','放回主窗口')
      glyph('hide','x','关闭独立窗口并放回主窗口')
      toggle.ariaLabel=toggle.dataset.tip='转到工作面板窗口'
      arrangement.reset()
      layout()
      if(!await focus()&&child===host)throw Error('工作面板窗口已关闭')
      syncDialog()
    }catch(e){
      restore()
      error(e)
    }finally{opening=false}
  }
  return {open,active,focus,restore}
}
