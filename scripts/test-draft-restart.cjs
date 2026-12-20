// Only Chromium's temporary session storage persists between the three smoke processes.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const assert=require('node:assert/strict')
const {setTimeout:delay}=require('node:timers/promises')
if(!process.versions.electron){
  const {spawnSync}=require('node:child_process')
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-test-restart-'))
  for(const phase of ['discard','save','restore']){
    const result=spawnSync(require('electron'),[__filename,'--smoke',phase],{
      windowsHide:true,timeout:60000,encoding:'utf8',env:{...process.env,PI_DRAFT_SESSION:dir}
    })
    if(result.error)throw result.error
    const log=result.stdout+result.stderr
    assert.equal(result.status,0,log)
    assert.ok(log.includes('CLOSED '+phase),log)
    console.log('PASS',phase,'normal window close')
  }
}else{
  const {app}=require('electron')
  const phase=process.argv.at(-1),dir=process.env.PI_DRAFT_SESSION
  assert.ok(process.argv.includes('--smoke')&&['discard','save','restore'].includes(phase))
  assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()))
  assert.match(path.basename(dir),/^pi-test-restart-\w{6}$/)
  app.setPath('sessionData',dir)
  const smoke=require('../desktop/smoke.cjs')
  smoke.check=async win=>{
    const js=s=>win.webContents.executeJavaScript(s)
    async function wait(condition){
      for(let i=0;i<180;i++){if(await js(condition))return;await delay(60)}
      throw Error(condition)
    }
    try{
      assert.equal(app.getPath('sessionData'),dir)
      assert.match(path.basename(app.getPath('userData')),/^pi-test-/)
      await wait("typeof ready!=='undefined'&&ready&&!!model")
      assert.equal(await js("input.value"),phase==='restore'?'重新启动后保留':'')
      assert.equal(await js('files.length'),0)
      assert.equal(smoke.lastRequest(),undefined)
      if(phase==='discard'){
        await js("input.value='放弃这份文字';input.dispatchEvent(new Event('input'))")
      }else if(phase==='save'){
        await js("localStorage.setItem('saveDrafts','1');input.value='重新启动后保留';input.dispatchEvent(new Event('input'));addFiles([new File(['仅当前窗口'],'local.txt')]).then(()=>true)")
        assert.equal(await js("files[0].body"),'仅当前窗口')
      }
      win.once('closed',()=>console.log('CLOSED '+phase))
      win.close()
      if(phase==='restore')return
      await wait("confirmation.open")
      assert.equal(await js("by('confirm-path').textContent"),phase==='discard'?'1 份未保存的文字草稿':'1 个待发附件')
      await js("by('confirm-enter').click()")
    }catch(e){console.error(e);app.exit(1)}
  }
  require('../desktop/main.cjs')
}
