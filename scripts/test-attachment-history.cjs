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
        await js("attachmentUI.add([new File(['SECOND'],'second.txt')]).then(()=>true)")
        await js("call('attachmentHistory',{op:'saveCopy',id:chat.id,name:'another.txt',bytes:new TextEncoder().encode('ANOTHER')})")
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
      const rows=".att-panel[open] .att-recent"
      const count=n=>wait("document.querySelectorAll('"+rows+"').length==="+n)
      const action=title=>js("[...document.querySelectorAll('.att-panel[open] footer button')].find(b=>b.textContent==="+JSON.stringify(title)+").click()")
      const select=expr=>js("for(const row of document.querySelectorAll('"+rows+"'))if("+expr+")row.querySelector('input').click()")
      await count(4)
      await select("row.textContent.includes('本机原件副本')")
      await action('清理副本')
      await action('取消')
      await count(4)
      await action('清理副本')
      await action('确认清理')
      await count(2)
      assert.deepEqual(await js("call('attachmentHistory',{op:'copies',id:chat.id})"),[])
      await select("row.textContent.includes('second.txt')")
      await action('隐藏记录')
      await count(1)
      const toggle=()=>js("document.querySelectorAll('.att-panel[open] > .att-row input[type=checkbox]')[1].click()")
      await toggle()
      await count(1)
      await select("row.textContent.includes('second.txt')")
      await action('取消隐藏')
      await count(0)
      await toggle()
      await count(2)
      await js("[...document.querySelectorAll('.att-recent button')].find(b=>b.textContent==='keep.txt').click()")
      await wait("document.querySelector('.att-snapshot')?.textContent==='SELECTED'")
      await action('返回')
      await select('true')
      // Neither file may reach the draft if their combined size fails the preflight.
      await js("window.limitBeforeTest=info.attachmentLimit.bytes;info.attachmentLimit.bytes=9")
      await action('加入草稿')
      await wait("document.querySelector('.att-panel[open] .att-error').textContent.includes('上限')")
      assert.equal(await js("files.length"),0)
      await js("info.attachmentLimit.bytes=window.limitBeforeTest")
      await action('加入草稿')
      await wait("files.length===2&&files.every(f=>!f.pending)")
      assert.deepEqual(await js("files.map(f=>f.body).sort()"),['SECOND','SELECTED'])
      assert.ok(await js("files.every(f=>f.private&&f.editable)&&!chat.title&&!busy&&!input.value"))
      console.log('PASS batch cleanup, reversible hiding and multiple draft attachments')
      console.log('PASS restore verified sent content, private exclusion, preview and draft only')
      app.exit(0)
    }catch(e){console.error(e);app.exit(1)}
  }
  require('../desktop/main.cjs')
}
