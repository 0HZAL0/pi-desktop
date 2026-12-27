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
    await js("by('provider-new').click();by('provider-key').value='mock-no-send'")
    for(const [id,url] of [['claude','https://api.anthropic.com'],['gemini','https://generativelanguage.googleapis.com'],['gpt','https://api.openai.com']]){
      await js("by('provider-preset').value='"+id+"';by('provider-preset').dispatchEvent(new Event('change'))")
      assert.deepEqual(await js("[by('provider-url').value,by('provider-key').value,by('provider-protocol').querySelector('[aria-pressed=true]').value]"),[url,'',id])
    }
    await js("by('provider-key').value='temporary';by('provider-preset').value='';by('provider-preset').dispatchEvent(new Event('change'))")
    assert.equal(await js("by('provider-key').value"),'')
    await js("by('provider-key').value='temporary';by('provider-name').value='本地计费验收';by('provider-url').value='http://127.0.0.1:12345';by('provider-url').dispatchEvent(new Event('input'));document.querySelector('input[aria-label=默认上下文长度]').value='32000'")
    assert.equal(await js("by('provider-preset').value"),'')
    assert.equal(await js("by('provider-key').value"),'')
    console.log('PASS three service presets, key clearing and custom service')
    await js("by('provider-billing').closest('details').open=true")
    assert.equal(await js("by('provider-billing').value"),'reference')
    const select=mode=>js("by('provider-billing').value='"+mode+"';by('provider-billing').dispatchEvent(new Event('change'))")
    for(const mode of ['custom','multiply','usage','free','monthly'])await select(mode)
    await js("document.querySelector('input[aria-label=每月订阅金额]').value='68';document.querySelector('select[aria-label=计费币种]').value='CNY';by('provider-save').click()")
    await until("!!by('provider-new')")
    const item=await js("call('providers').then(r=>r.items.find(i=>i.name==='本地计费验收'))")
    assert.equal(item.capabilities.contextWindow,32000)
    assert.deepEqual(item.billing,{mode:'monthly',amount:68,currency:'CNY'})
    await js("editProvider("+JSON.stringify(item)+");void 0")
    assert.equal(await js("by('provider-billing').value"),'monthly')
    await select('custom')
    await js("document.querySelector('input[aria-label=输入]').value='1.2';by('provider-save').click()")
    await until("!!by('provider-new')")
    assert.equal(await js("call('providers').then(r=>r.items.find(i=>i.name==='本地计费验收').billing.price.input)"),1.2)
    await until("ready&&!opening")
    await js("by('provider-new').click();by('provider-add').click();by('provider-id').value='gpt-6.3-astra';by('provider-id').dispatchEvent(new Event('input'))")
    await until("by('context-window').value==='1050000'")
    await js("by('max-tokens').value=32100;by('max-tokens').dispatchEvent(new Event('input'));by('context-window').value=500000;by('context-window').dispatchEvent(new Event('input'))")
    await js("const resetOne=document.querySelector('select[aria-label=恢复单项能力]');resetOne.value='contextWindow';resetOne.dispatchEvent(new Event('change'))")
    assert.deepEqual(await js("[by('context-window').value,by('max-tokens').value]"),['1050000','32100'])
    console.log('PASS individual capability reset leaves unrelated override intact')
    await new Promise(r=>setTimeout(r,300))
    console.log('PASS provider billing switch, monthly amount, currency, shared save and custom override')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
