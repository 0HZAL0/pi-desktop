const assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('requires isolated profile')
require('../desktop/smoke.cjs').check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  const sleep=()=>new Promise(r=>setTimeout(r,65))
  async function wait(s){
    for(let i=0;i<220;i++){if(await js(s))return;await sleep()}
    throw Error(s+' '+await js("document.body.innerText.slice(-260)"))
  }
  async function picker(condition,code){
    for(let i=0;i<180;i++){
      const wc=win.contentView.children.find(v=>v.webContents?.getURL().endsWith('/picker.html'))?.webContents
      if(wc&&!wc.isLoading()&&await wc.executeJavaScript(condition))return wc.executeJavaScript(code)
      await sleep()
    }
    throw Error(condition)
  }
  const menu=async()=>{
    await js("document.querySelector('.project-toggle').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:60,clientY:200}))")
    await wait("!!by('session-menu')")
  }
  const click=name=>js("[...by('session-menu').querySelectorAll('button')].find(b=>b.textContent.startsWith("+JSON.stringify(name)+")).click()")
  try{
    await wait('ready')
    await js("void openChat(null,1,info.root)")
    await wait('ready&&chat.mode===1')
    await js("by('new-project').click();by('project-source').click()")
    await picker('box.open&&current&&folderOnly&&!loading',"Array.from(entries.children).find(b=>b.dataset.tip==='desktop').click()")
    await picker("!loading&&current.dir.endsWith('desktop')","accept.click()")
    await wait("by('project-name').value==='desktop'&&!by('project-create').disabled")
    await js("by('project-name').value='复用项目';by('project-create').click()")
    const trust="config?.kind==='project'&&confirmation.open"
    await picker(trust,"get('confirm-enter').click()")
    await wait("ready&&chat.folder.endsWith('desktop')")
    await js("input.value='查阅草稿';input.dispatchEvent(new Event('input'))")
    await menu();await click('在编程中打开')
    await picker(trust,"get('confirm-cancel').click()")
    await wait("ready&&chat.mode===1&&info.library.visibility[chat.folder]===1")
    await menu();await click('在编程中打开')
    await picker(trust,"get('confirm-enter').click()")
    await wait("ready&&chat.mode===2&&info.library.visibility[chat.folder]===3")
    assert.ok(await js("info.permission==='ask'&&!input.value&&projectName(chat.folder)==='复用项目'"))
    await js("call('renameProject',{folder:chat.folder,title:'新名称'}).then(refreshLibrary)")
    await menu();await click('项目可见性');await click('仅编程')
    await wait("info.library.visibility[chat.folder]===2")
    await menu();await click('项目可见性');await click('仅查阅')
    await wait("info.library.visibility[chat.folder]===1")
    assert.ok(await js("call('startup').then(s=>s.mode===2&&s.folder===info.root)"))
    await js("by('new').click()")
    await wait("ready&&chat.mode===2&&chat.folder===info.root")
    await js("void openChat(null,1,info.library.folders[1])")
    await wait("ready&&chat.mode===1&&chat.folder!==info.root")
    await menu();await click('项目可见性');await click('仅编程')
    await wait("info.library.visibility[chat.folder]===2&&!document.querySelector('.project-toggle')")
    await js("void openChat(null,2,info.library.folders[1])")
    await wait("ready&&chat.mode===2")
    await menu();await click('在查阅中打开')
    await wait("ready&&chat.mode===1&&projectName(chat.folder)==='新名称'")
    assert.ok(await js("input.value==='查阅草稿'&&info.permission==='read'"))
    console.log('PASS project sharing, trust cancel, mode isolation, visibility, rename, bidirectional open')
    require('electron').app.exit(0)
  }catch(e){console.error(e);require('electron').app.exit(1)}
}
require('../desktop/main.cjs')
