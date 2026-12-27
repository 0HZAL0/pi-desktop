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
    const snap=async name=>{
      await new Promise(resolve=>setTimeout(resolve,400))
      if(process.env.PI_REVIEW_DIR)require('node:fs').writeFileSync(path.join(process.env.PI_REVIEW_DIR,name+'.png'),(await win.webContents.capturePage()).resize({width:960}).toPNG())
    }
    await js("by('summary-toggle').click()")
    assert.ok(await js("by('overview').matches(':popover-open')"))
    await snap('summary-live')
    await js("by('summary-pin').click()")
    await until("!!by('overview').querySelector('.wb-divider')")
    const width=()=>js("by('overview').getBoundingClientRect().width")
    const key=k=>js("by('overview').querySelector('.wb-divider').dispatchEvent(new KeyboardEvent('keydown',{key:'"+k+"'}))")
    const original=await width()
    await key('ArrowLeft')
    await until("by('overview').offsetWidth==="+(original+24))
    await snap('summary-pinned-live')
    await js('piWorkspace.context()')
    await until("by('overview').classList.contains('ov-detail')")
    const detail=await width()
    await key('ArrowRight')
    await until('by("overview").offsetWidth==='+ (detail-24))
    const back=()=>js("by('overview').querySelector('[aria-label=返回会话摘要]').click()")
    await back()
    assert.equal(await width(),original+24)
    await js('piWorkspace.context()')
    assert.equal(await width(),detail-24)
    await js("by('overview').querySelector('.wb-divider').dispatchEvent(new MouseEvent('dblclick'))")
    assert.equal(await width(),detail)
    await back()
    await key('Home')
    assert.equal(await width(),original)
    console.log('PASS floating summary, pinned summary and detail widths with independent resets')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
