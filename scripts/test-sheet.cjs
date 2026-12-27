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
    await js("window.sample=el('div','answer');article.append(sample);markdown(sample,'|项目|数量|\\n|---|---|\\n|甲|12|\\n|乙|2|');sample.querySelector('.answer-table button').click()")
    await until("document.querySelector('.sheet-view table')?.rows.length===3")
    await js("window.sheet=document.querySelector('.sheet-view');sheet.querySelectorAll('th button')[1].click()")
    assert.equal(await js("sheet.querySelector('tbody tr').cells[1].textContent"),'2')
    await js("window.q=sheet.querySelector('input');q.value='甲';q.dispatchEvent(new Event('input'))")
    assert.equal(await js("sheet.querySelectorAll('tbody tr').length"),1)
    await js("q.value='';q.dispatchEvent(new Event('input'));const dt=new DataTransfer();dt.setData('text/plain','丙\\t20\\n丁\\t30');sheet.querySelector('td').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true}))")
    assert.ok(await js("sheet.textContent.includes('合计 50')&&piWorkspace.dirtyMedia()&&!sample.textContent.includes('丙')"))
    await js("Array.from(sheet.querySelectorAll('button')).find(b=>b.textContent==='撤销').click()")
    assert.ok(await js("sheet.textContent.includes('合计 14')&&!piWorkspace.dirtyMedia()"))
    await js("const cell=sheet.querySelector('td');cell.dispatchEvent(new ClipboardEvent('paste',{clipboardData:new DataTransfer()}))")
    assert.equal(await js("piWorkspace.dirtyMedia()"),false)
    await js("cell.ondblclick();cell.textContent='草稿';cell.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true}))")
    assert.ok(await js("cell.isContentEditable&&piWorkspace.dirtyMedia()"))
    await js("cell.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))")
    assert.equal(await js("piWorkspace.dirtyMedia()"),false)
    console.log('PASS sheet sort, search, paste, statistics, undo and original isolation')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
