// Real dialog close events are queued, even when transitions are disabled.
const assert=require('node:assert/strict'),{app}=require('electron')
if(!process.argv.includes('--smoke'))throw Error('isolated test only')
const smoke=require('../desktop/smoke.cjs')
smoke.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  try{
    for(let i=0;i<180&&!await js('typeof ready!=="undefined"&&ready');i++)await new Promise(r=>setTimeout(r,50))
    await js('settings();manageProviders()')
    const result=await js(`(async()=>{
      const saves=[]
      const leave=guardChanges(modal,by('list'),()=>true,()=>saves.push('saved'),'测试草稿')
      leave(()=>{})
      const closed=()=>new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('dialog close event missing')),3000)
        by('unsaved').addEventListener('close',()=>{clearTimeout(timer);resolve()},{once:true})
      })
      const returned=closed()
      by('unsaved').close('return')
      leave(()=>{})
      await returned
      const active=by('unsaved').open
      const saved=closed()
      by('unsaved').close('save')
      await saved
      return {active,saves}
    })()`)
    assert.deepEqual(result,{active:true,saves:['saved']})
    console.log('PASS rapid return, immediate reopen and save exactly once')
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
