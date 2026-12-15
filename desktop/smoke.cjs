const fs=require('node:fs'), path=require('node:path'), http=require('node:http')
const {app}=require('electron')
exports.setup=async dir=>{
  const server=http.createServer((req,res)=>{
    let body=''
    req.on('data',s=>body+=s)
    req.on('end',()=>{
      if(!req.url.endsWith('/chat/completions'))return res.writeHead(404).end()
      res.writeHead(200,{'Content-Type':'text/event-stream'})
      function chunk(delta,finish_reason=null){
        res.write('data: '+JSON.stringify({id:'x',object:'chat.completion.chunk',model:'fixture',choices:[{index:0,delta,finish_reason}]})+'\n\n')
      }
      chunk({role:'assistant',content:'**Hello**'})
      if(body.includes('slow'))return
      setTimeout(()=>{chunk({content:' Pi'},'stop');res.end('data: [DONE]\n\n')},250)
    })
  })
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  process.env.PI_CODING_AGENT_DIR=dir
  fs.writeFileSync(path.join(dir,'models.json'),JSON.stringify({providers:{fixture:{baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',api:'openai-completions',apiKey:'fixture',models:[{id:'fixture',name:'Pi Local'}]}}}))
}
exports.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  const wait=async condition=>{
    for(let i=0;i<100;i++){
      if(await js(condition))return
      await new Promise(r=>setTimeout(r,100))
    }
    throw Error('timeout '+condition)
  }
  try{
    await wait('ready && model.provider==="fixture"')
    const reduced=await js("matchMedia('(prefers-reduced-motion: reduce)').matches")
    if(await js("document.body.classList.contains('motion')")===reduced)throw Error('Motion preference mismatch')
    await wait("!document.getAnimations().length")
    await js("by('hide').click()")
    await wait("$('aside').inert && Math.abs($('aside').getBoundingClientRect().right)<1")
    await js("by('show').click();by('hide').click();by('show').click()")
    await wait("!$('aside').inert && $('aside').getBoundingClientRect().left===0 && !document.getAnimations().length")
    for(let i=0;i<5;i++){
      try{
        const preview=await win.webContents.capturePage()
        fs.writeFileSync('preview.png',preview.toPNG())
        break
      }catch(e){
        if(i===4||!String(e).includes('UnknownVizError'))throw e
        await new Promise(resolve=>setTimeout(resolve,250))
      }
    }
    for(const dark of [true,false]){
      await js('theme('+dark+')')
      if(!await js("getComputedStyle(by('greeting-mark').firstElementChild).fill==='rgb(217, 119, 87)' && by('greeting-mark').getBBox().width>235"))throw Error('Greeting icon mismatch')
    }
    const manage="by('profile').click(); Array.from(by('list').querySelectorAll('button')).find(b=>b.textContent.includes('插件与功能')).click()"
    await js(manage)
    await wait("modal.open && by('feature-tips').ariaChecked==='true'")
    if(process.env.PI_FEATURE_PREVIEW==='1'){
      await js('document.activeElement.blur()')
      await new Promise(r=>setTimeout(r,350))
      const rect=await js('JSON.parse(JSON.stringify(modal.getBoundingClientRect()))')
      const page=await win.webContents.capturePage({x:Math.floor(rect.x)-10,y:Math.floor(rect.y)-10,width:Math.ceil(rect.width)+20,height:Math.ceil(rect.height)+20})
      fs.writeFileSync('features-preview.png',page.toPNG())
    }
    await js("by('list').querySelectorAll('[role=switch]').forEach(b=>b.click())")
    await wait("!document.body.classList.contains('motion') && !document.getAnimations().length")
    await wait("by('tips').hidden && by('recent').hidden && by('add').hidden && document.body.classList.contains('hide-copy')")
    await js("addFiles([new File(['abc'],'file.txt')])")
    if(!await js("!files.length && input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',cancelable:true}))"))throw Error('Disabled inputs still active')
    await new Promise(resolve=>{
      win.webContents.once('did-finish-load',resolve)
      win.reload()
    })
    await wait("ready && model.provider==='fixture' && features.catalog.every(f=>!features.enabled(f.id))")
    await js(manage)
    await js("by('reset-features').click();by('back').click()")
    await wait("by('heading').textContent==='设置' && !by('add').hidden && !by('recent').hidden && !by('tips').hidden")
    await js("by('close').click();by('model').click(); document.querySelector('#list button').click()")
    await wait("model.provider==='fixture' && !modal.open")
    const moved=await js("input.value='test';submit();by('box').getAnimations().some(a=>a.effect.getKeyframes().some(k=>k.translate))")
    if(moved===reduced)throw Error('Composer motion mismatch')
    await wait("!busy && article.innerText.includes('Hello Pi')")
    await wait("!by('box').getAnimations().length && by('box').getBoundingClientRect().bottom<=innerHeight")
    await js('openChat()')
    await js("by('recent').firstChild.click()")
    await wait("ready && article.innerText.includes('Hello Pi')")
    await js("input.value='slow';submit()")
    await wait("busy && stream.includes('Hello')")
    await js("by('send').click()")
    await wait('!busy')
    await js("openChat(null,1)")
    await wait("ready && chat.mode===1")
    const chooseCode="by('mode').click();by('list').lastElementChild.querySelector('button').click()"
    await js("input.value='draft';"+chooseCode)
    await wait("codeConfirm.open && !modal.open && document.activeElement===by('code-cancel') && by('code-path').textContent===chat.folder")
    await new Promise(r=>setTimeout(r,250))
    await js("by('code-cancel').click()")
    await wait("!codeConfirm.open && chat.mode===1 && input.value==='draft'")
    await js("theme(true);"+chooseCode)
    await js("by('code-enter').click()")
    await wait("ready && chat.mode===2 && !codeConfirm.open && input.value==='draft'")
    await js(chooseCode)
    await js('codeConfirm.requestClose()')
    await wait("!codeConfirm.open && codeConfirm.returnValue==='cancel'")
    await js('theme(false)')
    await js("by('profile').click();by('close').click();by('search').click();by('close').click()")
    console.log('PASS motion, sidebar, switches, persistence, reset, RPC stream, model, restore, abort. Reduced motion:',reduced)
    app.quit()
  }catch(e){
    console.error(e,await js("document.body.innerText.slice(-800)"))
    fs.writeFileSync('preview.png',(await win.webContents.capturePage()).toPNG())
    app.exit(1)
  }
}
