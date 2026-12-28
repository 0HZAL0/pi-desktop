// Electron, real Pi RPC and a loopback model. No real profile or service.
const {app}=require('electron'),fs=require('node:fs'),path=require('node:path')
const assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('只在隔离环境运行')
process.env.NO_PROXY='127.0.0.1,localhost'
const smoke=require('../desktop/smoke.cjs'),setup=smoke.setup,requests=[]
smoke.setup=async dir=>{
  assert.match(path.basename(dir),/^pi-test-/)
  await setup(dir)
  fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify({compaction:{keepRecentTokens:32}}))
}
let releaseQueue
const retry=process.argv.includes('--refuse-summary')
smoke.onRequest=(r,res)=>{
  requests.push(r)
  if(r.model==='fixture'&&JSON.stringify(r.messages.at(-1)).includes('备用模型引用测试')){
    res.writeHead(400,{'Content-Type':'application/json'}).end(JSON.stringify({error:{message:'本地模拟主模型不可用'}}))
    return true
  }
  if(JSON.stringify(r.messages.at(-1)).includes('等待排队测试')){
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    res.write(': waiting\n\n')
    releaseQueue=()=>res.end('data: '+JSON.stringify({id:'x',object:'chat.completion.chunk',model:r.model,choices:[{index:0,delta:{role:'assistant',content:'本轮结束'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n')
    return true
  }
  if(retry&&r.model==='coding'){
    res.writeHead(429,{'Content-Type':'application/json'}).end(JSON.stringify({error:{message:'temporarily unavailable'}}))
    return true
  }
}
smoke.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  const wait=async s=>{
    for(let i=0;i<250;i++){
      if(await js(s))return
      await new Promise(r=>setTimeout(r,60))
    }
    throw Error('等待超时 '+s)
  }
  try{
    await wait('ready&&model?.provider==="fixture"')
    await js("preferencesUI.save(0,{summaryModel:{provider:'fixture',id:'coding'},compression:'remind'})")
    for(let i=1;i<=3;i++){
      await js("input.value='"+i+" '+ '保存重点。'.repeat(45);submit();void 0")
      await wait("!busy&&!submitting&&article.querySelectorAll('.answer').length==="+i)
    }
    assert.deepEqual(requests.map(r=>r.model),['fixture','fixture','fixture'])
    await js("input.value='这是未发送的草稿';insights.runCompact('保留重点甲')")
    await wait('!insights.working')
    assert.ok(requests.length>3)
    if(retry){
      const routes=requests.slice(3).map(r=>r.model)
      assert.deepEqual(routes.slice(0,3),['coding','coding','fixture'])
      assert.ok(routes.length<=4&&routes.slice(2).every(m=>m==='fixture'))
    }
    else assert.ok(requests.slice(3).every(r=>r.model==='coding'))
    assert.match(JSON.stringify(requests.slice(3)),/保留重点甲/)
    const detail=await js("article.querySelector('.compact-result')?.textContent")
    assert.ok(detail?.includes(retry?'fixture':'coding'),detail)
    if(retry)assert.match(detail,/已使用会话模型/)
    assert.deepEqual(await js("[model.id,input.value,!!article.querySelector('.compact-result')]"),['fixture','这是未发送的草稿',true])
    console.log('PASS separate summary model, custom focus, draft and primary unchanged')
    await js("piWorkspace.context()")
    await wait("!!document.querySelector('.context-record')")
    await js("document.querySelector('.context-record .work-line button:last-child').click()")
    await js("const d=document.querySelector('dialog.large-draft[open]');d.querySelector('textarea').value='按第二版尺寸验收';d.querySelector(':scope>button').click()")
    await wait("document.querySelector('.wkbody')?.textContent.includes('按第二版尺寸验收')")
    const data=await js("call('contextNotes',{id:chat.id,op:'list'})")
    assert.equal(data.records.length,1)
    assert.ok(!data.summaries.at(-1).content.includes('按第二版尺寸验收'))
    await js("by('overview').querySelector('[aria-label=返回会话摘要]').click();input.value='继续检查';submit();void 0")
    await wait("!busy&&!submitting&&article.querySelectorAll('.answer').length===4")
    assert.equal(requests.at(-1).model,'fixture')
    assert.match(JSON.stringify(requests.at(-1).messages.at(-1)),/按第二版尺寸验收/)
    console.log('PASS context panel, correction, unchanged summary and next request')
    await js("preferencesUI.save(0,{webPolicy:'explicit'})")
    await js("attachmentUI.searchOnce.set(chat.id,'skip');input.value='等待排队测试';submit();void 0")
    await wait("busy&&!submitting")
    for(let i=0;i<200&&!releaseQueue;i++)await new Promise(resolve=>setTimeout(resolve,30))
    assert.ok(releaseQueue)
    assert.match(JSON.stringify(requests.at(-1).messages.at(-1)),/按第二版尺寸验收/)
    assert.ok(!requests.at(-1).tools?.some(t=>t.function.name==='desktop_resource'))
    await js("input.value='新的排队消息，请联网搜索';input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))")
    await wait("navigation.pending.followUp.length===1")
    await js("document.querySelector('.queued-message [aria-label=更多]').click()")
    await js("[...document.querySelectorAll('.queue-actions button')].find(n=>n.textContent==='关闭排队').click()")
    await wait("!navigation.pending.followUp.length&&!document.querySelector('.inline-queue').inert&&!!localStorage.getItem('pi.paused.queue.'+chat.id)")
    assert.deepEqual(await js("call('recovery',{id:chat.id}).then(q=>q.followUp)"),[])
    await js("document.querySelector('.inline-queue [aria-label=恢复排队]').click()")
    await wait("navigation.pending.followUp.length===1&&!document.querySelector('.inline-queue').inert")
    assert.equal(await js("localStorage.getItem('pi.paused.queue.'+chat.id)"),null)
    console.log('PASS pause and resume handoff with one pending message')
    releaseQueue()
    await wait("!busy&&!submitting")
    assert.match(JSON.stringify(requests.at(-1).messages.at(-1)),/新的排队消息/)
    assert.match(JSON.stringify(requests.at(-1).messages.at(-1)),/按第二版尺寸验收/)
    assert.ok(requests.at(-1).tools?.some(t=>t.function.name==='desktop_resource'))
    assert.match(JSON.stringify(requests.at(-1).messages.at(-1)),/本次请使用/)
    console.log('PASS queued user message restores explicit search and preserves corrections')
    releaseQueue=undefined
    await js("input.value='等待排队测试，请联网搜索';submit();void 0")
    for(let i=0;i<200&&!releaseQueue;i++)await new Promise(resolve=>setTimeout(resolve,30))
    assert.ok(releaseQueue)
    assert.ok(requests.at(-1).tools?.some(t=>t.function.name==='desktop_resource'))
    await js("input.value='下一条不要联网搜索';input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))")
    await wait("navigation.pending.followUp.length===1")
    releaseQueue()
    await wait("!busy&&!submitting")
    assert.match(JSON.stringify(requests.at(-1).messages.at(-1)),/下一条不要联网搜索/)
    assert.doesNotMatch(JSON.stringify(requests.at(-1).messages.at(-1)),/本次请使用/)
    assert.ok(!requests.at(-1).tools?.some(t=>t.function.name==='desktop_resource'))
    console.log('PASS queued denial removes search tool and guidance')
    for(const [webPolicy,key,enabled] of [['manual','search',true],['smart','skip',false],['manual','compare',true]]){
      releaseQueue=undefined
      await js("preferencesUI.save(0,{webPolicy:'"+webPolicy+"'})")
      await js("input.value='等待排队测试';submit();void 0")
      for(let i=0;i<200&&!releaseQueue;i++)await new Promise(resolve=>setTimeout(resolve,30))
      assert.ok(releaseQueue)
      await js("attachmentUI.searchOnce.set(chat.id,'"+key+"');input.value='核对天气';dispatchDraft('followUp')")
      await wait("navigation.pending.followUp.length===1&&!attachmentUI.searchOnce.has(chat.id)")
      releaseQueue()
      await wait("!busy&&!submitting")
      const request=requests.at(-1)
      assert.equal(!!request.tools?.some(t=>t.function.name==='desktop_resource'),enabled)
      if(key==='compare')assert.match(JSON.stringify(request.messages.at(-1)),/逐项对照多个来源/)
    }
    console.log('PASS queued manual search, smart skip and compare')
    await js("preferencesUI.save(0,{webPolicy:'explicit'})")
    await js("preferencesUI.save(0,{fallback:true,fallbacks:[{provider:'fixture',id:'alternate'}]})")
    await js("input.value='备用模型引用测试';submit();void 0")
    await wait("!busy&&!submitting")
    assert.equal(requests.at(-1).model,'alternate')
    assert.match(JSON.stringify(requests.at(-1).messages.at(-1)),/按第二版尺寸验收/)
    assert.match(JSON.stringify(requests.at(-1).messages.at(-1)),/备用模型引用测试/)
    console.log('PASS same user request preserves references on model fallback')
    const count=requests.length
    await js("input.value='长草稿'.repeat(80000);chooseModel(models.find(m=>m.id==='coding'))")
    await wait("!!document.querySelector('dialog[open][aria-label=切换模型]')")
    assert.ok(await js("document.querySelector('dialog[open]').textContent.includes('压缩历史也无法容纳')"))
    await js("document.querySelector('dialog[open]').close()")
    assert.deepEqual(await js("[model.id,input.value.length]"),['fixture',240000])
    assert.equal(requests.length,count)
    await js("input.value='';chooseModel(models.find(m=>m.id==='coding'))")
    await wait("model.id==='coding'")
    assert.equal(requests.length,count)
    console.log('PASS switch capacity check, draft retained and no paid request')
    app.exit(0)
  }catch(e){
    console.error(e,requests.map(r=>r.model),await js("by('notice').innerText"))
    app.exit(1)
  }
}
require('../desktop/main.cjs')
