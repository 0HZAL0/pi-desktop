const {app}=require('electron')
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {setTimeout:delay}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('仅运行隔离测试')
const smoke=require('../desktop/smoke.cjs')
// Observe only the RPC child created by this isolated test process.
const children=require('node:child_process'),spawn=children.spawn
let engine,refuse=false
children.spawn=(command,args,options)=>{
  const proc=spawn(command,args,options)
  if(args?.includes('rpc')&&args.some(arg=>arg.startsWith(path.join(app.getPath('userData'),'sessions'))))engine=proc
  return proc
}
const {ipcMain}=require('electron'),handle=ipcMain.handle.bind(ipcMain)
ipcMain.handle=(channel,fn)=>handle(channel,(e,action,...rest)=>{
  if(channel==='pi'&&action==='prompt'&&refuse){refuse=false;throw Error('本机模拟发送前拒绝')}
  return fn(e,action,...rest)
})
const requests=[]
let mode='success'
smoke.onRequest=(request,res)=>{
  requests.push(request.messages)
  if(mode==='success')return
  if(mode==='error'){
    res.writeHead(401,{'content-type':'application/json'})
    res.end(JSON.stringify({error:{message:'Invalid API key',code:'invalid_api_key'}}))
    return true
  }
  const chunk=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({id:'part',object:'chat.completion.chunk',
    model:'fixture',choices:[{index:0,delta,finish_reason}]})+'\n\n')
  res.writeHead(200,{'content-type':'text/event-stream'})
  if(mode==='write'){
    const args={path:'resume.txt',content:'已核对'}
    chunk({role:'assistant',tool_calls:[{index:0,id:'write_'+requests.length,type:'function',function:{name:'write',arguments:JSON.stringify(args)}}]})
    chunk({},'tool_calls');res.end('data: [DONE]\n\n');mode='success'
  }else chunk({role:'assistant',content:mode==='empty'?'':'我正在核对这份清单。'})
  return true
}
smoke.check=async win=>{
  const wc=win.webContents,js=code=>wc.executeJavaScript(code)
  const out=path.resolve(process.env.PI_TEST_OUTPUT||'dist/continue-qa/manual')
  const shot=async name=>{await delay(300);fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,name+'.png'),(await wc.capturePage()).toPNG())}
  const wait=async code=>{
    for(let i=0;i<170;i++){if(await js(code))return;await delay(60)}
    throw Error(code)
  }
  const send="by('send')",play="!busy&&ready&&by('send').dataset.glyph==='play'&&!by('send').disabled"
  const count=()=>js("article.querySelectorAll('.question').length")
  const latest="[...article.querySelectorAll('.continue-task')].at(-1)"
  const start=text=>js("input.value="+JSON.stringify(text)+";submit()")
  const reopen=()=>js('openChat(chat.id)')
  const click=async selector=>{
    const pos=await js("(()=>{const b="+selector+";b.scrollIntoView({block:'nearest'});const r=b.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()")
    for(const type of ['mouseMove','mouseDown','mouseUp'])wc.sendInputEvent({type,...pos,button:'left',clickCount:1})
  }
  try{
    assert.match(path.basename(app.getPath('userData')),/^pi-test-/)
    await wait("typeof ready!=='undefined'&&ready&&model?.provider==='fixture'")
    win.setSize(1020,760)
    await start('先列出清单')
    await wait("!busy&&article.innerText.includes('Hello Pi')")
    mode='partial'
    await js("addFiles([new File(['文件唯一标识347'],'项目甲.txt',{type:'text/plain'})])")
    await wait("!!files[0]?.body")
    await start('核对项目甲的清单')
    await wait("busy&&stream.includes('正在核对')")
    await click(send);await wait(play)
    await wait("article.innerText.includes('PI_PAUSED')&&!$('.continue-task')&&getComputedStyle($('.turn-duration')).opacity==='1'")
    await shot('paused')
    const id=await js("chat.id")
    await js("input.value='待发草稿';update()")
    assert.equal(await js(send+".dataset.glyph"),'arrow-up')
    await js("input.value='';files=[{name:'草稿.txt',payload:'abc',size:3}];update()")
    assert.equal(await js(send+".dataset.glyph"),'arrow-up')
    await js("files=[];update();openChat(null,0,info.root)")
    assert.ok(await js("ready&&by('send').dataset.glyph==='arrow-up'"))
    await js("openChat("+JSON.stringify(id)+")");await wait(play)
    console.log('PASS stop, last success metrics, pending draft, file, isolated chats and reopen')
    mode='empty'
    await click(send)
    await wait("busy&&!submitting&&!!live.dataset.liveId")
    await reopen()
    await wait("ready&&busy&&!!live.dataset.liveId&&by('send').dataset.glyph==='square'")
    assert.equal(await count(),2)
    for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode:'Escape'})
    await wait(play)
    assert.equal(await js("article.querySelectorAll('.request-error').length"),2)
    mode='success'
    await delay(1100);await click(send)
    await wait("!busy&&article.querySelectorAll('.complete-answer').length===2")
    for(const again of [false,true]){
      if(again)await reopen()
      assert.equal(await count(),2)
      assert.ok(await js("!!$('.turn-process:not([open])+.complete-answer')&&article.querySelectorAll('.turn-process .request-error').length===2"))
      assert.ok(await js("call('history').then(ms=>{const t=chatTurns.plan(ms).at(-1);return t.wait>1000&&t.time.elapsed===t.time.end-t.user.timestamp-t.wait&&ms.filter(m=>m.role==='user').length===2})"))
    }
    assert.equal((JSON.stringify(requests.at(-1)).match(/核对项目甲的清单/g)||[]).length,1)
    assert.equal((JSON.stringify(requests.at(-1)).match(/项目甲\.txt/g)||[]).length,1)
    assert.doesNotMatch(JSON.stringify(requests.at(-1)),/文件唯一标识347/)
    assert.match(JSON.stringify(requests.at(-1).at(-1)),/先核对实际状态/)
    assert.equal((JSON.stringify(requests.at(-1)).match(/先核对实际状态/g)||[]).length,1)
    assert.ok(requests.at(-1).some(m=>m.role==='assistant'&&JSON.stringify(m).includes('正在核对')))
    await shot('complete')
    await js("$('.answer-time').click();bottom()")
    await shot('process')
    await js("$('.answer-time').click()")
    console.log('PASS Esc, repeated continuation, marker, no duplicate prompt, excluding pause time')
    mode='error'
    await start('核对项目乙的清单')
    await wait("!busy&&!!$('.continue-task')&&!$('.continue-task').disabled")
    win.setSize(760,550)
    await wait("article.innerText.includes('HTTP 401')&&!$('.error-original:not([hidden])')")
    await delay(350)
    await js('bottom()')
    assert.ok(await js("(()=>{const button=$('.continue-task'),box=button.getBoundingClientRect(),icon=button.firstChild.getBoundingClientRect(),head=button.closest('.request-error').querySelector('.error-heading').getBoundingClientRect();return box.height===28&&icon.width===14&&Math.abs(box.top-head.bottom-6)<1&&box.bottom<input.getBoundingClientRect().top})()"))
    await shot('failed')
    await js("[...article.querySelectorAll('.error-toggle')].at(-1).click();bottom()")
    await wait("!!$('.copy-error')&&feed.scrollWidth<=feed.clientWidth+1")
    await shot('expanded')
    const n=requests.length
    await js("addFiles([new File(['保留内容'],'新的.txt',{type:'text/plain'})])")
    await wait("!!files[0]?.body")
    await js("input.value='以后发送';slashMenu.restore([{name:'测试技能',skill:'draft'}]);update();$('.continue-task').click();$('.continue-task').click()")
    await wait("!busy&&article.querySelectorAll('.continue-task').length===2")
    assert.equal(requests.length,n+1)
    mode='success';await click(latest)
    await wait("!busy&&article.querySelectorAll('.complete-answer').length===3")
    assert.ok(await js("input.value==='以后发送'&&files[0].name==='新的.txt'&&slashMenu.tags[0].skill==='draft'"))
    assert.equal(await count(),3)
    console.log('PASS failure, expansion, error on resume, double click, draft retention, narrow window')
    await js("files=[];input.value='';slashMenu.restore();attachments();update();[...article.querySelectorAll('.turn-process')].at(-1).open=true;$('.continue-task').click()")
    await wait("confirmation.open");await js("by('confirm-cancel').click()");await delay(320)
    assert.equal(await js("chat.id"),id)
    await js("$('.continue-task').click()");await wait("confirmation.open");await click("by('confirm-enter')")
    await wait("ready&&!busy&&!!$('.message-versions')&&article.querySelectorAll('.complete-answer').length===3")
    assert.equal(await js("chat.id"),id)
    assert.equal(await count(),3)
    assert.equal(await js("article.querySelectorAll('.continue-task').length"),1)
    await js("$('.message-versions button[aria-label=上一版回答]').click()")
    await wait("ready&&!busy&&article.querySelectorAll('.continue-task').length===2")
    await js("openChat("+JSON.stringify(id)+")")
    assert.equal(await js("article.querySelectorAll('.continue-task').length"),2)
    console.log('PASS historical continuation, cancellation, version selection and original preserved')
    await js("openChat(null,0,info.root)")
    refuse=true
    const prior=requests.length
    await start('发送前检查')
    await wait("!busy&&!!$('#notice .continue-task:not(:disabled)')")
    assert.equal(requests.length,prior)
    await js("input.value='保留草稿';$('#notice .continue-task').click()")
    await wait("!busy&&!!$('.complete-answer')")
    assert.equal(await count(),1)
    assert.equal(await js('input.value'),'保留草稿')
    assert.equal(requests.length,prior+1)
    assert.match(JSON.stringify(requests.at(-1)),/发送前检查/)
    console.log('PASS pre-accept rejection retries original exactly once')
    mode='partial'
    await start('恢复连接测试')
    await wait("busy&&stream.includes('正在核对')")
    assert.ok(engine&&engine.exitCode===null)
    engine.kill()
    await wait("!ready&&!busy&&!!$('.continue-task[data-reconnect]:not(:disabled)')")
    mode='success'
    await click("$('.continue-task[data-reconnect]')")
    await wait("ready&&!busy&&article.querySelectorAll('.complete-answer').length===2")
    assert.equal(await count(),2)
    assert.equal((JSON.stringify(requests.at(-1)).match(/恢复连接测试/g)||[]).length,1)
    console.log('PASS RPC child exit, reopen persisted user entry, continue without replay')
    mode='partial'
    await start('后台暂停测试')
    await wait("busy&&stream.includes('正在核对')")
    const background=await js("chat.id")
    await js("openChat(null,0,info.root)")
    await js("call('pauseTask',"+JSON.stringify(background)+")")
    await wait("info.library.chats.some(c=>c.paused)")
    await js("by('task-list').click()")
    await wait("!!$('.task-dialog[open] .panel-stack button')")
    mode='success'
    await js("$('.task-dialog[open] .panel-stack button').click()")
    await wait("ready&&!busy&&article.querySelectorAll('.complete-answer').length===3")
    assert.equal(await count(),3)
    assert.equal(await js('chat.id'),background)
    console.log('PASS background pause and task center continuation')
    const folder=path.join(app.getPath('userData'),'isolated-project')
    fs.mkdirSync(folder)
    await js("openChat(null,2,info.root)")
    await js("void call('folder').then(folder=>openChat(null,2,folder))")
    async function picker(condition,code){
      for(let i=0;i<180;i++){
        const v=win.contentView.children.find(v=>v.webContents?.getURL().endsWith('/picker.html'))
        if(v&&!v.webContents.isLoading()&&await v.webContents.executeJavaScript(condition))return v.webContents.executeJavaScript(code)
        await delay(55)
      }
      throw Error('picker timeout '+condition)
    }
    await picker("box.open&&folderOnly&&!loading","void window.pick('accept',"+JSON.stringify(folder)+")")
    await picker("config?.kind==='project'&&confirmation.open","get('confirm-enter').click()")
    await wait("ready&&chat.folder==="+JSON.stringify(folder))
    const file=path.join(folder,'resume.txt')
    mode='write';await start('写入核对结果')
    await wait("!!$('.approval')")
    await click(send);await wait(play)
    assert.ok(!fs.existsSync(file))
    mode='write';await click(send)
    await wait("!!$('.approval')")
    assert.ok(!fs.existsSync(file))
    await shot('approval')
    await js("$('.approval button.primary').click()")
    await wait("!busy&&!!$('.complete-answer')")
    assert.equal(fs.readFileSync(file,'utf8'),'已核对')
    assert.ok(requests.at(-2).some(m=>m.role==='tool'))
    assert.equal(await count(),1)
    console.log('PASS tool interruption, context, fresh approval and actual write')
    app.exit(0)
  }catch(e){
    console.error(e)
    console.log(await js("({busy,ready,submitting,glyph:by('send').dataset.glyph,text:article.innerText,notice:by('notice').innerText,pausedPoint})"))
    console.log(await js("call('history').then(ms=>ms.map(({role,entryId,stopReason,resumePoint})=>({role,entryId,stopReason,resumePoint})))").catch(()=>null))
    await shot('failure');app.exit(1)
  }
}
require('../desktop/main.cjs')
