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
    await until("!!document.querySelector('.answer-metrics')")
    await js("preferencesUI.save(0,{statsView:'minimal'})")
    await until("!document.querySelector('.answer-metrics')&&document.querySelector('.turn-duration').hidden")
    await js("preferencesUI.save(0,{statsView:'detail'})")
    await until("document.querySelector('.persistent-stats .answer-metrics')?.textContent.includes('首字响应')")
    await js("document.querySelector('.answer-metrics').click()")
    await until("document.querySelector('.usage-dialog[open]')?.textContent.includes('思考强度')")
    await js("document.querySelector('.usage-dialog[open]').close();preferencesUI.save(0,{statsView:'custom',statsWhen:'always',statDuration:false,statTime:false,speed:false,statCache:true})")
    await until("document.querySelector('.answer-metrics')?.textContent.includes('缓存读取')")
    assert.ok(await js("!document.querySelector('.answer-metrics').textContent.includes('速度')&&document.querySelector('.turn-duration').hidden"))
    console.log('PASS minimal, detailed, custom statistics, timing and details')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
