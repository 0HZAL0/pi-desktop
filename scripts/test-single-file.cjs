const {app}=require('electron')
const assert=require('node:assert/strict')
const path=require('node:path')
if(!process.argv.includes('--smoke'))throw Error('需要隔离测试环境')
const smoke=require('../desktop/smoke.cjs')
let folder
require('../desktop/picker.cjs')
require.cache[require.resolve('../desktop/picker.cjs')].exports=async(_,kind)=>{
  assert.ok(['project','folder'].includes(kind))
  return folder
}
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
    const fs=require('node:fs')
    folder=path.join(app.getPath('userData'),'sample')
    fs.mkdirSync(folder)
    fs.writeFileSync(path.join(folder,'keep.txt'),'untouched')
    await js("openChat(null,2,info.root)")
    await js("call('folder').then(folder=>openChat(null,2,folder))")
    await js("singleFile.open('const value = 42','javascript','',true)")
    await until("!!document.querySelector('.single-editor textarea')")
    await js("document.querySelector('.single-editor textarea').dispatchEvent(new KeyboardEvent('keydown',{key:'f',code:'KeyF',ctrlKey:true,bubbles:true,cancelable:true}))")
    assert.equal(await js("document.activeElement.ariaLabel"),'查找')
    const save="Array.from(document.querySelectorAll('.single-editor button')).find(b=>b.textContent==='保存到项目').click()"
    const confirm="document.querySelector('.file-review footer button:last-child').click()"
    await js(save)
    await until("!!document.querySelector('.file-review[open]')")
    await js(confirm)
    await until("document.querySelector('.single-editor small').textContent.includes('已保存')")
    const file=path.join(folder,'snippet.js')
    assert.equal(fs.readFileSync(file,'utf8'),'const value = 42')
    await js("singleFile.open('second','js','keep.txt')")
    await until("document.querySelector('.single-editor textarea')?.value==='second'")
    assert.equal(await js("document.querySelectorAll('.single-editor').length"),1)
    await js(save)
    await until("document.querySelector('.single-editor small').textContent.includes('外部修改')")
    assert.equal(fs.readFileSync(path.join(folder,'keep.txt'),'utf8'),'untouched')
    await js("singleFile.open('untouched','txt','keep.txt')")
    await js("const area=document.querySelector('.single-editor textarea');area.value='replacement';area.dispatchEvent(new Event('input'))")
    await js(save)
    await until("!!document.querySelector('.file-review[open] .del')")
    assert.equal(await js("document.querySelector('.file-review .add').textContent"),'replacement')
    await js(confirm)
    await until("document.querySelector('.single-editor small').textContent.includes('已保存')")
    assert.equal(fs.readFileSync(path.join(folder,'keep.txt'),'utf8'),'replacement')
    await js(`area.value='{"id":9007199254740993,"k":1,"k":2}';area.dispatchEvent(new Event('input'));Array.from(document.querySelectorAll('.single-editor button')).find(b=>b.textContent==='格式化 JSON').click()`)
    assert.equal(await js("area.value.replace(/\\s/g,'')"),'{"id":9007199254740993,"k":1,"k":2}')
    assert.ok(await js("piWorkspace.dirtyOwners().includes(chat.id)"))
    console.log('PASS single editor, create, external edit guard and confirmed overwrite')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
