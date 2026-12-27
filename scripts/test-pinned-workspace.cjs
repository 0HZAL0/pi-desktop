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
    await js("manageBrowserSettings(true)")
    await until("!!document.querySelector('[data-section=身份]')")
    await js("document.querySelector('[data-section=身份]').click()")
    await until("!!document.querySelector('.browser-preferences[data-page=身份]')")
    await js("window.identityChoice=document.querySelector('.browser-preferences[data-page=身份] select');identityChoice.value='isolated';identityChoice.dispatchEvent(new Event('change'))")
    await until("call('browser',{op:'preferences'}).then(r=>r.settings.modeIdentity==='isolated')")
    await new Promise(resolve=>setTimeout(resolve,450))
    if(process.env.PI_REVIEW_DIR)require('node:fs').writeFileSync(path.join(process.env.PI_REVIEW_DIR,'identity.png'),(await win.webContents.capturePage()).resize({width:1100}).toPNG())
    await js("modal.close()")
    await js("input.value='固定面板验收';submit();void 0")
    await until("!!chat.title&&!busy&&!submitting")
    await js("window.firstChat=chat.id;piWorkspace.side('草稿甲')")
    await until("!!document.querySelector('.side-text')")
    await js("document.querySelector('[aria-label=固定工作面板]').click()")
    await js("openChat(null,1,info.root)")
    await until("chat.mode===1&&ready&&chat.id!==firstChat")
    assert.equal(await js("!by('pi-browser').hidden&&document.querySelector('.side-text').value==='草稿甲'&&!!document.querySelector('.side-text').closest('[inert]')"),true)
    await js("document.querySelector('[aria-label=取消固定工作面板]').click()")
    await until("by('pi-browser').hidden")
    await js("piWorkspace.side('草稿乙')")
    await until("document.querySelector('.side-text')?.value==='草稿乙'")
    await js("openChat(firstChat,0,info.root,false,true,{navigate:true})")
    await until("chat.id===firstChat&&!by('pi-browser').hidden&&document.querySelector('.side-text')?.value==='草稿甲'")
    assert.equal(await js("!!document.querySelector('.side-text').closest('[inert]')"),false)
    console.log('PASS pinned panel stays visible, unpin restores destination, two separate drafts retained')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
