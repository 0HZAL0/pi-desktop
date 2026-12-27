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
    await js("preferencesUI.open('tasks');void 0")
    await until("!!by('pref-concurrency-link')")
    assert.ok(await js("!by('pref-concurrency')"))
    await js("by('pref-concurrency-link').click()")
    await until("!!by('pref-concurrency')&&!by('pref-concurrency-link')")
    await js("modal.close()")
    await js("openChat(null,2,info.root)")
    await js("call('folder').then(folder=>openChat(null,2,folder))")
    await js("input.value='请保留这段会话';submit();void 0")
    await until("!!chat.title&&!busy&&!submitting")
    await js("window.originalId=chat.id;window.originalFolder=chat.folder;document.querySelector('.project-row').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));void 0")
    await until("!!by('session-menu')")
    await js("[...by('session-menu').querySelectorAll('button')].find(b=>b.textContent==='移除项目').click()")
    await until("!!by('popconfirm')")
    assert.ok(await js("by('popconfirm').textContent.includes('保留历史')"))
    await js("by('popconfirm').querySelector('button').click()")
    await until("by('project-groups').innerText.includes('已移除项目')&&chat.folder===info.root")
    assert.ok(await js("!info.library.trash.length&&info.library.chats.some(c=>c.id===originalId)"))
    await js("openChat(originalId,2,originalFolder)")
    await until("ready&&chat.unlinked&&article.innerText.includes('请保留这段会话')")
    assert.ok(await js("by('send').disabled"))
    await js("call('associate',originalFolder)")
    await until("!info.library.projectMeta[originalFolder]?.unlinked")
    await js("openChat(originalId,2,originalFolder)")
    await until("ready&&!chat.unlinked&&article.innerText.includes('请保留这段会话')")
    assert.equal(fs.readFileSync(path.join(folder,'keep.txt'),'utf8'),'untouched')
    console.log('PASS concurrency navigation, remove retaining history, offline transcript, reauthorize same project, disk intact')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
