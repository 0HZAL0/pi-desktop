const {app}=require('electron')
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {setTimeout:delay}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('仅允许隔离配置和本地模拟服务')
const smoke=require('../desktop/smoke.cjs'),requests=[]
const titles=()=>requests.filter(r=>r.model==='alternate')
let held
smoke.onRequest=(request,res)=>{
  requests.push(request)
  if(request.model!=='alternate')return false
  const text=JSON.stringify(request.messages.at(-1))
  if(text.includes('模拟失败')){
    res.writeHead(400,{'content-type':'application/json'}).end(JSON.stringify({error:{message:'test'}}))
    return true
  }
  const reply=()=>{
    res.writeHead(200,{'content-type':'text/event-stream'})
    for(const [delta,finish_reason] of [[{role:'assistant',content:'“单片机学习计划”'},null],[{},'stop']])
      res.write('data: '+JSON.stringify({id:'title',object:'chat.completion.chunk',model:'alternate',choices:[{index:0,delta,finish_reason}]})+'\n\n')
    res.end('data: [DONE]\n\n')
  }
  if(text.includes('延迟'))held=reply
  else reply()
  return true
}
smoke.check=async win=>{
  const wc=win.webContents,js=code=>wc.executeJavaScript(code)
  const out=path.resolve(process.env.PI_TEST_OUTPUT||'dist/titles-qa',process.argv.includes('--smoke-dark')?'dark':'light')
  fs.mkdirSync(out,{recursive:true})
  const shot=async name=>{await delay(320);fs.writeFileSync(path.join(out,name+'.png'),(await wc.capturePage()).toPNG())}
  const wait=async (code,until=()=>true)=>{
    for(let i=0;i<160;i++){if(await js(code)&&until())return;await delay(60)}
    throw Error('timeout '+code+' · '+requests.map(r=>r.model))
  }
  const send=async q=>{
    await js("input.value="+JSON.stringify(q)+";input.oninput();submit()")
    await wait("ready&&!busy&&article.innerText.includes('Hello Pi')")
  }
  const settings=async()=>{
    await js("settings();manageProviders()")
    await wait("!!by('title-model-settings')")
    await js("by('title-model-settings').click()")
  }
  const fresh=()=>js("openChat(null,chat.mode,chat.folder)")
  try{
    assert.match(path.basename(app.getPath('userData')),/^pi-test-/)
    win.setSize(1000,720)
    await wait("typeof ready!=='undefined'&&ready&&model?.id==='fixture'")
    await send('默认命名')
    assert.equal(await js('chat.title'),'默认命名')
    const source=()=>js("call('info').then(r=>r.library.chats.find(c=>c.id===chat.id).titleSource)")
    assert.equal(await source(),'prompt')
    await fresh()
    await settings()
    await shot('settings')
    await js("by('title-model-search').value='SECOND local';by('title-model-search').oninput();$('.title-model-list button').click()")
    await wait("!!$('.title-model-list button[aria-pressed=true]')&&!by('title-model-settings').inert")
    assert.equal(await js('model.id'),'fixture')
    await js("by('title-model-search').value='';by('title-model-search').oninput()")
    await shot('selected')
    await js("by('back').click()")
    await wait("!!by('provider-new')&&by('title-model-settings').innerText.includes('Second Local')")
    await shot('providers')
    await js("modal.close();addFiles([new File(['private-attachment-body'],'private-name.txt')]).then(()=>true)")
    await send('如何开始学习单片机？')
    await wait("chat.title==='单片机学习计划'&&by('title').textContent===chat.title&&$('#recent .selected span').textContent===chat.title")
    assert.equal(await source(),'model')
    assert.deepEqual(requests.map(r=>r.model),['fixture','fixture','alternate'])
    assert.match(JSON.stringify(requests[1].messages),/pi-attachment:.*private-name\.txt/)
    assert.ok(requests[1].tools.some(t=>t.function.name==='read_attachment'))
    assert.doesNotMatch(JSON.stringify(requests[1]),/private-attachment-body/)
    const req=titles()[0]
    assert.ok(await js("call('contextStats',chat.id).then(s=>s.rows.filter(r=>r.kind==='title'&&r.model==='alternate').length===1)"))
    assert.ok(!req.tools?.length&&!/private-|Hello Pi|默认命名/.test(JSON.stringify(req)))
    assert.equal(req.messages.filter(m=>m.role==='user').length,1)
    await shot('generated')
    await send('再详细一些')
    assert.equal(requests.at(-1).model,'fixture')
    assert.equal(titles().length,1)
    assert.ok(await js("call('chatInventory').then(c=>c.length===2)"))
    console.log('PASS default, settings search and persistence, separate model and request, no tools, attachments, extra chat or follow-up title')
    await new Promise(resolve=>{wc.once('did-finish-load',resolve);wc.reload()})
    await wait("typeof ready!=='undefined'&&ready&&model?.id==='fixture'")
    assert.equal(await js("call('titlePreference').then(t=>t.id)"),'alternate')
    await js("switchMode(1)")
    await send('延迟切换会话')
    await wait('!busy',()=>!!held)
    const owner=await js('chat.id')
    await fresh()
    await js("input.value='另一个草稿';input.oninput()")
    held();held=null
    await wait("info.library.chats.find(c=>c.id==="+JSON.stringify(owner)+")?.title==='单片机学习计划'")
    assert.ok(await js("!chat.title&&input.value==='另一个草稿'"))
    await js('switchMode(2)')
    await send('延迟手动改名')
    await wait('!busy',()=>!!held)
    await js("call('rename',{id:chat.id,title:'自己的标题'}).then(()=>refreshLibrary())")
    held();held=null
    await delay(350)
    assert.equal(await js('chat.title'),'自己的标题')
    assert.equal(await source(),'manual')
    await fresh()
    await send('延迟编辑会话名')
    await wait('!busy',()=>!!held)
    await js("$('#recent .selected').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}));$('#session-menu button').click();$('#session-menu input').value='编辑中的名字'")
    held();held=null
    await wait("call('info').then(r=>r.library.chats[0].title==='单片机学习计划')")
    assert.equal(await js("$('#session-menu input')?.value"),'编辑中的名字')
    await js("$('#session-menu form').requestSubmit()")
    await wait("chat.title==='编辑中的名字'")
    console.log('PASS reload, review and code modes, switching drafts and manual rename wins')
    await fresh()
    await send('模拟失败')
    await wait('!busy',()=>titles().length===5)
    await delay(420)
    assert.equal(await js('chat.title'),'模拟失败')
    await settings()
    await js("by('title-model-off').click()")
    await wait("by('title-model-off').ariaPressed==='true'")
    await js("modal.close()")
    await fresh()
    await send('恢复本地命名')
    await delay(800)
    assert.equal(await js("call('titlePreference')"),null)
    assert.equal(titles().length,5)
    console.log('PASS title failure fallback and off, original conversation model preserved')
    app.exit(0)
  }catch(e){
    console.error(e,await js("document.body.innerText.slice(-480)"))
    await shot('failure')
    app.exit(1)
  }
}
require('../desktop/main.cjs')
