;(()=>{
  const panel=document.createElement('section'),toggle=document.getElementById('web-toggle')
  panel.id='pi-browser'
  panel.hidden=true
  panel.innerHTML=`
    <div class="wb-row wb-top"><b>内置浏览器</b><button data-op="new" title="新建持久标签">＋</button>
      <button data-op="temp">临时</button><button data-op="settings">设置</button>
      <button data-op="full">全屏</button><button data-op="hide">隐藏</button></div>
    <div class="wb-row wb-tabs"></div>
    <div class="wb-row wb-nav">
      <button data-op="back" title="后退">←</button><button data-op="forward" title="前进">→</button>
      <button data-op="refresh" title="刷新">↻</button><input aria-label="网址" placeholder="输入网址，按 Enter 访问" spellcheck="false">
    </div>
    <div class="wb-row wb-controls"><span></span>
      <button data-op="pause">暂停</button><button data-op="take">接管</button>
      <button data-op="give">交给模型</button><button data-op="stop">停止</button></div>
    <div class="wb-error" role="alert" hidden></div>
    <div class="wb-screen"><div class="wb-picture"><img alt="网页实时预览" hidden>
      <div class="wb-pointer" hidden></div><div class="wb-note" hidden></div></div></div>
    <div class="wb-settings" hidden>
      <div class="wb-row"><button data-op="enabled"></button><button data-op="sound"></button></div>
      <p>网站默认无权限。仅在手动浏览时询问位置、摄像头、麦克风和通知权限。下载需逐次确认。</p>
      <h4>当前会话 Cookie</h4><div class="wb-domains"></div><button data-op="erase">清除此会话的网站数据</button>
      <h4>只读回放</h4><button data-op="play">播放操作轨迹</button>
      <div class="wb-replay" hidden><span></span><div class="wb-pointer" hidden></div></div>
      <h4>下载</h4><div class="wb-downloads"></div>
      <h4>本次窗口历史</h4><button data-op="clear">清除记录</button><div class="wb-history"></div>
    </div>`
  document.body.append(panel)
  const $=s=>panel.querySelector(s),button=op=>$('[data-op="'+op+'"]')
  const screen=$('.wb-screen'),settings=$('.wb-settings'),url=$('input'),pic=$('.wb-picture'),img=$('img')
  let state={},tab,lastBounds,lastTabs,fetching=false
  function error(e){$('.wb-error').hidden=false;$('.wb-error').textContent=e.message.slice(0,180)}
  const call=(op,extra={})=>window.pi.call('browser',{op,...extra}).catch(error)
  function layout(){
    const r=screen.getBoundingClientRect()
    const blocked=document.querySelector('dialog[open],:popover-open')
    const rect=!panel.hidden&&settings.hidden&&r.width&&r.height&&!blocked?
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
    if(fetching||panel.hidden||!settings.hidden||!tab||tab.manual||tab.crashed)return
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
    toggle.querySelector('span').textContent=active?.status||(s.tabs.length?String(s.tabs.length):'')
    toggle.classList.toggle('attention',!!active?.attention)
    panel.hidden=!s.visible
    if(!tab||panel.hidden){layout();return}
    if(tab.id!==previous?.id||tab.manual!==previous.manual){
      $('.wb-replay').hidden=true
      if(!settings.hidden)call('cookies').then(domains=>{$('.wb-domains').textContent=domains?.join(' · ')||'无'})
      img.hidden=true;img.removeAttribute('src');$('.wb-error').hidden=true
      url.value=tab.url
    }
    const signature=JSON.stringify(s.tabs.map(t=>[t.id,t.title,t.attention,t.id===s.selected]))
    if(signature!==lastTabs){
      lastTabs=signature
      const row=$('.wb-tabs');row.replaceChildren()
      for(const t of s.tabs){
        const b=document.createElement('button'),x=document.createElement('button')
        b.textContent=(t.attention?'● ':'')+(t.title||'新标签')
        b.dataset.op='show';b.dataset.id=t.id;b.title=t.title
        b.setAttribute('aria-selected',String(tab.id===t.id))
        x.textContent='×';x.dataset.op='close';x.dataset.id=t.id;x.title='关闭标签'
        row.append(b,x)
      }
    }
    if(document.activeElement!==url)url.value=tab.url
    for(const el of panel.querySelectorAll('.wb-nav button,input'))el.disabled=!tab.manual||tab.busy
    $('.wb-controls span').textContent=(tab.persistent?'持久':'临时')+' · '+tab.status
    button('pause').hidden=button('take').hidden=tab.manual
    button('pause').textContent=tab.paused?'继续':'暂停'
    button('give').hidden=!tab.manual||!s.enabled
    button('give').textContent=tab.owner?'交还':'交给模型'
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
    $('.wb-history').textContent=s.history.join('\n')||'无'
    $('.wb-downloads').textContent=s.downloads.map(x=>x.name+' · '+x.status).join('\n')||'无'
    layout()
  }
  window.pi.listen(e=>{if(e.type==='browser-state')render(e)})
  toggle.onclick=()=>{
    const target=state.tabs?.find(t=>t.attention)||state.tabs?.find(t=>t.busy)
    call(state.visible&&!target?'hide':'show',{id:target?.id})
  }
  url.onkeydown=e=>{
    if(e.key==='Enter'){
      const value=url.value.trim()
      if(value)call('go',{url:/^https?:\/\//i.test(value)?value:/^(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(value)?'http://'+value:'https://'+value})
    }
  }
  panel.onclick=async e=>{
    const b=e.target.closest('button')
    if(!b)return
    const {op,id}=b.dataset
    $('.wb-error').hidden=true
    if(op==='full'){
      b.textContent=panel.classList.toggle('wb-full')?'分屏':'全屏'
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
      screen.hidden=!settings.hidden
      layout()
      if(!settings.hidden)$('.wb-domains').textContent=(await call('cookies'))?.join(' · ')||'无'
      return
    }
    if(['new','temp','show','hide','take','give','close'].includes(op)){settings.hidden=true;screen.hidden=false}
    if(op==='new'||op==='temp'){await call('new',{persistent:op==='new'});url.focus();return}
    await call(op,{id})
  }
  call('state')
})()
