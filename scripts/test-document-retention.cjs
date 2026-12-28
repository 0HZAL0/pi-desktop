const {app}=require('electron')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('仅允许隔离测试')
const smoke=require('../desktop/smoke.cjs')
require('../desktop/picker.cjs')
let content='第一版'
require.cache[require.resolve('../desktop/picker.cjs')].exports=async(_,kind)=>{
  if(kind==='folder')return app.getPath('userData')
  assert.equal(kind,'knowledge')
  return [{name:'路线说明.md',bytes:Buffer.from(content)}]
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
    await js("memo('attachment',{scope:scopeKey,title:'路线说明.md',body:'海拔变化 · 第一版'}).then(k=>{window.docKey=k})")
    await js("input.value='海拔变化是多少';submit();void 0")
    await wait("!!chat.title&&!busy&&!submitting")
    await js("window.firstChat=chat.id;void 0")
    content='海拔变化 · 第二版'
    await js("memo('replace',{key:docKey,scope:scopeKey})")
    content='海拔变化 · 第三版'
    await js("memo('replace',{key:docKey,scope:scopeKey})")
    await js("openChat(null,0,info.root)")
    await js("openChat(firstChat,0,info.root)")
    await wait("!!document.querySelector('.user-actions [aria-label^=知识库引用]')")
    await js("document.querySelector('.user-actions [aria-label^=知识库引用]').click()")
    await wait("document.querySelector('.document-comparison mark')?.textContent.includes('第一版')")
    await shot('document-citation')
    await click('切换至最新版')
    await wait("document.querySelector('.document-comparison')?.textContent.includes('第三版')")
    await click('返回引用版本')
    await wait("document.querySelector('.document-comparison mark')?.textContent.includes('第一版')")

    await js("document.querySelector('.pref-transfer[open]').close();studio.open('memory');void 0")
    await wait("document.querySelector('.studio[open]')?.textContent.includes('版本存储与清理')")
    await click('版本存储与清理')
    await wait("document.querySelector('.document-storage')?.textContent.includes('消息引用')")
    assert.equal(await js("document.querySelectorAll('.document-storage input:disabled').length"),1)
    await js("document.querySelector('.document-storage button').click()")
    await wait("document.querySelector('.document-storage')?.innerText.includes('取消保留')")
    await click('取消保留')
    await wait("!!document.querySelector('.document-storage input:enabled')")
    await js("document.querySelector('.document-storage input:enabled').click()")
    await shot('retention')
    await click('清理选中版本')
    await wait("!!document.querySelector('dialog[open] #confirm-enter')")
    await js("document.querySelector('dialog[open] #confirm-enter').click()")
    await wait("document.querySelectorAll('.document-storage input').length===1")
    assert.equal(await js("memo('documentVersions',{key:docKey,action:'list'}).then(r=>r.rows.map(v=>v.number).join(','))"),'3,1')
    console.log('PASS historical citation protected, pin, unpin, selected cleanup and stable version numbers')
    await js("[...document.querySelectorAll('.pref-transfer[open] summary')].find(b=>b.textContent==='存储位置与去重').click()")
    await click('更改目录')
    await wait("!!document.querySelector('dialog[open] #confirm-enter')")
    await js("document.querySelector('dialog[open] #confirm-enter').click()")
    await wait("document.querySelector('.pref-transfer[open]')?.textContent.includes('Pi-Knowledge-')")
    const index=path.join(app.getPath('userData'),'library.json')
    const data=JSON.parse(fs.readFileSync(index))
    require('../desktop/document-store.cjs').hydrate(data)
    assert.ok(data.notes.some(t=>t.doc&&t.revisions?.length===1))
    await click('在应用内去重')
    await wait("!!document.querySelector('dialog[open] #confirm-enter')")
    await js("document.querySelector('dialog[open] #confirm-enter').click()")
    await wait("document.querySelector('.pref-transfer[open]')?.textContent.includes('已去重')")
    console.log('PASS verified external and inline knowledge storage migration')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
