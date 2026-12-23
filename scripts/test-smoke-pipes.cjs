// Disconnect the log reader after Electron has started, before its first warning.
const {spawn}=require('node:child_process')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
if(!process.versions.electron){
  const child=spawn(require('electron'),[__filename,'--smoke'],{
    windowsHide:true,stdio:['ignore','pipe','pipe'],timeout:15000
  })
  let ready=false
  child.stdout.once('data',()=>{
    ready=true
    child.stdout.destroy()
    child.stderr.destroy()
  })
  child.on('close',(code,signal)=>{
    assert.ok(ready,'Electron did not open its log pipes')
    assert.equal(code,0,'Disconnected smoke test failed: '+(signal||code))
    console.log('PASS Electron smoke logging after both readers disconnect')
  })
}else{
  const {app,dialog}=require('electron')
  // A regression should fail the test instead of blocking on a Windows dialog.
  dialog.showErrorBox=()=>app.exit(2)
  app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'pi-test-pipes-')))
  require('../desktop/smoke.cjs')
  app.whenReady().then(()=>{
    const probe=setInterval(()=>{
      // No additional error listeners here: the smoke module must handle it.
      console.warn('smoke warning')
      console.log('smoke result')
      if([process.stdout,process.stderr].every(s=>s.errored?.code==='EPIPE')){
        clearInterval(probe)
        setImmediate(()=>app.exit(0))
      }
    },100)
    process.stdout.write('ready')
  })
}
