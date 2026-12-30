const {app}=require('electron')
const assert=require('node:assert/strict')
const path=require('node:path')
if(!process.argv.includes('--smoke'))throw Error('需要隔离测试环境')
const smoke=require('../desktop/smoke.cjs')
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
    for(const [i,text] of ['前文','原问题','后续独立内容'].entries()){
      await js("input.value='"+text+"';submit();void 0")
      await until("!busy&&!submitting&&article.querySelectorAll('.final-answer').length==="+(i+1))
    }
    await js("window.originalId=chat.id;article.querySelectorAll('.user-actions .edit-message')[1].click()")
    await until("!!document.querySelector('.edit-destination')")
    await js("const fieldTest=document.querySelector('.message-editor textarea');fieldTest.value='修改问题';fieldTest.dispatchEvent(new Event('input'));document.querySelector('.edit-destination').value='fork';fieldTest.form.requestSubmit()")
    await until("chat.id!==originalId&&!busy&&!opening&&!submitting&&article.querySelectorAll('.final-answer').length===2")
    assert.deepEqual(await js("Array.from(article.querySelectorAll('.question'),n=>n.authored)"),['前文','修改问题'])
    await js("openChat(originalId)")
    assert.equal(await js("article.querySelectorAll('.final-answer').length"),3)
    await js("article.querySelector('.final-answer .message-more').click();Array.from(document.querySelectorAll('.action-layout-menu[aria-label=消息操作]:popover-open button')).find(b=>b.textContent==='在新会话中重新生成').click()")
    await until("chat.id!==originalId&&!busy&&!opening&&!submitting&&article.querySelectorAll('.final-answer').length===1")
    assert.equal(await js("article.querySelector('.question').authored"),'前文')
    await js("openChat(originalId)")
    assert.deepEqual(await js("Array.from(article.querySelectorAll('.question'),n=>n.authored)"),['前文','原问题','后续独立内容'])
    await js("article.querySelector('.user-actions .edit-message').click()")
    await js("const firstEdit=document.querySelector('.message-editor textarea');firstEdit.value='新的开头';firstEdit.dispatchEvent(new Event('input'));document.querySelector('.edit-destination').value='fork';firstEdit.form.requestSubmit()")
    await until("chat.id!==originalId&&!busy&&!opening&&!submitting&&article.querySelectorAll('.final-answer').length===1")
    assert.ok(await js("chat.title.includes('新的开头')&&!chat.title.includes('前文')"))
    console.log('PASS fork edit with prefix, first-answer regeneration and unchanged source')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
