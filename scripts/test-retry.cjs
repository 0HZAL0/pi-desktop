const {app}=require('electron')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {setTimeout:delay}=require('node:timers/promises')
if(!process.argv.includes('--smoke'))throw Error('仅允许临时配置和本地模拟服务')
const smoke=require('../desktop/smoke.cjs')
const setup=smoke.setup
smoke.setup=async dir=>{
  await setup(dir)
  assert.match(path.basename(dir),/^pi-test-/)
  fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify({
    retry:{enabled:true,maxRetries:2,baseDelayMs:1500,provider:{maxRetries:0}}
  }))
}
smoke.check=async win=>{
  const js=code=>win.webContents.executeJavaScript(code)
  const wait=async code=>{
    for(let i=0;i<300;i++){if(await js(code))return;await delay(50)}
    throw Error(code)
  }
  const shot=async name=>{
    if(!process.env.PI_TEST_OUTPUT)return
    const dir=path.join(process.env.PI_TEST_OUTPUT,'retry')
    fs.mkdirSync(dir,{recursive:true})
    await delay(350)
    fs.writeFileSync(path.join(dir,name+'.png'),(await win.webContents.capturePage()).toPNG())
  }
  const remaining=()=>js("Number($('.retry-countdown')?.textContent.match(/等待 ([0-9.]+) 秒/)?.[1])")
  let requests=0,failures=3
  smoke.onRequest=(_,res)=>{
    if(++requests>failures){
      setTimeout(()=>{
        res.writeHead(200,{'content-type':'text/event-stream'})
        res.end('data: '+JSON.stringify({id:'ok',object:'chat.completion.chunk',model:'fixture',
          choices:[{index:0,delta:{role:'assistant',content:'Hello Pi'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n')
      },600)
      return true
    }
    res.writeHead(503,{'content-type':'application/json','x-should-retry':'false'})
    res.end(JSON.stringify({error:{message:'overloaded attempt-'+requests}}))
    return true
  }
  try{
    win.setSize(960,680)
    await wait("typeof ready!=='undefined'&&ready&&model?.provider==='fixture'")
    await js("input.value='测试连续失败';submit()")
    await wait("$('.retry-countdown')?.textContent.includes('第 1 / 2 次重试')")
    const first=await remaining()
    await delay(350)
    assert.ok(await remaining()<first)
    await wait("$('.retry-countdown')?.textContent.includes('第 2 / 2 次重试')")
    assert.ok(await js("!!$('.retry-log:not([open])')&&article.querySelectorAll('.retry-log .request-error').length===2"))
    await shot('waiting')
    const id=await js('chat.id'),before=await remaining()
    await js('openChat(null,0,info.root)')
    assert.ok(await js("!$('.retry-countdown')"))
    await delay(250)
    await js('openChat('+JSON.stringify(id)+')')
    assert.ok(await remaining()<before)
    assert.equal(await js("article.querySelectorAll('.retry-log .request-error').length"),2)
    console.log('PASS countdown and background resume')
    await wait('!busy')
    assert.equal(requests,3)
    for(const reopen of [false,true]){
      if(reopen)await js('openChat(chat.id)')
      assert.ok(await js("!$('.retry-countdown')&&!!$('.retry-log:not([open])')&&article.querySelectorAll('.continue-task').length===1"))
      assert.ok(await js("article.innerText.includes('HTTP 503')&&!article.innerText.includes('首次请求')"))
      await shot('failed')
      await js("$('.retry-log summary').click()")
      assert.equal(await js("article.querySelectorAll('.retry-log .error-toggle[aria-expanded=false]').length"),2)
      await js("$('.retry-log .error-toggle').click()")
      assert.ok(await js("article.innerText.includes('attempt-1')&&!article.innerText.includes('attempt-2')"))
      await shot('expanded')
    }
    console.log('PASS collapsed attempts, independent disclosure, final actions and history')
    await js('openChat(null,0,info.root)')
    failures=requests+1
    await js("input.value='重试成功';submit()")
    await wait("!!$('.retry-countdown')")
    await js("$('.retry-log summary').click();$('.retry-log .error-toggle').click()")
    await wait("$('.retry-countdown')?.textContent.includes('等待响应…')")
    assert.ok(await js("!$('.retry-countdown').textContent.includes('0.0 秒')"))
    await wait("!busy&&article.innerText.includes('Hello Pi')")
    assert.ok(await js("article.innerText.includes('attempt-4')&&!!$('.turn-process[open] .retry-log[open]')"))
    await js('openChat(chat.id)')
    assert.ok(await js("!$('.retry-countdown')&&!!$('.turn-process .retry-log:not([open])')"))
    await js("$('.turn-process summary').click();$('.retry-log summary').click();$('.retry-log .error-toggle').click()")
    assert.ok(await js("article.innerText.includes('attempt-4')&&article.innerText.includes('Hello Pi')"))
    console.log('PASS expiry, success and recovered history')
    await js('openChat(null,0,info.root)')
    failures=requests+3
    await js("input.value='重试期间查看错误';submit()")
    await wait("!!$('.retry-countdown')")
    await js("$('.retry-log summary').click();$('.retry-log .error-toggle').click()")
    await wait("$('.retry-countdown')?.textContent.includes('第 2 / 2 次重试')")
    assert.ok(await js("article.innerText.includes('attempt-6')&&!article.innerText.includes('attempt-7')"))
    await js("$('.retry-log .error-toggle').click();article.querySelectorAll('.retry-log .error-toggle')[1].click()")
    await wait('!busy')
    assert.ok(await js("!!$('.retry-log[open]')&&!article.innerText.includes('attempt-6')&&article.innerText.includes('attempt-7')"))
    assert.equal(await js("article.querySelectorAll('.error-toggle[aria-expanded=true]').length"),1)
    console.log('PASS manual disclosure survives final failure, including explicit collapse of a previous attempt')
    failures=requests+3
    await js("input.value='取消重试';submit()")
    await wait("!!$('.retry-countdown')")
    await js("call('abort')")
    await wait('!busy')
    const stopped=requests
    await delay(1600)
    assert.equal(requests,stopped)
    assert.ok(await js("!$('.retry-countdown')&&!article.innerText.includes('等待响应…')"))
    console.log('PASS abort clears countdown')
    app.exit(0)
  }catch(e){
    console.error(e,requests,await js('article.innerText'))
    await shot('failure')
    app.exit(1)
  }
}
require('../desktop/main.cjs')
