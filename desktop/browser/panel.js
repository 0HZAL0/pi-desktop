;(()=>{
  const panel=document.createElement('section'),toggle=document.getElementById('web-toggle')
  panel.id='pi-browser'
  panel.hidden=true
  panel.innerHTML=`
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
      <button data-op="login-again">重新登录</button><button data-op="pause">暂停</button><button data-op="take">接管</button>
      <button data-op="stop">停止</button></div>
    <div class="wb-error" role="alert" hidden></div>
    <div class="wb-screen"><button class="wb-empty" data-op="address">输入网址开始浏览</button><div class="wb-picture"><img alt="网页实时预览" hidden>
      <div class="wb-pointer" hidden></div><div class="wb-note" hidden></div></div></div>
    <div class="wb-center wb-library" hidden></div>
    <div class="wb-settings" hidden>
      <div class="wb-row"><button data-op="enabled"></button><button data-op="sound"></button></div>
      <p>网站默认无权限。仅在手动浏览时询问位置、摄像头、麦克风和通知权限。下载按站点规则处理。</p>
      <div class="wb-library"></div><h4>当前会话 Cookie</h4><div class="wb-domains"></div><button data-op="erase">清除此会话的网站数据</button>
      <h4>只读回放</h4><button data-op="play">播放操作轨迹</button>
      <div class="wb-replay" hidden><span></span><div class="wb-pointer" hidden></div></div>
      <h4>下载</h4><div class="wb-downloads"></div>
      <h4>本次窗口历史</h4><button data-op="clear">清除记录</button><div class="wb-history"></div>
    </div>`
  document.body.append(panel)
  const $=s=>panel.querySelector(s),button=op=>$('[data-op="'+op+'"]')
  const screen=$('.wb-screen'),settings=$('.wb-settings'),url=$('input'),pic=$('.wb-picture'),img=$('img')
  const glyphs={jobs:['list-checks','任务中心'],ask:['mouse-pointer-square-dashed','询问 Pi'],new:['plus','新建标签'],temp:['hat-glasses','新建临时标签'],full:['maximize-2','全屏'],hide:['panel-right-close','隐藏浏览器'],
    back:['arrow-left','后退'],forward:['arrow-right','前进'],refresh:['rotate-cw','刷新'],settings:['ellipsis','浏览器设置'],give:['sparkles','交给模型']}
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
  $('.wb-tabs').onwheel=e=>{if(e.deltaY){e.currentTarget.scrollLeft+=e.deltaY;e.preventDefault()}}
  let state={},tab,lastBounds,lastTabs,fetching=false
  function error(e){$('.wb-error').hidden=false;$('.wb-error').textContent=e.message.slice(0,180)}
  const ask=window.piAsk=window.createBrowserAsk({panel,screen,current:()=>tab,error})
  button('ask').dataset.tip='询问 Pi · Ctrl+Shift+.'
  const call=(op,extra={})=>window.pi.call('browser',{op,...extra}).catch(error)
  const library=window.webLibrary({panel,call,url,ask,error,current:()=>tab,state:()=>state,layout})
  const center=window.browserCenter({panel,call,ask,error,current:()=>tab,state:()=>state,layout})
  function layout(){
    const r=screen.getBoundingClientRect()
    const blocked=document.querySelector('dialog[open],:popover-open')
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
    const id=tab.id,src=await call('frame',{id})
    if(src&&id===tab?.id&&!tab.manual){img.src=src;img.hidden=false}
    fetching=false
  }
  setInterval(frame,200)
  function render(s){
    state=s
    const previous=tab
    tab=s.tabs.find(t=>t.id===s.selected)
    const active=s.tabs.find(t=>t.attention)||s.tabs.find(t=>t.busy)||s.tabs.find(t=>t.paused)
    toggle.setAttribute('aria-expanded',String(s.visible))
    toggle.dataset.tip=active?.status||'内置浏览器'
    toggle.querySelector('span').hidden=!active
    toggle.classList.toggle('attention',!!active?.attention)
    if(ask.active&&(!s.visible||previous?.id!==tab?.id))void ask.exit()
    panel.hidden=!s.visible
    center.update(s)
    if(!tab||panel.hidden){lastTabs=null;layout();return}
    if(tab.id!==previous?.id||tab.manual!==previous.manual){
      $('.wb-replay').hidden=true
      if(!settings.hidden)call('cookies').then(domains=>{$('.wb-domains').textContent=domains?.join(' · ')||'无'})
      img.hidden=true;img.removeAttribute('src');$('.wb-error').hidden=true
      url.value=tab.url
    }
    const signature=JSON.stringify(s.tabs.map(t=>[t.id,t.title,t.pinned,t.attention,t.id===s.selected]))
    if(signature!==lastTabs){
      lastTabs=signature
      const row=$('.wb-tabs');row.replaceChildren()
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
        group.append(b,x);row.append(group)
        if(tab.id===t.id)queueMicrotask(()=>group.scrollIntoView({block:'nearest',inline:'nearest'}))
      }
    }
    if(document.activeElement!==url)displayURL()
    $('.wb-empty').hidden=!!tab.url||!tab.manual
    $('.wb-controls').hidden=!tab.owner
    for(const el of panel.querySelectorAll('.wb-group button,.wb-address input'))el.disabled=!tab.manual||tab.busy
    button('back').disabled||=!tab.back
    button('forward').disabled||=!tab.forward
    button('refresh').disabled||=!tab.url
    button('settings').setAttribute('aria-pressed',String(!settings.hidden))
    $('.wb-controls span').textContent=(tab.persistent?'持久':'临时')+' · '+tab.status+(tab.recording?' · 录制中':'')
    button('login-again').hidden=!tab.attention||!tab.manual
    button('pause').hidden=button('take').hidden=tab.manual
    button('pause').textContent=tab.paused?'继续':'暂停'
    button('ask').disabled=!tab.url||!!tab.busy||!settings.hidden||![0,2].includes(chat?.mode)
    button('give').hidden=!tab.manual||!s.enabled||!tab.url
    if(tab.owner!==previous?.owner)glyph('give','sparkles',tab.owner?'交还':'交给模型')
    button('stop').hidden=!tab.owner
    button('enabled').textContent='模型访问 · '+(s.enabled?'开':'关')
    button('sound').textContent='接管提示音 · '+(s.sound?'开':'关')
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
      glyph('full',full?'minimize-2':'maximize-2',full?'分屏':'全屏')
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
      button('ask').disabled=!settings.hidden||!tab?.url||!!tab.busy||![0,2].includes(chat?.mode)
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
  call('state')
})()
