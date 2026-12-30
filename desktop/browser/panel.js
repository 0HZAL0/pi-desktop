;(()=>{
  const panel=document.createElement('section'),toggle=document.getElementById('web-toggle')
  panel.id='pi-browser'
  panel.hidden=true
  panel.innerHTML=`
    <div class="wb-divider" role="separator" aria-label="调整工作面板宽度，双击恢复默认" aria-orientation="vertical" tabindex="0"></div>
    <div class="wb-row wb-top">
      <div class="wb-tabs"></div><button data-op="new"></button><button data-op="temp"></button>
      <div class="wb-spacer"></div><button data-op="full"></button><button data-op="hide"></button>
    </div>
    <div class="wb-row wb-nav">
      <div class="wb-group"><button data-op="back"></button><button data-op="forward"></button><button data-op="refresh"></button></div>
      <label class="wb-address"><input aria-label="网址" placeholder="搜索或输入网址" spellcheck="false"></label>
      <button data-op="ask"></button><button data-op="give"></button><button data-op="jobs"></button><button data-op="settings"></button>
    </div>
    <div class="wb-bookmarks" hidden></div>
    <div class="wb-modal" hidden></div>
    <div class="wb-row wb-controls"><span></span>
      <button data-op="login-again" title="重新打开起始页，未保存的输入可能丢失">重开起始页</button><button data-op="pause">暂停</button><button data-op="take">接管</button>
      <button data-op="stop">停止</button></div>
    <div class="wb-error" role="alert" hidden></div>
    <div class="wb-screen"><button class="wb-empty" data-op="address">输入网址或搜索内容</button><small class="wb-help">打开网页后，可交给 Pi 操作，或选中内容询问 Pi</small><div class="wb-picture"><img alt="网页实时预览" hidden>
      <div class="wb-target" hidden></div><div class="wb-pointer" hidden></div><div class="wb-note" hidden></div></div></div>
    <div class="wb-center wb-library" hidden></div>
    <div class="wb-settings" hidden>
      <div class="wb-library"></div><details><summary>网站数据与隐私</summary><h4>当前会话 Cookie</h4><div class="wb-domains"></div><button data-op="erase">清除此会话的网站数据</button></details>
      <details><summary>操作轨迹</summary><button data-op="play">播放操作轨迹</button>
      <div class="wb-replay" hidden><span></span><div class="wb-pointer" hidden></div></div></details>
      <details><summary>下载记录</summary><div class="wb-downloads"></div></details>
      <details><summary>本次窗口历史</summary><button data-op="clear">清除记录</button><div class="wb-history"></div></details>
    </div>`
  document.body.append(panel)
  const $=s=>panel.querySelector(s),button=op=>$('[data-op="'+op+'"]')
  const screen=$('.wb-screen'),settings=$('.wb-settings'),url=$('input'),pic=$('.wb-picture'),img=$('img')
  const glyphs={jobs:['list-checks','任务中心'],ask:['mouse-pointer-square-dashed','询问 Pi'],new:['plus','新建标签'],temp:['hat-glasses','新建临时标签'],full:['maximize-2','全屏显示工作面板'],hide:['panel-right-close','收起工作面板'],
    back:['arrow-left','后退'],forward:['arrow-right','前进'],refresh:['rotate-cw','刷新'],settings:['ellipsis','更多工具'],give:['sparkles','交给模型']}
  function glyph(op,name,label){
    const b=button(op)
    b.ariaLabel=b.dataset.tip=label
    b.replaceChildren(icon(name))
    if(op==='give'||op==='ask')b.append(document.createTextNode(label))
  }
  for(const [op,args] of Object.entries(glyphs))glyph(op,...args)
  $('.wb-address').prepend(icon('globe'))
  $('.wb-empty').prepend(icon('globe'))
  url.onfocus=()=>{url.value=tab?.url||'';url.select()}
  function displayURL(){
    try{const u=new URL(tab.url);url.value=u.protocol==='https:'?u.host:u.origin}
    catch{url.value=''}
  }
  url.onblur=displayURL
  const tabs=$('.wb-tabs')
  function revealSelectedTab(){
    const group=tabs.querySelector('[aria-selected=true]')?.parentElement
    if(!group||!tabs.clientWidth)return
    const item=group.getBoundingClientRect(),view=tabs.getBoundingClientRect()
    if(item.right>view.right)tabs.scrollLeft+=Math.ceil(item.right-view.right)
    else if(item.left<view.left)tabs.scrollLeft-=Math.ceil(view.left-item.left)
  }
  // The work panel, title and available tab strip can all resize independently.
  const tabSize=new ResizeObserver(revealSelectedTab)
  tabSize.observe(tabs)
  tabs.onwheel=e=>{if(e.deltaY){e.currentTarget.scrollLeft+=e.deltaY;e.preventDefault()}}
  let state={},tab,lastBounds,lastTabs,fetching=false
  const divider=$('.wb-divider')
  function resize(width){
    if(width){
      const px=Math.round(Math.max(360,Math.min(innerWidth-340,width)))
      panel.style.setProperty('--wb-width',px+'px')
      if(panel.dataset.page&&panel.dataset.page!=='web')localStorage.setItem('pi.workspace.width.'+panel.dataset.page,px)
      else localStorage.piBrowserWidth=String(px)
    }else{
      panel.style.removeProperty('--wb-width')
      localStorage.removeItem('pi.workspace.width.'+panel.dataset.page)
      if(!panel.dataset.page||panel.dataset.page==='web')localStorage.removeItem('piBrowserWidth')
    }
  }
  const savedWidth=Number(localStorage.piBrowserWidth)
  if(Number.isFinite(savedWidth)&&savedWidth>0)panel.style.setProperty('--wb-width',savedWidth+'px')
  let resizePointer=null
  divider.onpointerdown=e=>{
    if(e.button!==0||resizePointer!==null)return
    divider.setPointerCapture(e.pointerId)
    resizePointer=e.pointerId
    panel.classList.add('wb-resizing');layout()
  }
  // Detaching the native page can drop capture and emit a buttonless move.
  window.addEventListener('pointermove',e=>{
    if(e.pointerId!==resizePointer||!(e.buttons&1))return
    if(!divider.hasPointerCapture(e.pointerId))divider.setPointerCapture(e.pointerId)
    resize(innerWidth-e.clientX)
  },true)
  function endResize(e){
    if(resizePointer===null||e.type!=='blur'&&e.pointerId!==resizePointer)return
    if(divider.hasPointerCapture(resizePointer))divider.releasePointerCapture(resizePointer)
    resizePointer=null
    panel.classList.remove('wb-resizing')
    layout()
  }
  window.addEventListener('pointerup',endResize,true)
  window.addEventListener('pointercancel',endResize,true)
  window.addEventListener('blur',endResize)
  divider.ondblclick=()=>resize(0)
  divider.onkeydown=e=>{
    if(e.key==='Home')resize(0)
    else if(e.key==='ArrowLeft'||e.key==='ArrowRight')resize(panel.offsetWidth+(e.key==='ArrowLeft'?24:-24))
    else return
    e.preventDefault()
  }
  const dismissed=new Set()
  const card=document.getElementById('web-progress')
  function activity(){
    const mine=state.tabs?.filter(t=>t.chatId&&t.chatId===chat?.id)||[]
    const needsTask=t=>t.jobCurrent&&['等待授权','预算耗尽','待复核','等待交还'].includes(t.job)
    const t=mine.find(t=>t.attention||t.paused)||mine.find(needsTask)||mine.find(t=>t.busy||t.running)||mine.find(t=>t.direct)
      ||mine.find(t=>t.jobCurrent&&t.job==='已完成'&&!dismissed.has(t.jobId))
    card.hidden=!t
    if(!t)return
    const label=card.querySelector('span')
    let site=''
    try{site=new URL(t.url).hostname}catch{}
    const done=t.jobCurrent&&t.job==='已完成'
    const details=done||needsTask(t)&&!t.manual
    let status=t.status
    if(details)status=t.job
    else if(t.paused)status='网页已暂停'
    else if(!t.busy&&!t.attention){
      if(t.running)status=t.phase||t.job
      else if(t.direct&&t.status==='已完成')status='已'+t.lastAction
    }
    const text=[status,site,t.steps?'第 '+t.steps+' 步':''].filter(Boolean).join(' · ')
    if(label.textContent!==text)label.textContent=label.title=text
    for(const b of card.querySelectorAll('button')){
      const op=b.dataset.web
      b.hidden=op==='dismiss'?!done:done?op!=='show':(t.manual||details)&&['pause','take'].includes(op)
      if(op==='pause')b.textContent=t.paused?'继续':'暂停'
      if(op==='show')b.textContent=details?(done?'查看结果':'处理任务'):t.attention?'查看并处理':'查看网页'
      b.onclick=async()=>{
        if(t.chatId!==chat?.id)return
        if(op==='dismiss'){dismissed.add(t.jobId);activity();return}
        if(op==='show'||op==='take'){center.close();settings.hidden=true;screen.hidden=false}
        await call(op,{id:t.id,fromChat:true})
        if(op==='show'&&details&&t.chatId===chat?.id)await center.open('任务')
      }
    }
  }
  window.piWebActivity=activity
  function error(e){
    const message=e.message.slice(0,180)
    if(panel.hidden){note(message);return}
    $('.wb-error').hidden=false;$('.wb-error').textContent=message
  }
  const ask=window.piAsk=window.createBrowserAsk({panel,screen,current:()=>tab,error})
  button('ask').dataset.tip='询问 Pi · Ctrl+Shift+.'
  const call=(op,extra={})=>{
    if(op==='close'&&window.piWorkspace?.guardClose(extra.id||tab?.id))return Promise.resolve()
    return window.pi.call('browser',{op,...extra}).catch(error)
  }
  const library=window.webLibrary({panel,call,url,ask,error,current:()=>tab,state:()=>state,layout})
  const center=window.browserCenter({panel,call,ask,error,current:()=>tab,state:()=>state,layout})
  function layout(){
    const r=screen.getBoundingClientRect()
    const blocked=panel.classList.contains('wb-resizing')||document.querySelector('dialog[open],:popover-open')
    const rect=(!tab?.manual||tab?.url)&&!panel.hidden&&settings.hidden&&center.hidden()&&r.width&&r.height&&!blocked?
      {x:Math.round(r.left),y:Math.round(r.top),width:Math.round(r.width),height:Math.round(r.height)}:null
    if(lastBounds!==JSON.stringify(rect)){lastBounds=JSON.stringify(rect);call('bounds',{rect})}
    if(img.naturalWidth){
      const k=Math.min(r.width/img.naturalWidth,r.height/img.naturalHeight)
      pic.style.width=img.naturalWidth*k+'px';pic.style.height=img.naturalHeight*k+'px'
    }
  }
  new ResizeObserver(layout).observe(screen)
  new MutationObserver(layout).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']})
  document.addEventListener('toggle',layout,true)
  img.onload=layout
  async function frame(){
    if(!center.hidden()||ask.active||fetching||panel.hidden||!settings.hidden||!tab||tab.manual||tab.crashed)return
    fetching=true
    const id=tab.id,epoch=tab.epoch,src=await call('frame',{id})
    if(src&&id===tab?.id&&epoch===tab.epoch&&!tab.manual&&!panel.hidden){img.src=src;img.hidden=false}
    fetching=false
  }
  async function preview(){
    try{await frame()}finally{setTimeout(preview,tab?.busy&&!panel.hidden?85:350)}
  }
  void preview()
  function render(s){
    state=s
    activity()
    const previous=tab
    tab=s.tabs.find(t=>t.id===s.selected)
    const active=s.tabs.find(t=>t.attention)||s.tabs.find(t=>t.busy)||s.tabs.find(t=>t.paused)
    toggle.setAttribute('aria-expanded',String(s.visible))
    toggle.dataset.tip=toggle.ariaLabel+(active?.status?' · '+active.status:'')
    toggle.querySelector('span').hidden=!active
    toggle.classList.toggle('attention',!!active?.attention)
    if(ask.active&&(!s.visible||previous?.id!==tab?.id))void ask.exit()
    panel.hidden=!s.visible
    center.update(s)
    if(!tab||panel.hidden){lastTabs=null;window.piWorkspace?.browser(s,tab);layout();return}
    if(tab.id!==previous?.id||tab.manual!==previous.manual||tab.epoch!==previous.epoch){
      $('.wb-replay').hidden=true
      if(!settings.hidden)call('cookies').then(domains=>{$('.wb-domains').textContent=domains?.join(' · ')||'无'})
      img.hidden=true;img.removeAttribute('src');$('.wb-error').hidden=true
      url.value=tab.url
    }
    const signature=JSON.stringify(s.tabs.map(t=>[t.id,t.title,t.pinned,t.attention,t.id===s.selected]))
    if(signature!==lastTabs){
      lastTabs=signature
      tabSize.disconnect()
      tabs.replaceChildren()
      tabSize.observe(tabs)
      for(const t of s.tabs){
        const b=document.createElement('button'),x=document.createElement('button')
        const group=document.createElement('div'),label=document.createElement('span')
        group.className='wb-tab'
        label.textContent=(t.pinned?'◆ ':'')+(t.title||'新标签')
        group.draggable=true
        group.ondragstart=e=>e.dataTransfer.setData('application/x-pi-tab',t.id)
        group.ondragover=e=>e.preventDefault()
        group.ondrop=e=>{
          e.preventDefault()
          const id=e.dataTransfer.getData('application/x-pi-tab')
          if(id&&id!==t.id)call('move',{id,before:t.id})
        }
        b.append(icon(t.persistent?'globe':'hat-glasses'),label)
        group.classList.toggle('attention',!!t.attention)
        b.dataset.op='show';b.dataset.id=t.id;b.dataset.tip=t.title||'新标签'
        b.setAttribute('aria-selected',String(tab.id===t.id))
        x.append(icon('x'));x.dataset.op='close';x.dataset.id=t.id;x.ariaLabel=x.dataset.tip='关闭标签'
        group.append(b,x);tabs.append(group)
        if(tab.id===t.id)tabSize.observe(group)
      }
    }
    if(document.activeElement!==url)displayURL()
    $('.wb-empty').hidden=!!tab.url||!tab.manual
    $('.wb-help').hidden=$('.wb-empty').hidden
    $('.wb-controls').hidden=!tab.owner
    for(const el of panel.querySelectorAll('.wb-group button,.wb-address input'))el.disabled=!tab.manual||tab.busy
    button('back').disabled||=!tab.back
    button('forward').disabled||=!tab.forward
    button('refresh').disabled||=!tab.url
    button('settings').setAttribute('aria-pressed',String(!settings.hidden))
    const status=(tab.persistent?'持久':'临时')+' · '+tab.status+(tab.recording?' · 录制中':'')
    $('.wb-controls span').textContent=$('.wb-controls span').title=status
    button('stop').textContent=tab.job?'停止任务':'停止操作'
    button('take').textContent='我来接管'
    button('login-again').hidden=!tab.attention||!tab.manual||tab.handoffKind!=='login'
    button('pause').hidden=button('take').hidden=tab.manual
    button('pause').textContent=tab.paused?'继续':'暂停'
    button('ask').disabled=!tab.url||!!tab.busy||!settings.hidden||![0,1,2].includes(chat?.mode)
    button('give').hidden=!tab.manual||!s.enabled||!tab.url
    glyph('give','sparkles',chat?.mode===1||tab.readGranted?(tab.readGranted?'撤销只读':'仅本次只读'):tab.owner?'交还 Pi':'交给 Pi')
    button('stop').hidden=!tab.owner
    const target=$('.wb-target')
    target.hidden=!tab.target||tab.manual
    if(!target.hidden){
      const {x,y,width,height}=tab.target
      Object.assign(target.style,{left:x*100+'%',top:y*100+'%',width:width*100+'%',height:height*100+'%'})
    }
    const pointer=$('.wb-pointer'),note=$('.wb-note')
    pointer.hidden=!tab.cursor||tab.manual
    if(tab.cursor){
      pointer.style.left=tab.cursor.x*100+'%';pointer.style.top=tab.cursor.y*100+'%'
      pointer.classList.toggle('press',!!tab.cursor.down)
    }
    note.hidden=!tab.note||tab.manual
    if(tab.note){
      const {x,y,w,h,label}=tab.note
      Object.assign(note.style,{left:x*100+'%',top:y*100+'%',width:w*100+'%',height:h*100+'%'})
      note.textContent=label
    }
    window.piWorkspace?.browser(s,tab)
    library.update(s)
    if(!settings.hidden&&previous?.id!==tab.id)void library.show()
    layout()
  }
  window.pi.listen(e=>{if(e.type==='browser-state')render(e)})
  toggle.onclick=()=>{
    const target=state.tabs?.find(t=>t.attention)||state.tabs?.find(t=>t.busy)
    call(state.visible&&!target?'hide':'show',{id:target?.id})
  }
  url.onkeydown=e=>{
    if(e.key==='Escape')url.blur()
    if(e.key==='Enter'){
      const value=library.destination(url.value.trim())
      if(value){url.blur();call('go',{url:/^https?:\/\//i.test(value)?value:/^(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(value)?'http://'+value:'https://'+value})}
    }
  }
  panel.onclick=async e=>{
    const b=e.target.closest('button')
    if(!b)return
    const {op,id}=b.dataset
    if(!op)return
    if(op==='jobs'){if(ask.active)await ask.exit();return center.open('任务')}
    if(!center.hidden())center.close()
    if(op==='ask')return ask.toggle()
    if(ask.active)await ask.exit()
    $('.wb-error').hidden=true
    if(op==='address'){url.focus();return}
    if(op==='full'){
      const full=panel.classList.toggle('wb-full')
      glyph('full',full?'minimize-2':'maximize-2',full?'恢复工作面板分屏':'全屏显示工作面板')
      layout();return
    }
    if(op==='play'){
      const records=await call('records'),replay=$('.wb-replay'),p=replay.querySelector('.wb-pointer')
      const id=tab.id
      replay.hidden=false
      b.disabled=true
      replay.querySelector('span').textContent='暂无记录'
      for(const r of records||[]){
        if(tab?.id!==id||settings.hidden||panel.hidden)break
        replay.querySelector('span').textContent=new Date(r.time).toLocaleTimeString()+' · '+r.action+' · '+r.origin
        const point=r.snapshot.pointer
        p.hidden=!point
        if(point){p.style.left=point.x*100+'%';p.style.top=point.y*100+'%'}
        await new Promise(resolve=>setTimeout(resolve,650))
      }
      b.disabled=false;return
    }
    if(op==='settings'||op==='erase'){
      if(op==='erase')await call('erase')
      else settings.hidden=!settings.hidden
      button('ask').disabled=!settings.hidden||!tab?.url||!!tab.busy||![0,1,2].includes(chat?.mode)
      button('settings').setAttribute('aria-pressed',String(!settings.hidden))
      screen.hidden=!settings.hidden
      layout()
      if(!settings.hidden){
        center.menu()
        await library.show()
        $('.wb-domains').textContent=(await call('cookies'))?.join(' · ')||'无'
      }
      return
    }
    if(['new','temp','show','hide','take','give','close'].includes(op)){settings.hidden=true;screen.hidden=false}
    if(op==='new'||op==='temp'){await call('new',{persistent:op==='new'});url.focus();return}
    await call(op,{id})
  }
  window.piBrowserLayout=layout
  window.piShowLocalTool=async()=>{
    if(ask.active)await ask.exit()
    if(!center.hidden())center.close()
    settings.hidden=true;screen.hidden=false
    button('settings').setAttribute('aria-pressed','false')
    layout()
  }
  window.piBrowserJobs=()=>center.open('任务')
  window.piNavigate=value=>{
    const next=library.destination(value)
    if(next)call('go',{id:tab?.id,url:/^https?:\/\//i.test(next)?next:/^(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(next)?'http://'+next:'https://'+next})
  }
  call('state')
})()
