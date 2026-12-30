window.webLibrary=({panel,call,url,ask,error,current,state,layout})=>{
  const $=s=>panel.querySelector(s),settings=$('.wb-settings'),root=settings.querySelector('.wb-library')
  const make=(parent,tag,text='')=>{
    const el=document.createElement(tag)
    el.textContent=text
    parent.append(el)
    return el
  }
  function button(parent,text,fn){
    const b=make(parent,'button',text)
    b.type='button'
    b.onclick=async e=>{
      e.stopPropagation()
      try{await fn()}catch(e){error(e)}
    }
    return b
  }
  const engines={bing:'https://www.bing.com/search?q=',google:'https://www.google.com/search?q=',baidu:'https://www.baidu.com/s?wd='}
  function destination(value){
    if(!value||/^(https?:\/\/|localhost\b|\[::1\])|^[^\s/]+\.[^\s/]+/i.test(value))return value
    return engines[state().engine||'bing']+encodeURIComponent(value)
  }
  const suggestions=make(panel,'datalist')
  suggestions.id='web-suggestions';url.setAttribute('list',suggestions.id)
  let signature='',findTab
  function update(s){
    if(!find.hidden&&findTab!==s.selected)find.hidden=true
    const key=JSON.stringify([s.history,s.bookmarks,s.downloads])
    if(signature===key)return
    signature=key
    suggestions.replaceChildren()
    for(const x of new Set([...s.bookmarks,...s.history]))make(suggestions,'option').value=x
    const downloads=$('.wb-downloads')
    downloads.replaceChildren()
    for(const x of s.downloads){
      const row=make(downloads,'div',x.name+' · '+x.status+' '+(x.total?Math.floor(100*x.received/x.total)+'%':''))
      if(x.file)button(row,'显示位置',()=>call('locate-download',{ref:x.id}))
      if(x.status==='下载中')button(row,'取消',()=>call('cancel-download',{ref:x.id}))
    }
  }
  function hideSettings(){
    settings.hidden=true;$('.wb-screen').hidden=false
    $('[data-op=settings]').setAttribute('aria-pressed','false')
    layout()
  }
  async function reference(t,kind){
    const owner=chat?.id
    if(!owner||![0,1,2].includes(chat.mode))throw Error('请先打开对话')
    const entry=await call('mention',{id:t.id,title:t.title,url:t.url,kind})
    if(entry)ask.addReference(entry,owner)
  }
  window.piWebDocument=async kind=>{
    const t=current(),owner=chat?.id
    if(!owner||!t?.url||!['body','selection'].includes(kind))throw Error('请先打开需要导入的网页')
    const {id,title,url,epoch}=t
    const entry=await window.pi.call('browser',{op:'mention',id,title,url,kind})
    if(owner!==chat?.id||current()?.id!==id||epoch!==entry?.identity?.epoch||!window.piWebIdentity(id,entry.identity))
      throw Error('会话或网页已变化，请重新选择')
    return {title,body:entry.data.text,source:new URL(url).origin}
  }
  window.piWebIdentity=(id,identity)=>state().tabs?.some(t=>t.id===id&&t.epoch===identity.epoch&&t.title===identity.title&&t.url===identity.url)
  const input=document.getElementById('input')
  const picker=make(document.body,'dialog')
  picker.className='wb-mentions'
  input.addEventListener('input',e=>{
    if(e.isComposing||!/(^|\s)@$/.test(input.value.slice(0,input.selectionStart))||!state().tabs?.some(t=>t.url)||![0,1,2].includes(chat?.mode))return
    const pos=input.selectionStart
    picker.replaceChildren()
    make(picker,'strong','引用网页标签')
    const chosen=[]
    for(const t of state().tabs.filter(t=>/^https?:/.test(t.url))){
      const row=make(picker,'label'),box=make(row,'input')
      box.type='checkbox'
      make(row,'span',t.title+' · '+new URL(t.url).host)
      chosen.push([box,t])
    }
    button(picker,'添加引用',async()=>{
      const selected=chosen.filter(([box])=>box.checked)
      picker.close()
      if(selected.length){
        input.setRangeText('',pos-1,pos,'end')
        input.dispatchEvent(new Event('input',{bubbles:true}))
        for(const [,t] of selected)await reference(t,'tab')
      }
    })
    button(picker,'取消',()=>picker.close())
    picker.showModal()
  })
  const find=make(panel,'div')
  find.className='wb-row wb-find';find.hidden=true
  panel.insertBefore(find,$('.wb-screen'))
  const query=make(find,'input')
  query.placeholder='在页面内查找'
  query.oninput=()=>call('find',{text:query.value})
  query.onkeydown=e=>{
    if(e.isComposing)return
    if(e.key==='Enter')query.oninput()
    if(e.key==='Escape'){e.preventDefault();end()}
  }
  function end(){find.hidden=true;call('find',{text:''});layout()}
  button(find,'关闭',end)
  function shortcut(op){
    if(panel.hidden||ask.active)return
    hideSettings()
    if(op==='address'){url.focus();url.select()}
    else if(op==='find'){
      if(window.piWorkspace?.findLocal())return
      findTab=current()?.id
      find.hidden=false;query.focus();layout()
    }
    else if(op==='in'||op==='out')call('zoom',{step:op==='in'?.1:-.1})
    else if(op==='new')$('[data-op=new]').click()
    else call(op)
  }
  window.pi.listen(e=>{if(e.type==='web-shortcut')shortcut(e.op)})
  panel.addEventListener('keydown',e=>{
    if(!e.ctrlKey||ask.active||e.defaultPrevented||e.isComposing||e.target.closest?.('.single-editor'))return
    if(e.altKey||e.shiftKey&&e.code!=='KeyT')return
    const op=({KeyL:'address',KeyF:'find',KeyW:'close',KeyT:e.shiftKey?'restore':'new',KeyP:'print',Equal:'in',Minus:'out'})[e.code]
    if(op){e.preventDefault();e.stopPropagation();shortcut(op)}
  })
  async function show(){
    const t=current(),r=await call('preferences')
    if(!r||!t||current()?.id!==t.id)return
    const {settings:s}=r
    root.replaceChildren()
    const origin=/^https?:/.test(t.url)?new URL(t.url).origin:''
    function section(title,open=false){
      const d=make(root,'details')
      make(d,'summary',title)
      d.open=open
      return d
    }
    const basic=section('页面与标签',true)
    if(origin){
      make(basic,'p',origin+(origin.startsWith('https:')?' · HTTPS 加密连接':' · 连接未加密'))
      const share=section('引用网页内容与标注')
      for(const [kind,label] of Object.entries({tab:'@ 标签',body:'引用正文',selection:'选中文字',view:'视口截图',full:'整页截图'}))
        button(share,label,()=>reference(t,kind))
      for(const target of ['edge','chrome'])button(basic,'在 '+target+' 打开',()=>call('external',{target,id:t.id}))
      button(share,'选择元素',()=>{hideSettings();ask.toggle()})
      for(const [op,label] of Object.entries({bookmark:'切换收藏',pin:t.pinned?'取消固定':'固定',duplicate:'复制标签',external:'在默认浏览器打开',print:'打印',pdf:'保存 PDF',find:'查找',out:'缩小',in:'放大'}))
        button(basic,label,()=>shortcut(op))
    }
    button(basic,'恢复关闭的标签',()=>shortcut('restore'))
    if(r.restore)button(basic,'恢复上次会话',()=>shortcut('session'))
    if(origin){
      const folder=make(basic,'input');folder.placeholder='收藏文件夹'
      button(basic,'添加到文件夹',async()=>{await call('bookmark',{folder:folder.value,add:true});await show()})
      button(basic,'站点证书',async()=>make(basic,'pre',JSON.stringify(await call('tls'),null,2)))
      button(basic,'清除此站数据',()=>call('site-clear',{id:t.id}))
    }
    const history=section('收藏与历史')
    for(const [key,label] of Object.entries({history:'历史',bookmarks:'收藏',downloads:'下载记录',timeline:'录像和轨迹'}))
      button(history,'清除'+label,async()=>{await call('clear-category',{key});await show()})
    const filter=make(history,'input'),links=make(history,'div')
    filter.placeholder='搜索收藏和历史'
    filter.oninput=()=>{
      links.replaceChildren()
      for(const link of new Set([...s.bookmarks,...s.history])){
        if(!link.toLowerCase().includes(filter.value.toLowerCase()))continue
        button(links,(s.bookmarks.includes(link)?'★ ':'')+link,async()=>{
          hideSettings();await call('new',{persistent:true});await call('go',{url:link})
        })
      }
    }
    filter.oninput()
    for(const folder of new Set(s.bookmarks.map(x=>s.folders[x]).filter(Boolean))){
      const group=make(history,'details');make(group,'summary','收藏 · '+folder)
      for(const link of s.bookmarks.filter(x=>s.folders[x]===folder))
        button(group,link,async()=>{hideSettings();await call('new',{persistent:true});await call('go',{url:link})})
    }
    for(const name of new Set(s.dates.map(x=>new Date(x.time).toLocaleDateString()))){
      const group=make(history,'details');make(group,'summary',name)
      for(const row of s.dates.filter(x=>new Date(x.time).toLocaleDateString()===name))
        button(group,row.url,async()=>{hideSettings();await call('new',{persistent:true});await call('go',{url:row.url})})
    }
  }
  return {update,show,destination}
}
