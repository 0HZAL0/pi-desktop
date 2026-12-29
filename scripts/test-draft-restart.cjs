// Share one disposable profile across the three processes, including mode preferences.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const assert=require('node:assert/strict')
const {setTimeout:delay}=require('node:timers/promises')
if(!process.versions.electron){
  const {spawnSync}=require('node:child_process')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-test-restart-'))
  for(const phase of ['save','restore','disabled']){
    const result=spawnSync(require('electron'),[__filename,'--smoke',phase],{
      windowsHide:true,timeout:90000,encoding:'utf8',env:{...process.env,PI_DRAFT_SESSION:dir}
    })
    if(result.error)throw result.error
    const log=result.stdout+result.stderr
    assert.equal(result.status,0,log)
    assert.ok(log.includes('CLOSED '+phase),log)
    console.log('PASS',phase,'normal window close')
  }
}else{
  const {app,BrowserWindow}=require('electron')
  const phase=process.argv.at(-1),dir=process.env.PI_DRAFT_SESSION
  assert.ok(process.argv.includes('--smoke')&&['save','restore','disabled'].includes(phase))
  assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()))
  assert.match(path.basename(dir),/^pi-test-restart-\w{6}$/)
  const setPath=app.setPath.bind(app)
  app.setPath=(key,value)=>setPath(key,key==='userData'?dir:value)
  setPath('sessionData',dir)
  const smoke=require('../desktop/smoke.cjs')
  smoke.check=async win=>{
    const js=s=>win.webContents.executeJavaScript(s)
    async function wait(condition,evaluate=js){
      for(let i=0;i<180;i++){if(await evaluate(condition))return;await delay(60)}
      throw Error(condition)
    }
    try{
      assert.equal(app.getPath('sessionData'),dir)
      assert.equal(app.getPath('userData'),dir)
      await wait("typeof ready!=='undefined'&&ready&&!!model")
      const text='  重新启动后保留\n第二行 😀  '
      const type=(value,evaluate=js)=>evaluate("input.value="+JSON.stringify(value)+";input.dispatchEvent(new Event('input'))")
      const toggle=()=>js("personal.preferences();$('dialog[open] .shortcut-list [role=switch]').click();$('dialog[open] .shortcut-list').closest('dialog').close()")
      assert.equal(await js("input.value"),phase==='restore'?text:'')
      assert.equal(await js('files.length'),0)
      assert.equal(smoke.lastRequest(),undefined)
      if(phase==='save'){
        assert.equal(await js("localStorage.getItem('saveDrafts')"),null)
        await type(text)
        assert.equal(await js("localStorage.getItem('draft.'+personal.key(chat))"),text)
      }else if(phase==='restore'){
        const send=async()=>{
          await js("submit()")
          await wait("ready&&!busy&&!submitting&&article.innerText.includes('Hello Pi')")
          assert.ok(await js("!input.value&&!personal.load(chat)"))
          return js("chat.id")
        }
        const open=(id,evaluate=js)=>evaluate("openChat("+JSON.stringify(id)+")")
        const a=await send()
        await type('会话 A 的草稿')
        await open(null)
        assert.equal(await js('input.value'),'')
        await type('第二条会话')
        const b=await send()
        assert.notEqual(a,b)
        await type('会话 B 的草稿')
        await new Promise(resolve=>{win.webContents.once('did-finish-load',resolve);win.webContents.reload()})
        await wait("typeof ready!=='undefined'&&ready&&!!model")
        await open(a)
        assert.equal(await js('input.value'),'会话 A 的草稿')
        await type('')
        await open(b)
        assert.equal(await js('input.value'),'会话 B 的草稿')
        await send()
        await open(a)
        assert.equal(await js('input.value'),'')
        await open(b)
        assert.equal(await js('input.value'),'')
        await type('旧窗口的内容')
        await js("call('newWindow',chat.id)")
        const other=BrowserWindow.getAllWindows().find(w=>w!==win)
        const second=code=>other.webContents.executeJavaScript(code)
        await wait("typeof ready!=='undefined'&&ready&&input.value==='旧窗口的内容'",second)
        await type('另一窗口刚写的草稿')
        await second("submit()")
        await wait("!busy&&!submitting&&!input.value",second)
        await wait("ready&&article.innerText.includes('旧窗口的内容')")
        assert.equal(await js('input.value'),'另一窗口刚写的草稿')
        await type('')
        const saved="localStorage.getItem('draft.'+personal.key(chat))"
        await toggle()
        await wait("!preferencesUI.restoreFor(chat.mode)",second)
        await open(a,second)
        await type('后台会话草稿',second)
        await open(b,second)
        await type('关闭恢复时的文字',second)
        await toggle()
        await wait("localStorage.getItem('draft.'+"+JSON.stringify(a)+")==='后台会话草稿'")
        await open(a,second)
        assert.equal(await second('input.value'),'后台会话草稿')
        await type('',second)
        await open(b,second)
        assert.equal(await second('input.value'),'关闭恢复时的文字')
        assert.equal(await js(saved),'关闭恢复时的文字')
        await type('',second)

        // Fail only draft writes, leaving Chromium's other storage users intact.
        const failWrites=()=>js(`window.originalSet=Storage.prototype.setItem
          Storage.prototype.setItem=function(k,v){
            if(k.startsWith('draft.'))throw new DOMException('full','QuotaExceededError')
            return originalSet.call(this,k,v)
          };void 0`)
        for(const newer of [null,'其他窗口后来写的内容']){
          await type('已保存的前缀')
          await failWrites()
          try{
            await type('已保存的前缀和新内容')
            assert.equal(await js(saved),'已保存的前缀')
            await js("void personal.confirmClose()")
            await wait("confirmation.open&&by('confirm-path').textContent.includes('文字草稿')")
            await js("by('confirm-cancel').click()")
            await wait("!confirmation.open&&input.value==='已保存的前缀和新内容'")
            if(newer){
              await wait('ready&&!opening',second)
              await type(newer,second)
              await wait(saved+"==="+JSON.stringify(newer))
            }
            await js('submit()')
            await wait("ready&&!busy&&!submitting&&!input.value")
            assert.equal(await js(saved),newer)
          }finally{await js('Storage.prototype.setItem=window.originalSet;delete window.originalSet')}
        }

        await type('slow')
        await js('submit()')
        await wait("busy&&!submitting&&stream.includes('Hello')")
        await type('放进队列')
        await js("by('queue').click()")
        await wait("!!$('.queue-dialog[open] .primary')")
        await wait("ready&&!opening",second)
        await type('另一窗口刚写的草稿',second)
        await wait(saved+"==='另一窗口刚写的草稿'")
        await js("$('.queue-dialog[open] .primary').click()")
        await wait("!input.value&&!!$('.queue-dialog[open] .task-row')")
        assert.equal(await js(saved),'另一窗口刚写的草稿')
        // Close before abort triggers a history reload in the second window.
        await wait('ready&&!opening&&!submitting',second)
        const closed=new Promise(resolve=>other.once('closed',resolve))
        other.close()
        await Promise.race([closed,delay(5000).then(()=>{throw Error('Second window failed to close')})])
        await js("$('.queue-dialog[open]').close();call('abort')")
        await wait('!busy&&!opening')
        await open(a)
        await open(b)
        assert.equal(await js('input.value'),'另一窗口刚写的草稿')
        await type('')
        await open(null)
        await type('只在当前窗口保留')
        await toggle()
        await wait('!preferencesUI.restoreFor(chat.mode)')
        assert.deepEqual(await js("Object.keys(localStorage).filter(k=>k.startsWith('draft.'))"),[])
        await open(a)
        await open(null)
        assert.equal(await js('input.value'),'只在当前窗口保留')
      }else{
        assert.equal(await js('preferencesUI.restoreFor(chat.mode)'),false)
        await js("addFiles([new File(['仅当前窗口'],'local.txt')]).then(()=>true)")
        assert.equal(await js("files[0].body"),'仅当前窗口')
      }
      await delay(700)
      win.once('closed',()=>console.log('CLOSED '+phase))
      win.close()
      if(phase==='save')return
      if(phase==='restore'){
        await wait("confirmation.open&&by('confirm-path').textContent.includes('文字草稿')")
        await js("by('confirm-cancel').click()")
        await wait("!confirmation.open&&input.value==='只在当前窗口保留'")
        await delay(350)
        win.close()
        await wait("confirmation.open")
        await js("by('confirm-enter').click()")
        return
      }
      await wait("confirmation.open")
      assert.equal(await js("by('confirm-path').textContent"),'1 个待发附件')
      await js("by('confirm-enter').click()")
    }catch(e){console.error(e);app.exit(1)}
  }
  require('../desktop/main.cjs')
}
