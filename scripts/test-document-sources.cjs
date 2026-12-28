const {app}=require('electron')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('仅允许隔离测试')
const smoke=require('../desktop/smoke.cjs')
require('../desktop/picker.cjs')
let folder
require.cache[require.resolve('../desktop/picker.cjs')].exports=async(_,kind)=>{
  assert.equal(kind,'folder')
  return folder
}
smoke.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  async function wait(s){
    for(let i=0;i<160;i++){
      if(await js(s))return
      await new Promise(r=>setTimeout(r,50))
    }
    throw Error('timeout '+s+' '+await js("document.querySelector('.studio-error')?.textContent"))
  }
  async function shot(name){
    if(!process.env.PI_REVIEW_DIR)return
    await new Promise(r=>setTimeout(r,400))
    fs.writeFileSync(path.join(process.env.PI_REVIEW_DIR,name+'.png'),(await win.webContents.capturePage()).resize({width:1100}).toPNG())
  }
  const click=text=>js("[...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent==="+JSON.stringify(text)+").click()")
  try{
    assert.match(path.basename(app.getPath('userData')),/^pi-test-/)
    win.setContentSize(1400,900)
    await wait('ready&&!!model')
    await js("window.memo=(op,args)=>call('memory',{op,id:chat.id,scope:'global',...args});void 0")

    await js("openChat(null,0,info.root)")
    await js("preferencesUI.save(0,{retrieval:'smart'})")
    await js("memo('baseCreate',{title:'徒步手册'})")
    await js("memo('get').then(v=>{window.scopeKey=v.bases[0].scope})")

    folder=fs.mkdtempSync(path.join(app.getPath('userData'),'linked-'))
    const file=path.join(folder,'线路说明.md')
    fs.writeFileSync(file,'原始路线')
    await js("studio.open('memory');void 0")
    await wait("document.querySelector('.studio[open]')?.textContent.includes('关联文件夹')")
    await click('关联文件夹')
    await wait("document.querySelector('.pref-transfer[open]')?.innerText.includes('确认关联')")
    await click('确认关联')
    await wait("memo('get').then(v=>v.sources[0]?.count===1)")
    fs.writeFileSync(file,'路线变更')
    fs.writeFileSync(path.join(folder,'标注.txt'),'新增标注')
    await wait("document.querySelector('.studio[open]')?.textContent.includes('检查更新')")
    await click('检查更新')
    await wait("document.querySelector('.pref-transfer[open]')?.innerText.includes('已选 2 / 2')")
    await shot('source-update')
    await click('应用更新')
    await wait("memo('get').then(v=>v.sources[0]?.count===2&&v.items.some(t=>t.body==='路线变更'&&t.revisionCount===1))")
    await wait("document.querySelector('.studio[open]')?.textContent.includes('解除关联')")
    await click('解除关联')
    await wait("memo('get').then(v=>!v.sources.length&&v.items.length===2)")
    console.log('PASS linked folder, selective refresh, retained revision and detach')
    const reader=require('../desktop/public-document.cjs')
    reader.read=async url=>{assert.equal(url,'https://example.org/trail');return '网页路线'}
    async function web(){
      await wait("document.querySelector('.studio[open] .studio-body')?.ariaBusy!=='true'")
      await js("document.querySelector('.studio[open] input[placeholder^=公开]').value='https://example.org/trail'")
      await click('预览网页')
      await wait("document.querySelector('.source-preview[open]')?.textContent.includes('网页路线')")
    }
    await web()
    await js("document.querySelector('.source-preview[open]').close()")
    assert.equal(await js("memo('get').then(v=>v.items.length)"),2)
    await web()
    await click('确认保存')
    await wait("memo('get').then(v=>!v.sources.length&&v.items.length===3)")
    await web()
    await js("[...document.querySelectorAll('.source-preview[open] label')].filter(l=>/每 15 分钟|已保存的相同正文/.test(l.textContent)).forEach(l=>l.querySelector('input').click())")
    await shot('web-source')
    await click('确认保存')
    await wait("memo('get').then(v=>v.sources[0]?.auto&&v.items.length===3)")
    await wait("document.querySelector('.studio[open]')?.textContent.includes('停止自动更新')")
    await js("[...document.querySelectorAll('.studio[open] button')].find(b=>b.textContent.startsWith('停止自动更新')).click()")
    await wait("memo('get').then(v=>v.sources.length===1&&!v.sources[0].auto)")
    console.log('PASS webpage snapshot, cancel, link existing, opt-in refresh and stop')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
