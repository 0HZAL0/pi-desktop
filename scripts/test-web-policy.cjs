const {app}=require('electron')
const assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('需要隔离环境')
process.env.NO_PROXY='127.0.0.1,localhost'
const smoke=require('../desktop/smoke.cjs')
const calls=[]
smoke.onRequest=request=>{calls.push(request)}
smoke.check=async win=>{
  const js=code=>win.webContents.executeJavaScript(code)
  const wait=async code=>{
    for(let i=0;i<240;i++){
      if(await js(code))return
      await new Promise(r=>setTimeout(r,50))
    }
    throw Error('等待超时 '+code)
  }
  try{
    await wait('ready&&!!model')
    const send=async text=>{
      const n=calls.length
      await js("input.value="+JSON.stringify(text)+";submit();void 0")
      await wait("!submitting&&!busy&&!!chat.title")
      assert.equal(calls.length,n+1)
      return calls.at(-1)
    }
    const enabled=r=>!!r.tools?.some(t=>t.function?.name==='desktop_resource')
    await js("preferencesUI.save(0,{webPolicy:'manual'})")
    await js("by('add').click();by('attachment-search').click()")
    await js("[...document.querySelectorAll('.att-panel[open] button')].find(b=>b.textContent==='本次搜索').click()")
    const original=await js("attachmentUI.searchChoice(chat.id)")
    await js("by('add').click();by('attachment-search').click()")
    await js("[...document.querySelectorAll('.att-panel[open] button')].find(b=>b.textContent==='本次搜索').click()")
    await js("attachmentUI.consumeSearch(chat.id,"+JSON.stringify(original)+")")
    assert.equal(await js("attachmentUI.searchOnce.get(chat.id)"),'search')
    const first=await send('  天气如何  ')
    assert.equal(await js("attachmentUI.searchOnce.has(chat.id)"),false)
    assert.ok(enabled(first))
    assert.match(JSON.stringify(first),/本次请使用/)
    assert.ok(!enabled(await send('下一条')))
    await js("preferencesUI.save(0,{webPolicy:'explicit'})")
    assert.ok(enabled(await send('帮我联网搜索天气')))
    assert.ok(!enabled(await send('不要联网搜索')))
    await js("preferencesUI.save(0,{webPolicy:'smart'})")
    assert.ok(enabled(await send('最新消息')))
    await js("attachmentUI.searchOnce.set(chat.id,'skip')")
    assert.ok(!enabled(await send('最新消息')))
    await js("preferencesUI.save(0,{webPolicy:'off'})")
    assert.ok(!enabled(await send('联网搜索')))
    console.log('PASS manual and one-turn override, explicit intent, smart, skip and off')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
