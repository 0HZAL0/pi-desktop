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
  await js("settings()")
  await shot('settings')
  await js("modal.close();manageFeatures()")
  await shot('features')
  await js("modal.close();active('项目概览');render([{role:'user',content:'帮我整理一下项目的目录结构。'},{role:'assistant',content:'## 项目结构\\n\\nPi Desktop 使用 Electron 构建，主要包含以下模块。\\n\\n- 主进程与 Pi 的通信\\n- 桌面窗口和对话界面\\n- 本地会话管理\\n\\n```sh\\nnpm run desktop\\n```'}])")
  await shot('chat')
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
  const originals=['user','greeting'].map(id=>by(id).textContent)
  const name='很长的项目和用户名'.repeat(10)
  for(const dark of [false,true]){
    document.body.classList.toggle('dark',dark)
    for(const collapsed of [false,true]){
      document.body.classList.toggle('collapsed',collapsed)
      active('')
      same('center',x('#box'),x('main'))
      same('greeting',(r('#greeting-mark').left+r('#greeting').right)/2,x('#box'))
      same('tips',(r('#tips button:first-child').left+r('#tips button:last-child').right)/2,x('#box'))
      same('send',r('#box').right-r('#send').right,r('#box').bottom-r('#send').bottom)
      same('toggle',r(collapsed?'#show':'#hide').left,8)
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
        same('profile arrow gap',r('#profile svg').left-r('#user').right,6)
        same('profile arrow center',y('#profile svg'),y('#user'))
        same('rail',x('#hide svg'),x('.avatar'))
        same('profile center',y('#profile'),y('.avatar'))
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
      by('user').textContent=by('greeting').textContent=name
      if(!collapsed){
        same('long name arrow gap',r('#profile svg').left-r('#user').right,6)
        same('long name right edge',r('kbd').right,r('#profile svg').right)
        fit('#profile')
      }
      $('#model span').textContent=name
      input.value='多行输入\n'.repeat(20)
      files=Array.from({length:5},()=>new File(['a'],name+'.md'))
      attachments()
      if(r('#input').height<=short||r('#center').top<40||r('#center').bottom>innerHeight)errors.push('multi-line bounds')
      same('attachment',r('#attachments button').left,r('#input').left+parseFloat(getComputedStyle(input).paddingLeft))
      same('add icon left',r('#add svg').left+4,r('#attachments button').left)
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
      render([{role:'user',content:name},{role:'assistant',content:'# 首级标题\n\n'+name.repeat(30)+'\n\n    '+name}])
      if(!r('article h1').height||feed.scrollHeight<=feed.clientHeight)errors.push('heading or scroll')
      same('reply',r('.answer').left,r('#box').left)
      same('question',r('.question').right,r('#box').right)
      same('copy',r('.answer button svg').left,r('#box').left)
      same('code',r('article pre').left,r('#box').left)
      fit('#feed')
      article.replaceChildren()
      active('')
    }
    document.body.classList.remove('collapsed')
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
    by('model-menu').hidePopover()
    by('effort').click()
    same('effort menu right',r('#effort-menu').right,r('#effort').right)
    same('effort menu gap',r('#effort-menu').bottom+8,r('#effort').top)
    fit('#effort-menu')
    by('effort-menu').hidePopover()
    for(const show of [settings,manageFeatures,searchChats]){
      show()
      same('modal X',x('dialog[open]'),innerWidth/2)
      if(show===searchChats){
        const top=r('#filter').top
        by('filter').value='test'
        by('filter').oninput()
        same('search input position',r('#filter').top,top)
      }else same('modal Y',y('dialog[open]'),innerHeight/2)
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
