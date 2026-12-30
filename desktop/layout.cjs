const fs=require('node:fs'),path=require('node:path')
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
module.exports=async(win,dir)=>{
  fs.mkdirSync(dir,{recursive:true})
  const wc=win.webContents
  const js=code=>wc.executeJavaScript(code)
  const shot=async name=>{
    await sleep(180)
    const image=await wc.capturePage()
    fs.writeFileSync(path.join(dir,name+'.png'),image.resize({width:Math.min(1240,image.getSize().width)}).toPNG())
  }
  const original=win.getContentSize()
  await js("document.body.classList.remove('motion');input.blur()")
  await shot('home')
  await js("by('new-project').click()")
  await shot('new-project')
  await js("document.body.classList.add('dark')")
  await shot('new-project-dark')
  await js("by('project-dialog').close();document.body.classList.remove('dark')")
  await js(`(()=>{
    const library=info.library
    const folders=[info.root,'D:/work/Pi Desktop','D:/work/很长的项目名称'+'示例'.repeat(12),'D:/work/文档']
    const chats=['侧栏布局调整','组件库整理','测试会话分组','新功能想法'].map((title,id)=>({id,title,folder:folders[[1,2,1,0][id]]}))
    info.library={folders,chats,projectMeta:{[folders[2]]:{folded:true}}}
    try{recent()}finally{info.library=library}
    const groups=document.querySelectorAll('.project-group')
    if(groups.length!==3||document.querySelector('.project-toggle [data-lucide="chevron-down"]')||
      groups[0].querySelectorAll('.recent-row').length!==2||
      groups[0].lastChild.hidden||!groups[1].lastChild.hidden||!groups[2].querySelector('.project-empty')||
      by('recent').children.length!==4||by('history-list').scrollWidth>by('history-list').clientWidth)
      throw Error('Project grouping or overflow')
  })()`)
  await shot('projects')
  await js("recent()")
  await js(`for(const title of ['项目目录结构','界面设计调整','长对话标题'.repeat(8)]){
    by('recent').append(button(null,title,()=>{}))
  }
  by('recent').firstElementChild.classList.add('selected')`)
  await sleep(200)
  const rail=await wc.capturePage({x:0,y:0,width:252,height:original[1]})
  fs.writeFileSync(path.join(dir,'sidebar.png'),rail.toPNG())
  await js(`for(let i=0;i<40;i++)by('recent').append(button(null,'对话 '+(i+1),()=>{}))
    by('profile').classList.add('selected')
    by('new').classList.add('selected')`)
  await sleep(180)
  const full=await wc.capturePage({x:0,y:0,width:252,height:original[1]})
  fs.writeFileSync(path.join(dir,'full.png'),full.toPNG())
  await js("document.body.classList.add('dark')")
  await sleep(180)
  const profile=await wc.capturePage({x:0,y:original[1]-104,width:268,height:104})
  fs.writeFileSync(path.join(dir,'profile.png'),profile.toPNG())
  await js("document.body.classList.remove('dark')")
  await js("by('profile').classList.remove('selected');by('new').classList.remove('selected')")
  await js('recent()')
  // The last visited page may be the short account pane. Shortcuts always overflow.
  await js("settings('keys')")
  await shot('settings')
  await checkScrollbars(wc,js)
  await js("modal.close();manageFeatures()")
  await shot('features')
  await js("modal.close();active('项目概览');render([{role:'user',content:'帮我整理一下项目的目录结构。'},{role:'assistant',content:'## 项目结构\\n\\nPi Desktop 使用 Electron 构建，主要包含以下模块。\\n\\n- 主进程与 Pi 的通信\\n- 桌面窗口和对话界面\\n- 本地会话管理\\n\\n```sh\\nnpm run desktop\\n```'}])")
  await shot('chat')
  await js("render([{role:'assistant',content:'~~~js\\n'+ 'x'.repeat(400)+'\\n~~~'}]);$('article pre').scrollLeft=64")
  await sleep(180)
  if(!await js("$('article pre').scrollLeft>0 && $('article pre').classList.contains('bar-scrolling') && !feed.classList.contains('bar-scrolling')"))
    throw Error('Code scrollbar did not scroll independently')
  const titleAligned=await js(`(async()=>{
    motion.sync()
    const gap=()=>by('title').getBoundingClientRect().left-by('mode').getBoundingClientRect().right
    const rail=$('aside')
    for(const id of ['hide','show']){
      by(id).click()
      do{
        const distance=gap()
        if(distance<15.9||distance>24.1)return false
        await new Promise(requestAnimationFrame)
      }while(rail.getAnimations().some(a=>a.transitionProperty==='margin-left'))
      if(Math.abs(gap()-(id==='hide'?16:24))>.1)return false
    }
    document.body.classList.remove('motion')
    return true
  })()`)
  if(!titleAligned)throw Error('Conversation title moved out of sync with the mode switch')
  await js("active('');article.replaceChildren()")
  const minimum=win.getMinimumSize()
  // Windows may add non-client pixels to a minimum-size window.
  win.setMinimumSize(700,500)
  for(const [w,h] of [[760,550],[960,640],[1240,820],[1440,900],[1920,1080]]){
    win.setContentSize(w,h)
    await sleep(150)
    if(!await js(`innerWidth===${w} && innerHeight===${h}`))throw Error('Unexpected viewport '+await js('[innerWidth,innerHeight]'))
    if(w===760)await shot('compact')
    const result=await js('('+measure.toString()+')()')
    if(result.errors.length)throw Error(w+'x'+h+': '+result.errors.join(', '))
    console.log('PASS layout',w,h,'max offset',result.max.toFixed(3))
  }
  win.setMinimumSize(...minimum)
  win.setContentSize(...original)
  // Let the final resize and queued dialog close events settle before hover tests.
  await sleep(150)
  await js('motion.sync();input.focus()')
}

async function checkScrollbars(wc,js){
  const {x,y,width}=await js(`(()=>{
    const list=by('list'),r=list.getBoundingClientRect()
    return {x:Math.round(r.right-6),y:Math.round(r.top+50),width:list.firstChild.getBoundingClientRect().width}
  })()`)
  const mouse=(type,x,y,pressed=false)=>wc.sendInputEvent({type,x,y,button:'left',clickCount:1,modifiers:pressed?['leftButtonDown']:[]})
  const check=async(size,label)=>{
    const state=await js(`(()=>{
      const list=by('list'),css=getComputedStyle(list),row=list.firstChild.getBoundingClientRect()
      return {size:parseFloat(css.getPropertyValue('--bar-width')),width:row.width,top:list.scrollTop}
    })()`)
    if(state.size!==size||Math.abs(state.width-width)>.1)throw Error('Scrollbar '+label+' '+JSON.stringify(state))
    return state.top
  }
  mouse('mouseMove',x-100,y)
  await sleep(650)
  await check(0,'row hover')
  wc.sendInputEvent({type:'mouseWheel',x:x-100,y,deltaX:0,deltaY:-72,canScroll:true})
  await sleep(240)
  const start=await check(4,'scroll')
  if(start<=0)throw Error('Wheel did not scroll settings')
  await sleep(660)
  await check(0,'idle')
  mouse('mouseMove',x,y+60)
  await sleep(680)
  await check(6,'edge hover')
  mouse('mouseDown',x,y+60,true)
  try{
    mouse('mouseMove',x-32,y+135,true)
    await sleep(680)
    if(await check(6,'drag outside')<=start)throw Error('Scrollbar drag did not move')
  }finally{mouse('mouseUp',x-32,y+135)}
  await sleep(850)
  await check(0,'released')
  await js("by('list').scrollTop=0")
  console.log('PASS scrollbar edge, scroll, drag, idle and stable row width')
}

// Runs inside the isolated test window. No model requests or saved preferences.
function measure(){
  const r=s=>$(s).getBoundingClientRect()
  const x=s=>(r(s).left+r(s).right)/2
  const y=s=>(r(s).top+r(s).bottom)/2
  const errors=[]
  let max=0
  function same(label,a,b){
    const delta=Math.abs(a-b)
    max=Math.max(max,delta)
    if(delta>1)errors.push(label+' '+delta.toFixed(2))
  }
  function fit(selector){
    const node=$(selector)
    if(node.scrollWidth>node.clientWidth+1)errors.push(selector+' overflows')
  }
  function checkMenuRows(id,selector){
    const menu=r('#'+id+'-menu'),list=by(id+'-list'),row=list.querySelector(selector)
    if(!row)return errors.push(id+' missing test row')
    const width=row.getBoundingClientRect().width
    const extra=Array.from({length:24},()=>row.cloneNode(true))
    list.append(...extra)
    const rect=row.getBoundingClientRect()
    if(list.scrollHeight<=list.clientHeight)errors.push(id+' menu did not scroll')
    same(id+' row width with scrollbar',rect.width,width)
    same(id+' row insets',rect.left-menu.left,menu.right-rect.right)
    extra.forEach(node=>node.remove())
  }
  const originals=['user','greeting'].map(id=>by(id).textContent)
  const name='很长的项目和用户名'.repeat(10)
  for(const dark of [false,true]){
    document.body.classList.toggle('dark',dark)
    const expandedIcons={}
    for(const collapsed of [false,true]){
      setSidebarCollapsed(collapsed)
      active('')
      const initialBox=r('#box')
      same('center',x('#box'),x('main'))
      same('composer inset',innerHeight-r('#center').bottom,16)
      same('greeting',(r(by('assistant-hero').hidden?'#greeting-mark':'#assistant-hero').left+r('#greeting').right)/2,x('#box'))
      same('greeting height',y('#greeting'),(r('main header').bottom+r('#center').top-12)/2)
      if(!by('notice').textContent)same('composer bottom',r('#center').bottom,r('#box').bottom)
      same('send',r('#box').right-r('#send').right,r('#box').bottom-r('#send').bottom)
      const border=parseFloat(getComputedStyle(by('box')).borderRightWidth)
      same('send inset',initialBox.right-r('#send').right-border,8)
      same('add inset',r('#add').left-initialBox.left-border,8)
      same('composer tool gap',r('#tools').top-r('#input').bottom,4)
      same('toggle axis',x(collapsed?'#show':'#hide'),25)
      same('toggle height',r(collapsed?'#show':'#hide').height,r('#web-toggle').height)
      for(const id of ['new','search']){
        const button=r('#'+id+'-collapsed')
        if(!collapsed){
          expandedIcons[id]=r('#'+id+' svg')
          if(button.width)errors.push('duplicate button '+id)
          continue
        }
        const toggle=r('#show'),icon=r('#'+id+'-collapsed svg')
        same(id+' left',button.left,toggle.left)
        same(id+' width',button.width,toggle.width)
        same(id+' height',button.height,toggle.height)
        same(id+' icon axis',x('#'+id+'-collapsed svg'),x('#show svg'))
        for(const edge of ['left','top','right','bottom']){
          same(id+' icon '+edge,icon[edge],expandedIcons[id][edge])
        }
        if(button.right>=r('#box').left)errors.push(id+' overlaps composer')
      }
      if(collapsed)same('new chat below title bar',y('#new-collapsed'),r('main>header').bottom+parseFloat(getComputedStyle(document.body).getPropertyValue('--nav-row'))/2)
      same('caption center',y('#mode'),y('#web-toggle'))
      same('mode center',y('#mode'),y(collapsed?'#show':'#hide'))
      same('mode placement',collapsed?r('#mode').left:r('aside').right-r('#mode').right,collapsed?52:8)
      same('mode thumb',x('#mode-thumb'),x('#mode [aria-checked=true]'))
      fit('#mode')
      if(r('#mode').left<=r(collapsed?'#show':'#hide').right)errors.push('mode overlap')
      for(const header of document.querySelectorAll('header')){
        if(getComputedStyle(header).webkitAppRegion!=='drag')continue
        const drag=header.getBoundingClientRect()
        if(drag.left<r('#mode').right && drag.right>r('#mode').left &&
          drag.top<r('#mode').bottom && drag.bottom>r('#mode').top)errors.push('mode in native drag region')
      }
      if(!collapsed){
        same('settings icon center inset',r('#profile').right-x('#profile>svg'),22)
        if(!by('assistant-divider').hidden){
          same('sidebar icons',x('#profile>svg'),x('#assistant>svg'))
          same('assistant arrow center',y('#assistant>svg'),y('#assistant'))
        }
        same('settings icon center',y('#profile>svg'),y('#user'))
        same('rail',x('#hide svg'),x('#profile .avatar'))
        same('profile center',y('#profile'),y('#profile .avatar'))
        same('profile outer gaps',r('#profile').left,innerHeight-r('#profile').bottom)
        const divider=getComputedStyle(by('profile'),'::before')
        same('divider left',parseFloat(divider.left),0)
        same('divider right',parseFloat(divider.right),0)
        const recentList=by('recent')
        for(const count of [1,40]){
          recentList.replaceChildren(...Array.from({length:count},()=>button(null,name,()=>{})))
          const history=by('history-list')
          if((history.scrollHeight>history.clientHeight)!==(count===40))errors.push('scroll fixture')
          for(const row of document.querySelectorAll('nav button,#recent button,#profile')){
            const rect=row.getBoundingClientRect()
            same('sidebar left',rect.left,Math.round(5*devicePixelRatio)/devicePixelRatio)
            same('sidebar right',r('aside').right-parseFloat(getComputedStyle($('aside')).borderRightWidth)-rect.right,rect.left)
          }
        }
        recent()
      }
      const short=r('#input').height
      const line=parseFloat(getComputedStyle(input).lineHeight)
      same('single-line input',short,line+8)
      input.value='第一行\n第二行'
      same('newline grows upward',r('#box').top,initialBox.top-line)
      input.value=name
      if(r('#input').height<=short)errors.push('long text did not wrap')
      same('wrapped composer width',r('#box').width,initialBox.width)
      same('wrapped composer bottom',r('#box').bottom,initialBox.bottom)
      input.value='一行'
      same('composer shrinks back',r('#box').height,initialBox.height)
      by('user').textContent=by('greeting').textContent=name
      if(!collapsed){
        same('long name settings icon center inset',r('#profile').right-x('#profile>svg'),22)
        if(r('#user').right>r('#profile>svg').left)errors.push('name overlaps settings icon')
        fit('#profile')
      }
      $('#model span').textContent=name
      input.value='多行输入\n'.repeat(20)
      files=Array.from({length:5},(_,i)=>({name:name+i+'.md',size:1,pending:true}))
      attachments()
      if(r('#file-refs').height<=short||r('#center').top<40||r('#center').bottom>innerHeight)errors.push('multi-line bounds')
      same('growing composer stays anchored',r('#box').bottom,initialBox.bottom)
      if(r('#greeting').bottom>r('#box').top)errors.push('greeting overlaps composer')
      same('attachment',r('#file-refs .att-card').left,r('#file-refs').left+parseFloat(getComputedStyle(input).paddingLeft))
      same('add icon left',r('#add svg').left,r('#file-refs .att-card').left)
      same('add icon width',r('#add svg').width,20)
      same('add icon height',r('#add svg').height,20)
      for(const id of ['add','model','effort'])same(id,r('#'+id).bottom,r('#send').bottom)
      for(const selector of ['#box','#tools','#attachments','main','#center','aside'])fit(selector)
      input.value=''
      files=[]
      attachments()
      by('user').textContent=originals[0]
      by('greeting').textContent=originals[1]
      showModel()
      active(name)
      for(const edge of ['top','bottom','left','right'])same('composer '+edge,initialBox[edge],r('#box')[edge])
      const radius=parseFloat(getComputedStyle(by('box')).borderTopLeftRadius)
      same('feed behind composer corners',r('#feed').bottom-r('#box').top,radius)
      render([{role:'user',content:name},{role:'assistant',content:'# 一级标题\n\n## 二级标题\n\n### 三级标题\n\n#### 四级标题\n\n##### 五级标题\n\n###### 六级标题\n\n'+name.repeat(30)+'\n\n    '+name}])
      if(!r('article h1').height||feed.scrollHeight<=feed.clientHeight)errors.push('heading or scroll')
      const userText=getComputedStyle($('.question')),replyText=getComputedStyle($('.answer>p'))
      for(const [index,size] of ['27px','23px','20px','17px','16px',replyText.fontSize].entries()){
        const tag='h'+(index+1)
        const heading=getComputedStyle($('.answer>'+tag))
        if(heading.fontFamily!==replyText.fontFamily||heading.fontSize!==size||heading.fontWeight!=='700')errors.push('reply heading typography: '+tag)
      }
      for(const key of ['fontFamily','fontSize','fontWeight','lineHeight']){
        if(userText[key]!==replyText[key])errors.push('message text mismatch: '+key)
      }
      same('reply',r('.answer').left,r('#box').left)
      if(collapsed&&r('#new-collapsed').right>=r('article').left)errors.push('new chat overlaps feed')
      same('question',r('.question').right,r('#box').right)
      same('copy',r('.answer .message-actions .copy-message svg').left,r('#box').left)
      same('code',r('article .code-block').left,r('#box').left)
      const box=r('#box')
      feed.scrollTop+=r('article .code-block').top-box.top+16
      for(const edge of [box.left+1,box.right-2]){
        if(!document.elementFromPoint(edge,box.top+2)?.closest('.code-block'))errors.push('code clipped at composer corner')
      }
      if(document.elementFromPoint(x('#box'),box.top+radius/2)!==by('box'))errors.push('feed covers composer')
      bottom()
      same('end of feed clears composer',r('article').bottom,r('#box').top)
      fit('#feed')
      article.replaceChildren()
      active('')
    }
    setSidebarCollapsed(false)
    by('new-project').click()
    same('project center',x('#project-dialog'),innerWidth/2)
    same('project fields',r('#project-source').left,r('#project-name').left)
    same('project actions',r('#project-source').right,r('#project-create').right)
    fit('#project-dialog')
    by('project-dialog').close()
    by('model').click()
    same('model menu right',r('#model-menu').right,r('#model').right)
    same('model menu gap',r('#model-menu').bottom+8,r('#model').top)
    fit('#model-menu')
    checkMenuRows('model','button')
    by('model-menu').hidePopover()
    if(!by('assistant-divider').hidden){
      by('assistant').click()
      checkMenuRows('assistant','.assistant-choice')
      by('assistant-menu').hidePopover()
    }
    by('effort').click()
    same('effort menu right',r('#effort-menu').right,r('#effort').right)
    same('effort menu gap',r('#effort-menu').bottom+8,r('#effort').top)
    fit('#effort-menu')
    by('effort-menu').hidePopover()
    for(const show of [settings,manageFeatures,searchChats]){
      if(show===settings)settings('appearance')
      else show()
      same('modal X',x('dialog[open]'),innerWidth/2)
      const panel=r('dialog[open]'),close=r('#close')
      same('close button insets',close.top-panel.top,panel.right-close.right)
      same('title and close button',y('#heading'),y('#close'))
      if(show===searchChats){
        const top=r('#filter').top
        by('filter').value='test'
        by('filter').oninput()
        same('search input position',r('#filter').top,top)
      }else{
        if(show===settings){
          const clearance=Math.max(38,navigator.windowControlsOverlay.getTitlebarAreaRect().height)+8
          same('settings below caption',panel.top,Math.max(clearance,(innerHeight-780)/2))
          same('settings mode alignment',x('#pref-tabs'),x('#prefs'))
        }else same('modal Y',y('dialog[open]'),innerHeight/2)
        const row=by('list').firstChild.getBoundingClientRect()
        const border=parseFloat(getComputedStyle(modal).borderRightWidth)
        const hasRail=show===settings&&by('prefrail').offsetWidth>0
        same('settings left gutter',row.left-(hasRail?r('#prefrail').right:panel.left+border),16)
        same('settings right gutter',panel.right-border-row.right,16)
        same('settings scrollbar axis',panel.right-border-r('#list').right+6,8)
      }
      fit('#list')
      if(modal.scrollHeight>modal.clientHeight+1)errors.push('dialog overflow')
      if(!by('back').hidden){
        same('settings label',r('#heading').left,r('#list button span').left)
        same('switch',r('.toggle').right,r('#close svg').right)
      }
      modal.close()
    }
  }
  document.body.classList.remove('dark')
  return {max,errors}
}
