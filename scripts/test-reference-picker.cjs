const {app}=require('electron')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('仅允许隔离测试')
const smoke=require('../desktop/smoke.cjs')
require('../desktop/picker.cjs')
let folder
require.cache[require.resolve('../desktop/picker.cjs')].exports=async(_,kind)=>{
  assert.ok(['folder','project'].includes(kind))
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
    await js("memo('attachment',{scope:scopeKey,title:'路线说明.md',body:'海拔变化 · 第一版'}).then(k=>{window.docKey=k})")
    await js("attachmentUI.add([new File(['路线说明'],'已发送的路线.txt')]).then(()=>true)")
    await wait("files.length===1&&!files[0].pending")
    await js("input.value='海拔变化是多少';submit();void 0")
    await wait("!!chat.title&&!busy&&!submitting")

    const open=async()=>{
      await js("input.focus();input.dispatchEvent(new KeyboardEvent('keydown',{key:'@',cancelable:true,bubbles:true}));void 0")
      await wait("!!document.querySelector('.att-panel[open] .reference-hit')")
    }
    await js("input.value='mail';input.setSelectionRange(4,4);input.dispatchEvent(new KeyboardEvent('keydown',{key:'@',bubbles:true}));void 0")
    assert.equal(await js("!!document.querySelector('.att-panel[open]')"),false)
    await js("input.value='';input.dispatchEvent(new Event('input'));void 0")
    await open()
    await click('取消')
    await wait("input.value==='@'")
    await js("input.value='';input.dispatchEvent(new Event('input'));attachmentUI.add([new File(['路线说明'],'最近的路线.txt')]);void 0")
    await wait("files.length===1&&!files[0].pending")
    await open()
    const recent=".att-panel[open] .reference-list:first-child"
    await wait("document.querySelector('"+recent+"')?.innerText.includes('已发送的路线.txt')")
    assert.ok(!await js("document.querySelector('"+recent+"').innerText.includes('最近的路线.txt')"))
    await js("document.querySelector('"+recent+" button').click()")
    await wait("document.querySelector('.att-snapshot')?.textContent==='路线说明'")
    await js("Array.from(document.querySelectorAll('.att-panel[open]')).at(-1).querySelector('footer button').click()")
    await wait("document.querySelectorAll('.att-panel[open]').length===1")
    await click('查看更多')
    await wait("Array.from(document.querySelectorAll('.att-panel[open]')).at(-1).innerText.includes('已发送的路线.txt')")
    assert.ok(!await js("Array.from(document.querySelectorAll('.att-panel[open]')).at(-1).innerText.includes('最近的路线.txt')"))
    await wait("!!document.querySelector('.att-panel[open] .att-recent input')")
    await js("document.querySelector('.att-recent input').click()")
    await click('隐藏记录')
    await js("Array.from(document.querySelectorAll('.att-panel[open]')).at(-1).querySelector('footer button').click()")
    await wait("document.querySelectorAll('.att-panel[open]').length===1&&document.querySelector('"+recent+"')?.innerText.includes('查看更多')&&!document.querySelector('"+recent+"').innerText.includes('已发送的路线.txt')")
    await wait("!!document.querySelector('.att-panel[open] .reference-hit button')")
    await shot('reference-picker')
    await js("document.querySelector('.att-panel[open] .reference-hit button').click()")
    await wait("files.length===2&&!files[1].pending")
    assert.equal(await js("files[1].citations[0].key===docKey"),true)
    await js("input.value='';input.setSelectionRange(0,0)")
    await open()
    await click('当前会话')
    await js("document.querySelector('.att-panel[open] .reference-list button').click()")
    await wait("files.length===3&&!files[2].pending")
    assert.equal(await js("files[2].body.includes('Hello')||files[2].body.includes('海拔')"),true)
    folder=fs.mkdtempSync(path.join(app.getPath('userData'),'reference-'))
    fs.writeFileSync(path.join(folder,'terrain.txt'),'line one\nline two\nline three')
    await js("openChat(null,1,info.root)")
    assert.equal(await js("call('folder')"),folder)
    await js("openChat(null,1,"+JSON.stringify(folder)+")")
    await wait("ready&&chat.mode===1")
    for(const key of ['@','#']){
      await js("input.value='';input.focus();input.dispatchEvent(new KeyboardEvent('keydown',{key:"+JSON.stringify(key)+",cancelable:true,bubbles:true}));void 0")
      await wait("document.querySelector('.att-panel[open]')?.innerText.includes('terrain.txt')")
      await click('terrain.txt')
      await wait("!!document.querySelector('.att-panel[open] [aria-label=起始行]')")
      await js("document.querySelector('.att-panel[open] [aria-label=起始行]').value='2';document.querySelector('.att-panel[open] [aria-label=结束行]').value='2';void 0")
      await click('添加代码行')
      await wait("files.some(f=>f.body?.includes('line two'))&&!document.querySelector('.att-panel[open]')")
      assert.ok(await js("files.every(f=>!f.body?.includes('line one')&&!f.body?.includes('line three'))"))
    }
    await js("call('renameProject',{folder:chat.folder,title:'自定义山地资料库'})")
    await js("files=[];attachments();input.value='项目收藏测试';void submit()")
    await wait("ready&&!busy&&!submitting&&!!chat.title&&!!document.querySelector('.answer[data-message-key]')")
    await js("document.querySelector('[aria-label=收藏与标签]').click();void 0")
    await js("openChat(null,0,info.root)")
    await js("personal.favorites()")
    await wait("!!document.querySelector('.directory-dialog[open] .favorite-item')")
    await js("(()=>{const q=document.querySelector('.directory-dialog[open] .pref-filter');q.value='自定义山地资料库';q.oninput()})()")
    assert.ok(await js("document.querySelector('.directory-dialog[open] .favorite-item')?.innerText.includes('自定义山地资料库')"))
    console.log('PASS cross-mode search by custom project title')
    console.log('PASS @ and # project selection in read-only mode')
    console.log('PASS unified references, recent files, message, citation, cancel and email typing')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
