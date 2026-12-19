// Local fixtures only. Use the same client, with a disposable userData directory.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {app}=require('electron'),{randomUUID}=require('node:crypto')
assert.ok(process.argv.includes('--smoke'))
const smoke=require('../desktop/smoke.cjs')
const version=require('../package.json').version
const target=path.resolve('docs/screenshots')
const usage=require('../desktop/usage.cjs'),open=usage.openUsage
usage.openUsage=(dir,library,...rest)=>{
  assert.match(path.basename(dir),/^pi-test-/)
  const titles=['本周工作计划','整理阅读笔记','为桌面应用设计快捷键','比较两份调研提纲','检查项目中的待办事项']
  library.chats=titles.map((title,i)=>({id:randomUUID(),mode:0,assistantId:'',title,folder:process.cwd(),...(i===0?{pinnedAt:Date.now()}:{})}))
  return open(dir,library,...rest)
}
smoke.check=async win=>{
  try{
    const wc=win.webContents,js=s=>wc.executeJavaScript(s),sleep=ms=>new Promise(ok=>setTimeout(ok,ms))
    for(let i=0;i<150&&!await js("typeof ready!=='undefined'&&ready&&model?.provider==='fixture'");i++)await sleep(100)
    assert.ok(await js("ready&&model.provider==='fixture'&&!chat.title"))
    wc.sendInputEvent({type:'mouseMove',x:870,y:90})
    for(const dark of [false,true]){
      await js("theme("+dark+");showAccount({name:'Alex'});model.name='GPT-5.4';showModel();input.blur();void 0")
      await sleep(650)
      assert.ok(await js("document.body.classList.contains('dark')==="+dark+"&&document.body.innerText.includes('Alex')&&!document.querySelector('dialog[open],:popover-open')"))
      const image=await wc.capturePage()
      const dest=path.join(target,'home-v'+version+'-'+(dark?'dark':'light')+'.png')
      fs.writeFileSync(dest,image.toPNG())
      console.log('PASS',path.basename(dest),image.getSize())
    }
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
