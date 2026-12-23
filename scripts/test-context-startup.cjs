// Force a real parser stall after ui.js while main-process IPC is available.
const {app,session}=require('electron')
const path=require('node:path'),assert=require('node:assert/strict')
const {setTimeout:delay}=require('node:timers/promises')
assert.ok(process.argv.includes('--smoke'))
const prior=process.argv.includes('--baseline')
const dir=prior?path.resolve('dist/windows-2.0.3-h/work/nsis/resources/app/desktop'):path.resolve('desktop')
const smoke=require(path.join(dir,'smoke.cjs')),setup=smoke.setup
let delayed=0
smoke.setup=async root=>{
  assert.match(path.basename(root),/^pi-test-/)
  await setup(root)
  session.defaultSession.webRequest.onBeforeRequest((details,callback)=>{
    if(!details.url.endsWith('/desktop/studio.js'))return callback({})
    delayed++
    setTimeout(()=>callback({}),2500)
  })
}
smoke.check=async win=>{
  try{
    assert.equal(delayed,1)
    for(let n=0;n<200;n++){
      const result=await win.webContents.executeJavaScript("({ready:!!ready&&!opening&&!!chat?.id,menu:typeof slashMenu==='object',error:document.body.innerText.includes('slashMenu is not defined')})")
      if(result.error)throw Error('slashMenu is not defined during startup')
      if(result.ready&&result.menu){
        console.log('PASS delayed studio.js, menu available and initial session ready')
        return app.exit(0)
      }
      await delay(60)
    }
    throw Error('Initial session did not open')
  }catch(error){console.error(error);app.exit(1)}
}
require(path.join(dir,'main.cjs'))
