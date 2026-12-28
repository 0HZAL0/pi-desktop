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
    await js("window.navigations=[];window.piNavigate=text=>navigations.push(text);by('web-toggle').click()")
    await until("!!document.querySelector('.start-search input')")
    await js(`window.queryField=document.querySelector('.start-search input')
      window.keyTest=(n,key,opts={})=>n.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...opts}))
      window.typeTest=text=>{queryField.focus();queryField.value=text;queryField.dispatchEvent(new Event('input'))}
      typeTest('internal filename');keyTest(queryField,'Enter')`)
    await until("!!document.querySelector('.start-results small')")
    assert.deepEqual(await js("navigations"),[])
    await js("typeTest('keep.txt');keyTest(queryField,'Enter');keyTest(queryField,'Escape')")
    assert.equal(await js("queryField.value"),'')
    await js("typeTest('keep.txt');keyTest(queryField,'ArrowDown')")
    await until("document.activeElement.matches('.start-results button')")
    assert.ok(await js("document.activeElement.textContent.includes('keep.txt')"))
    await js("queryField.focus();keyTest(queryField,'Enter',{isComposing:true})")
    assert.ok(await js("queryField.isConnected"))
    await js("keyTest(queryField,'Enter')")
    await until("document.querySelector('.local-page .file-view')?.value==='untouched'")
    assert.deepEqual(await js("navigations"),[])
    console.log('PASS local Enter, no outbound on miss, Escape, IME and first match')
    await js("call('browser',{op:'new'})")
    await until("!!document.querySelector('.start-grid [data-launch=star]')")
    await js("document.querySelector('.start-grid [data-launch=star]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))")
    await until("!!document.querySelector('.start-center ~ .link-actions button')")
    await js("document.querySelector('.start-center ~ .link-actions button').click()")
    await until("document.querySelector('.start-grid button').dataset.launch==='star'")
    await js("document.querySelector('.start-grid [data-launch=side]').click()")
    await until("!!document.querySelector('.side-text')")
    await js("window.sideField=document.querySelector('.side-text');sideField.value='pending';sideField.dispatchEvent(new Event('input'));keyTest(sideField,'Enter')")
    assert.equal(await js("sideField.value"),'pending')
    assert.ok(await js("piWorkspace.dirtySide()"))
    await js("void personal.confirmClose()")
    await until("confirmation.open&&by('confirm-path').textContent.includes('侧边聊天')")
    await js("confirmation.close()")
    console.log('PASS card pinning, programming shortcut and side draft close guard')
    app.exit(0)
  }catch(e){console.error(e,await js("document.querySelector('.start-results')?.innerText"));app.exit(1)}
}
require('../desktop/main.cjs')
