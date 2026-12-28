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
    await js("input.value='测试作品';submit();void 0")
    await until("!!chat.title&&!busy&&!submitting")
    await js("window.sample=el('div','answer');article.append(sample);markdown(sample,'~~~js\\nconst n=1\\n~~~');sample.querySelector('[data-pin-scope]').click()")
    await until("!!document.querySelector('.code-options[open] .action-row')")
    await js("document.querySelector('.code-options .action-row button:last-child').click();document.querySelector('.code-options').close()")
    assert.equal(await js("sample.querySelector('.tool-pin').ariaLabel"),'复制 Markdown')
    await js("by('studio').click()")
    await until("!!document.querySelector('.studio-pin button')")
    await js("document.querySelector('.studio-pin button').click();document.querySelector('.studio').close()")
    await until("!!by('tools').querySelector('.tool-pin')")
    assert.equal(await js("by('tools').querySelector('.tool-pin').ariaLabel"),'联网')
    await js("openChat(null,1,info.root)")
    await until('ready&&chat.mode===1')
    assert.ok(await js("!by('tools').querySelector('.tool-pin')"))
    await js("openChat(null,0,info.root)")
    await until("ready&&chat.mode===0&&!!by('tools').querySelector('.tool-pin')")
    console.log('PASS code and composer pinning, mode isolation, restoration')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
