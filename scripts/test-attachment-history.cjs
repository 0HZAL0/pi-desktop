// Two independent Electron processes, one disposable profile and a loopback model.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const assert=require('node:assert/strict')
const {setTimeout:delay}=require('node:timers/promises')
if(!process.versions.electron){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-test-prefs-'))
  for(const phase of ['save','restore']){
    const result=require('node:child_process').spawnSync(require('electron'),[__filename,'--smoke',phase],{
      timeout:120000,windowsHide:true,encoding:'utf8',env:{...process.env,PI_TEST_RECENT:dir}
    })
    if(result.error)throw result.error
    console.log(result.stdout)
    assert.equal(result.status,0,result.stderr)
    assert.ok(result.stdout.includes('PASS '+phase))
  }
}else{
  const {app}=require('electron')
  const phase=process.argv.at(-1),dir=process.env.PI_TEST_RECENT
  assert.ok(process.argv.includes('--smoke')&&['save','restore'].includes(phase))
  assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()))
  assert.match(path.basename(dir),/^pi-test-prefs-\w{6}$/)
  const setPath=app.setPath.bind(app)
  app.setPath=(key,value)=>setPath(key,key==='userData'?dir:value)
  require('../desktop/smoke.cjs').check=async win=>{
    const js=s=>win.webContents.executeJavaScript(s)
    async function wait(s){
      for(let i=0;i<350;i++){if(await js(s))return;await new Promise(r=>setTimeout(r,70))}
      throw Error(s+' '+await js("document.body.innerText.slice(-350)"))
    }
    try{
      await wait('ready&&!!model')
      if(phase==='save'){
        await js("attachmentUI.add([new File(['SELECTED'],'keep.txt'),new File(['NOT_SHARED'],'local.txt')]).then(()=>{files[1].sessionOnly=true})")
        await js("void attachmentUI.preview(files[0])")
        await wait("!!document.querySelector('.attachment-preview[open] button[data-whole-file]')")
        await js("document.querySelector('.attachment-preview[open] button[data-whole-file]').click()")
        await wait("document.querySelector('.attachment-preview[open]').innerText.includes('已另存')")
        await js("document.querySelector('.attachment-preview[open]').close()")
        await js("input.value='历史附件复用';void submit()")
        await wait('!busy&&!submitting&&chat.title&&files.length===0')
        console.log('PASS save attachment history and encrypted copy')
        return app.exit(0)
      }
      await js("void openChat(null,0,info.root)")
      await wait("ready&&!opening&&!chat.title")
      await js("by('add').click();by('attachment-recent').click()")
      await wait("document.querySelector('.att-panel[open]')?.innerText.includes('keep.txt')")
      assert.ok(!await js("document.querySelector('.att-panel[open]').innerText.includes('local.txt')"))
      await wait("document.querySelectorAll('.att-panel[open] .att-body .att-row').length===2")
      await js("document.querySelector('.att-panel[open] .att-body button').click()")
      await wait("document.querySelector('.att-snapshot')?.textContent==='SELECTED'")
      await js("document.querySelector('.att-panel[open] footer button').click()")
      await js("const remove=document.querySelector('.att-panel[open] .att-body .att-row button:last-child');remove.click();remove.click()")
      await wait("document.querySelectorAll('.att-panel[open] .att-body .att-row').length===1&&!document.querySelector('.att-panel[open]').innerText.includes('本机原件副本')")
      await js("document.querySelector('.att-panel[open] .att-body button').click()")
      await wait("document.querySelector('.att-snapshot')?.textContent==='SELECTED'")
      await js("document.querySelector('.att-panel[open] footer .primary').click()")
      await wait("files[0]?.body==='SELECTED'&&!files[0].pending")
      assert.ok(await js("files.length===1&&!chat.title&&!busy&&!input.value"))
      console.log('PASS restore verified sent content, private exclusion, preview and draft only')
      app.exit(0)
    }catch(e){console.error(e);app.exit(1)}
  }
  require('../desktop/main.cjs')
}
