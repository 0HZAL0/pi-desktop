window.webLibrary=({panel,call,url,ask,error,current,state,layout})=>{
  const $=s=>panel.querySelector(s),root=$('.wb-library'),settings=$('.wb-settings')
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
  let signature=''
  function update(s){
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
    if(!owner||![0,2].includes(chat.mode))throw Error('请先打开普通聊天或编程对话')
    const entry=await call('mention',{id:t.id,title:t.title,url:t.url,kind})
    if(entry)ask.addReference(entry,owner)
  }
  window.piWebIdentity=(id,identity)=>state().tabs?.some(t=>t.id===id&&t.epoch===identity.epoch&&t.title===identity.title&&t.url===identity.url)
  const input=document.getElementById('input')
  const picker=make(document.body,'dialog')
  picker.className='wb-mentions'
  input.addEventListener('input',e=>{
    if(e.isComposing||!/(^|\s)@$/.test(input.value.slice(0,input.selectionStart))||!state().tabs?.some(t=>t.url)||![0,2].includes(chat?.mode))return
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
    if(e.key==='Enter')query.oninput()
    if(e.key==='Escape')end()
  }
  function end(){find.hidden=true;call('find',{text:''});layout()}
  button(find,'关闭',end)
  function shortcut(op){
    if(panel.hidden||ask.active)return
    hideSettings()
    if(op==='address'){url.focus();url.select()}
    else if(op==='find'){find.hidden=false;query.focus();layout()}
    else if(op==='in'||op==='out')call('zoom',{step:op==='in'?.1:-.1})
    else if(op==='new')$('[data-op=new]').click()
    else call(op)
  }
  window.pi.listen(e=>{if(e.type==='web-shortcut')shortcut(e.op)})
  panel.addEventListener('keydown',e=>{
    if(!e.ctrlKey||ask.active)return
    const op=({KeyL:'address',KeyF:'find',KeyW:'close',KeyT:e.shiftKey?'restore':'new',KeyP:'print',Equal:'in',Minus:'out'})[e.code]
    if(op){e.preventDefault();e.stopPropagation();shortcut(op)}
  })
  async function show(){
    const t=current(),r=await call('preferences')
    if(!r||!t||current()?.id!==t.id)return
    const {settings:s,tasks,types,models}=r
    root.replaceChildren()
    const origin=/^https?:/.test(t.url)?new URL(t.url).origin:''
    function section(title,open=false){
      const d=make(root,'details')
      make(d,'summary',title)
      d.open=open
      return d
    }
    function choice(parent,label,options,value,change){
      const row=make(parent,'label',label),select=make(row,'select')
      for(const [v,text] of options)make(select,'option',text).value=v
      select.value=value
      select.onchange=()=>change(select.value)
    }
    const config=(parent,label,key,options)=>choice(parent,label,options,s[key]||'',value=>call('configure',{key,value}))
    const basic=section('页面与标签',true)
    if(origin){
      make(basic,'p',origin+(origin.startsWith('https:')?' · HTTPS 加密连接':' · 连接未加密'))
      for(const [kind,label] of Object.entries({tab:'@ 标签',selection:'选中文字',view:'视口截图',full:'整页截图'}))
        button(basic,label,()=>reference(t,kind))
      for(const target of ['edge','chrome'])button(basic,'在 '+target+' 打开',()=>call('external',{target,id:t.id}))
      button(basic,'选择元素',()=>{hideSettings();ask.toggle()})
      for(const [op,label] of Object.entries({bookmark:'切换收藏',pin:t.pinned?'取消固定':'固定',duplicate:'复制标签',external:'在默认浏览器打开',print:'打印',pdf:'保存 PDF',find:'查找',out:'缩小',in:'放大'}))
        button(basic,label,()=>shortcut(op))
    }
    button(basic,'恢复关闭的标签',()=>shortcut('restore'))
    if(r.restore)button(basic,'恢复上次会话',()=>shortcut('session'))
    const identity=make(basic,'input');identity.placeholder='输入持久身份名'
    button(basic,'打开身份',()=>{hideSettings();return call('identity',{name:identity.value})})
    const permissions=section('站点权限与数据')
    if(origin){
      for(const [type,label] of Object.entries(types))
        choice(permissions,label,[['ask','询问'],['allow','允许'],['deny','拒绝']],s.rules[origin+' '+type]||(type==='read'?'allow':'ask'),value=>call('policy',{id:t.id,type,value}))
      button(permissions,'清除此站数据',()=>call('site-clear',{id:t.id}))
    }
    button(permissions,'选择下载目录',()=>call('directory'))
    make(permissions,'p',s.directory||'系统下载目录')
    const agent=section('独立浏览器任务')
    for(const [key,label] of [['model','浏览器模型'],['vision','视觉模型']])
      config(agent,label,key,[['',key==='vision'?'跟随浏览器模型':'跟随聊天'],...models.filter(x=>key==='model'||x.vision).map(x=>[x.key,x.key])])
    config(agent,'并行上限','limit',[1,2,3,4].map(n=>[n,n]))
    const task=make(agent,'textarea');task.placeholder='从当前网址启动独立任务'
    button(agent,'后台执行',async()=>{await call('start-job',{url:t.url,text:task.value});await show()})
    button(agent,'刷新任务',show)
    for(const job of tasks){
      make(agent,'p',job.status+' · '+job.steps+' 步 '+(job.summary||''))
      if(job.status==='待复核')button(agent,'重新观察并继续',()=>call('resume-job',{id:job.tab}))
      button(agent,'查看标签',()=>{hideSettings();return call('show',{id:job.tab})})
      button(agent,'添加结果与证据',()=>ask.addReference({id:crypto.randomUUID(),tab:job.tab,data:{name:'浏览器任务',job},comment:'请参考浏览器任务结果。'},chat.id))
    }
    for(const checkpoint of s.jobs.filter(x=>!tasks.some(j=>j.id===x.id)).slice(0,5)){
      make(agent,'p',checkpoint.origin+' · '+checkpoint.status+' · '+checkpoint.steps+' 步')
      if(!checkpoint.review)button(agent,'用上方任务重新观察站点',()=>call('start-job',{ref:checkpoint.id,text:task.value}))
      else make(agent,'small','可能已产生修改，请手动核实')
    }
    const timeline=section('录像与任务报告')
    config(timeline,'录像空间（MB）','retention',[4,8,16,32,64].map(n=>[n,n]))
    button(timeline,t.recording?'停止录像':'录制后台标签',()=>shortcut('record'))
    button(timeline,'导出报告',()=>call('report'))
    button(timeline,'查看时间线',async()=>{
      const frames=await call('timeline')
      if(!frames?.length){make(timeline,'p','暂无画面');return}
      const label=make(timeline,'p'),img=make(timeline,'img'),slider=make(timeline,'input')
      slider.type='range';slider.min=0;slider.max=frames.length-1;slider.value=0
      slider.oninput=()=>{
        const f=frames[slider.value];img.src=f.src
        label.textContent=new Date(f.time).toLocaleTimeString()+' · '+f.action+' · '+f.origin
      }
      slider.oninput()
      button(timeline,'播放',async()=>{
        slider.value=0
        for(let i=0;i<frames.length&&slider.isConnected&&!settings.hidden;i++){
          slider.value=i;slider.oninput();await new Promise(resolve=>setTimeout(resolve,700))
        }
      })
    })
    const history=section('搜索、收藏与历史')
    config(history,'搜索引擎','engine',[['bing','必应'],['google','Google'],['baidu','百度']])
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
  }
  return {update,show,destination}
}
