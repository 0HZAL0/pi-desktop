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
    await js("memo('add',{title:'路线标注',body:'每段路线同时标注距离和海拔。'.repeat(23)+'保留起点坐标'})")
    await js("memo('add',{scope:'mode:0',title:'写作偏好',body:'请用简体中文，先列结论。'})")
    await js("studio.open('notes');void 0")
    await wait("document.querySelectorAll('.memory-choice').length===2")
    await js("window.searchBox=document.querySelector('[placeholder=搜索名称、全文或标签]');searchBox.value='起点坐标';searchBox.dispatchEvent(new Event('input'))")
    assert.equal(await js("document.querySelectorAll('.memory-choice').length"),1)
    await click('全选结果')
    await js("document.querySelector('.memory-batch input').value='路线,地图'")
    await click('加标签')
    await wait("document.querySelector('.studio-body').innerText.includes('#地图')")
    await js("searchBox.value='';searchBox.dispatchEvent(new Event('input'))")
    await click('全选结果')
    await shot('memory-admin')
    await click('始终带入')
    await wait("memo('catalog').then(rows=>rows.every(t=>t.recall==='always'))")
    await js("document.querySelector('.studio[open]').close()")
    console.log('PASS full-text memory search, filtered tags and batch recall')
    await js("studio.open('memory');void 0")
    await wait("document.querySelector('.studio[open]')?.innerText.includes('导入文档')")
    await click('导入文档')
    await wait("document.querySelector('.pref-transfer[open]')?.innerText.includes('确认导入')")
    assert.equal(await js("memo('get').then(s=>s.items.some(t=>t.doc))"),false)
    await shot('document-preview')
    await click('确认导入')
    await wait("memo('get').then(s=>s.items.some(t=>t.doc))")
    await js("document.querySelector('.studio[open]').close()")
    await js("memo('get').then(s=>{const doc=s.items.find(t=>t.doc);window.docKey=doc.id;window.docScope=doc.scope})")
    for(const v of ['第二版','第三版']){
      content=v
      await js("memo('replace',{key:docKey,scope:docScope})")
    }
    await js("studio.open('memory');void 0")
    await wait("document.querySelector('.studio[open]')?.innerText.includes('文档版本 · 3')")
    await click('文档版本 · 3')
    await wait("document.querySelector('.document-comparison ins')?.textContent.includes('第三版')")
    await shot('document-history')
    await click('恢复左侧版本')
    await wait("!!document.querySelector('dialog[open] #confirm-enter')")
    await js("document.querySelector('dialog[open] #confirm-enter').click()")
    await wait("memo('get').then(s=>s.items.some(t=>t.doc&&t.revisionCount===3&&t.body==='第二版'))")
    console.log('PASS document picker, version diff and non-destructive restore')
    await js("document.querySelectorAll('dialog[open]').forEach(d=>d.close());void 0")
    await js("openChat(null,0,info.root)")
    await js("input.value='确认删除时的关联规则';submit();void 0")
    await wait("!busy&&!submitting&&!!chat.title")
    await js("memo('add',{title:'坐席',body:'选择靠窗座位',source:'message-1'})")
    await js("window.removedChat=chat.id;window.removal=moveToTrash('chat',chat.id);void 0")
    await wait("!!document.querySelector('.pref-transfer[open] input[type=checkbox]')")
    assert.equal(await js("document.querySelector('.pref-transfer[open] input').checked"),false)
    await js("document.querySelector('.pref-transfer[open] input').click()")
    await click('确认移入')
    await js('window.removal')
    await wait("memo('catalog').then(v=>v.some(t=>t.title==='坐席'&&!!t.deletedAt))")
    await js("settings('storage');[...by('list').querySelectorAll('button')].find(b=>b.textContent.startsWith('回收站')).click()")
    await wait("!!by('list').querySelector('[aria-label=还原]')")
    await js("by('list').querySelector('[aria-label=还原]').click()")
    await wait("!!document.querySelector('.pref-transfer[open] input[type=checkbox]')")
    await js("document.querySelector('.pref-transfer[open] input').click()")
    await click('确认恢复')
    await wait("memo('catalog').then(v=>v.some(t=>t.title==='坐席'&&!t.deletedAt))")
    console.log('PASS opt-in linked memory trash and restore')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
