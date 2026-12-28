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
    await js("localStorage.setItem('slash.custom',JSON.stringify([{id:'qa',body:'测试内容',scope:1,shortcut:'2'}]));preferencesUI.open('keys');void 0")
    await until("!!document.querySelector('[data-binding=side]')")
    const press=async (id,key,code='Key'+key.toUpperCase())=>js("document.querySelector('[data-binding="+id+"]').dispatchEvent(new KeyboardEvent('keydown',{key:"+JSON.stringify(key)+",code:"+JSON.stringify(code)+",ctrlKey:true,shiftKey:true,bubbles:true,cancelable:true}))")
    await press('side','@','Digit2')
    assert.ok(await js("by('list').textContent.includes('模板 /qa（查阅）')"))
    await press('side','J')
    assert.ok(await js("by('list').textContent.includes('会话摘要（全部模式）')"))
    await press('side','!','Digit1')
    await until("preferencesUI.common().shortcuts.side==='Ctrl+Shift+1'")
    await js("const bindTemplate=by('list').querySelector('select');bindTemplate.value='1';bindTemplate.dispatchEvent(new Event('change'))")
    assert.ok(await js("by('list').textContent.includes('侧边聊天（全部模式）')&&slashMenu.templates()[0].shortcut==='2'"))
    await js("bindTemplate.value='3';bindTemplate.dispatchEvent(new Event('change'))")
    assert.equal(await js('slashMenu.templates()[0].shortcut'),'3')
    await js("modal.close()")
    await until("!document.querySelector('dialog[open]')")
    await js("input.dispatchEvent(new KeyboardEvent('keydown',{key:'!',code:'Digit1',ctrlKey:true,shiftKey:true,bubbles:true,cancelable:true}))")
    await until("!!document.querySelector('.side-text')")
    console.log('PASS scoped binding conflicts, shifted digit, template reassignment and work panel shortcut')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
