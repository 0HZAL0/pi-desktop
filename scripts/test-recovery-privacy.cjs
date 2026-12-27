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
    await js("input.value='历史会话';submit();void 0")
    await until("!!chat.title&&!busy&&!submitting")
    await js("window.draftKey='draft.'+chat.id; window.metaKeyTest='draft-files.'+chat.id; window.otherKey='draft.new.'+JSON.stringify([2,'',info.root]);window.currentKey='draft.new.'+JSON.stringify([0,'x',info.root]);input.value='保留窗口草稿';personal.keep();localStorage.setItem(metaKeyTest,'[]');localStorage.setItem(otherKey,'其他模式');localStorage.setItem(currentKey,'旧助手');void 0")
    assert.equal(await js('localStorage.getItem(draftKey)'),'保留窗口草稿')
    assert.ok(await js("preferencesUI.save(0,{restore:false})"))
    await until("!localStorage.getItem(draftKey)&&!localStorage.getItem(metaKeyTest)&&!localStorage.getItem(currentKey)")
    assert.equal(await js("localStorage.getItem(otherKey)"),'其他模式')
    assert.equal(await js("personal.load(chat).text"),'保留窗口草稿')
    await js("localStorage.setItem(draftKey,'其他窗口滞后写入');window.dispatchEvent(new StorageEvent('storage',{key:draftKey,newValue:'其他窗口滞后写入'}));void 0")
    assert.equal(await js("localStorage.getItem(draftKey)"),null)
    await js("input.value='';personal.keep()")
    assert.ok(await js("preferencesUI.save(0,{restore:true})"))
    assert.equal(await js("personal.load(chat)?.text||''"),'')
    const id=await js("call('saveAssistant',{entry:{name:'临时角色',text:'工作说明'}})")
    await js("call('assistant',"+JSON.stringify(id)+").then(entry=>call('saveAssistant',{entry,remove:true})).then(()=>refreshLibrary())")
    await js("settings();manageAssistants(()=>settings());void 0")
    await until("!!document.querySelector('[aria-label=\"恢复助手 临时角色\"]')")
    await js("document.querySelector('[aria-label=\"恢复助手 临时角色\"]').click()")
    await until("info.assistants.some(x=>x.name==='临时角色'&&!x.deleted)")
    assert.equal(await js("call('assistant',"+JSON.stringify(id)+").then(a=>a.text)"),'工作说明')
    console.log('PASS scoped draft cleanup, stale storage event, memory-only preservation and assistant restoration')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
