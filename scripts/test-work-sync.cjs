const {app}=require('electron')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('仅允许使用临时配置')
const smoke=require('../desktop/smoke.cjs')
let dir
require('../desktop/picker.cjs')
require.cache[require.resolve('../desktop/picker.cjs')].exports=async(_,kind)=>{
  assert.equal(kind,'folder')
  return dir
}
smoke.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  async function wait(s){
    for(let i=0;i<180;i++){if(await js(s))return;await new Promise(r=>setTimeout(r,60))}
    throw Error('timeout '+s+' '+await js("document.querySelector('dialog[open]')?.innerText.slice(-220)"))
  }
  try{
    assert.match(path.basename(app.getPath('userData')),/^pi-test-/)
    dir=fs.mkdtempSync(path.join(app.getPath('userData'),'sync-'))
    await wait('ready&&!!model')
    await js("localStorage.setItem('slash.custom',JSON.stringify([{id:'demo',body:'test-sync-body'}]));studio.open('sync');void 0")
    for(const pass of [1,2]){
      await wait("!!document.querySelector('.studio[open] input[type=password]')")
      await js("window.pass=document.querySelector('.studio[open] input[type=password]');pass.value='fixture-password';window.scopeBox=pass.closest('section');void 0")
      if(pass===1)await js("[...scopeBox.querySelectorAll('[role=switch]')].find(n=>n.textContent==='提示词模板').click()")
      assert.equal(await js("[...scopeBox.querySelectorAll('[role=switch]')].find(n=>n.textContent==='提示词模板').ariaChecked"),'true')
      if(pass===2)await js("[...scopeBox.querySelectorAll('[role=switch]')].find(n=>n.textContent.includes('本次启动')).click()")
      if(pass===1&&process.env.PI_REVIEW_DIR){
        await js("scopeBox.scrollIntoView({block:'center'})")
        await new Promise(r=>setTimeout(r,450))
        fs.writeFileSync(path.join(process.env.PI_REVIEW_DIR,'secure-sync.png'),(await win.webContents.capturePage()).resize({width:1100}).toPNG())
      }
      await js("[...scopeBox.querySelectorAll('button')].find(n=>n.textContent.includes('选择目录')).click()")
      await wait("!!document.querySelector('.pref-transfer[open] .sync-change')")
      assert.equal(await js("pass.value"),'')
      await js("document.querySelector('.pref-transfer[open] .primary').click()")
      await wait("!document.querySelector('.pref-transfer[open]')&&!pass.isConnected")
      if(pass===1){
        assert.ok(!fs.readFileSync(path.join(dir,'pi-work-sync-v1.piconfig')).includes('test-sync-body'))
        await js("localStorage.setItem('slash.custom','[]')")
      }
    }
    assert.equal(await js("JSON.parse(localStorage.getItem('slash.custom'))[0].body"),'test-sync-body')
    assert.equal(await js("call('workExchange',{op:'status'}).then(x=>x.auto)"),true)
    const tick=()=>js("call('workExchange',{op:'auto',raw:localStorage.getItem('slash.custom')})")
    await js("localStorage.setItem('slash.custom',JSON.stringify([{id:'demo',body:'auto-update'}]))")
    assert.equal((await tick()).pushed,1)
    await js("localStorage.setItem('slash.custom','[]')")
    const pull=await tick()
    assert.equal(pull.templates[0].body,'auto-update')
    await js("localStorage.setItem('slash.custom',"+JSON.stringify(JSON.stringify(pull.templates))+");call('workExchange',{op:'ack',token:"+JSON.stringify(pull.token)+",raw:localStorage.getItem('slash.custom')})")
    assert.equal(await js("call('workExchange',{op:'status'}).then(x=>x.auto)"),true)
    await js("call('workExchange',{op:'stop'})")
    assert.equal(await tick(),undefined)
    console.log('PASS encrypted auto push, pull, acknowledgement and stop')
    console.log('PASS encrypted sync selection, preview, password cleared and local template restored')
    app.exit(0)
  }catch(error){console.error(error);app.exit(1)}
}
require('../desktop/main.cjs')
