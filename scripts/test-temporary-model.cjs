const {app}=require('electron')
const assert=require('node:assert/strict')
const path=require('node:path')
if(!process.argv.includes('--smoke'))throw Error('需要隔离测试环境')
const smoke=require('../desktop/smoke.cjs')
const calls=[]
smoke.onRequest=r=>{calls.push(r.model)}
smoke.check=async win=>{
  const js=code=>win.webContents.executeJavaScript(code)
  async function until(expression){
    for(let i=0;i<150;i++){
      if(await js(expression))return
      await new Promise(r=>setTimeout(r,60))
    }
    throw Error('等待超时 '+expression+' '+await js("by('notice').textContent"))
  }
  try{
    assert.match(path.basename(app.getPath('userData')),/^pi-test-/)
    win.setContentSize(1390,870)
    await until('ready&&!!window.piWorkspace')
    await js("openChat(null,0,info.root)")
    await js("input.value='测试作品';submit();void 0")
    await until("!!chat.title&&!busy&&!submitting")
    const initial=await js('model.id')
    await js("document.querySelector('.final-answer .message-more').click()")
    await js("Array.from(document.querySelectorAll('.action-layout-menu[aria-label=消息操作]:popover-open button')).find(b=>b.textContent.includes('使用其他模型')).click()")
    await until("!!document.querySelector('.temporary-model[open] >button')")
    await js("document.querySelector('.temporary-model[open] >button').click()")
    await until("!busy&&ready&&!submitting&&!opening&&!!document.querySelector('.version-count')")
    assert.notEqual(calls.at(-1),initial)
    assert.equal(await js('model.id'),initial)
    await js("input.value='继续提问';submit();void 0")
    await until("!busy&&!submitting&&article.querySelectorAll('.final-answer').length===2")
    assert.equal(calls.at(-1),initial)
    await js('openChat(chat.id)')
    assert.equal(await js('model.id'),initial)
    console.log('PASS temporary regeneration, primary model restored and persisted')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
