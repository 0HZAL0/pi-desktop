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
    await js("by('model').click(); document.querySelector('#list button').click()")
    await wait("model.provider==='fixture' && !modal.open")
    await js("input.value='test';submit()")
    await wait("!busy && article.innerText.includes('Hello Pi')")
    await js('openChat()')
    await js("by('recent').firstChild.click()")
    await wait("ready && article.innerText.includes('Hello Pi')")
    await js("input.value='slow';submit()")
    await wait("busy && stream.includes('Hello')")
    await js("by('send').click()")
    await wait('!busy')
    await js("openChat(null,1)")
    await wait("ready && chat.mode===1")
    await js("by('profile').click();by('close').click();by('search').click();by('close').click()")
    console.log('PASS RPC stream, model, restore, abort')
    app.quit()
  }catch(e){
    console.error(e,await js("document.body.innerText.slice(-800)"))
    fs.writeFileSync('preview.png',(await win.webContents.capturePage()).toPNG())
    app.exit(1)
  }
}
