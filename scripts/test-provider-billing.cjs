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
    await js("settings();manageProviders();void 0")
    await until("!!by('provider-new')")
    await js("by('provider-new').click();by('provider-name').value='本地计费验收';by('provider-url').value='http://127.0.0.1:12345'")
    await js("by('provider-billing').closest('details').open=true")
    assert.equal(await js("by('provider-billing').value"),'reference')
    const select=mode=>js("by('provider-billing').value='"+mode+"';by('provider-billing').dispatchEvent(new Event('change'))")
    for(const mode of ['custom','multiply','usage','free','monthly'])await select(mode)
    await js("document.querySelector('input[aria-label=每月订阅金额]').value='68';document.querySelector('select[aria-label=计费币种]').value='CNY';by('provider-save').click()")
    await until("!!by('provider-new')")
    const item=await js("call('providers').then(r=>r.items.find(i=>i.name==='本地计费验收'))")
    assert.deepEqual(item.billing,{mode:'monthly',amount:68,currency:'CNY'})
    await js("editProvider("+JSON.stringify(item)+");void 0")
    assert.equal(await js("by('provider-billing').value"),'monthly')
    await select('custom')
    await js("document.querySelector('input[aria-label=输入]').value='1.2';by('provider-save').click()")
    await until("!!by('provider-new')")
    assert.equal(await js("call('providers').then(r=>r.items.find(i=>i.name==='本地计费验收').billing.price.input)"),1.2)
    await until("ready&&!opening")
    await new Promise(r=>setTimeout(r,300))
    console.log('PASS provider billing switch, monthly amount, currency, shared save and custom override')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
