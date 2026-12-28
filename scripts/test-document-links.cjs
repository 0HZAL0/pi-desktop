const {app}=require('electron')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('仅允许隔离测试')
const smoke=require('../desktop/smoke.cjs')
require('../desktop/picker.cjs')
let content='第一版'
require.cache[require.resolve('../desktop/picker.cjs')].exports=async(_,kind)=>{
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
    console.log('PASS citation survives reload, two replacements, original highlight and latest toggle')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
