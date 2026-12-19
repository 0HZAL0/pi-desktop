const {app}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
if(!process.argv.includes('--smoke'))throw Error('Requires --smoke')
const smoke=require('../desktop/smoke.cjs')
const startup=smoke.setup
smoke.setup=async dir=>{
  assert.match(dir,/pi-test-/)
  await startup(dir)
  fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify({compaction:{enabled:true,keepRecentTokens:64,reserveTokens:4096}}))
}
smoke.check=async win=>{
  const js=s=>win.webContents.executeJavaScript(s)
  const wait=async s=>{for(let i=0;i<200;i++){if(await js(s))return;await new Promise(r=>setTimeout(r,100))}throw Error('timeout '+s)}
  try{
    await wait("typeof ready!=='undefined'&&ready&&model?.provider==='fixture'")
    for(let i=1;i<=4;i++){
      await js("input.value='记录 "+i+" · '+'详细说明'.repeat(200);submit()")
      await wait("!busy&&!submitting&&document.querySelectorAll('.answer').length>="+i)
    }
    const data=await js("call('compress',{id:chat.id,focus:'保留四次记录'})")
    console.log('history',data.messages.map(t=>t.role))
    assert.equal(data.messages.filter(m=>m.role==='user').length,4)
    assert.ok(data.messages.some(m=>m.role==='compaction'))
    const stats=await js("call('contextStats',chat.id)")
    console.log('after compact',stats.contextUsage,'rows',stats.rows.length)
    assert.ok(stats.rows.length>=4)
    app.exit(0)
  }catch(e){console.error(e);app.exit(1)}
}
require('../desktop/main.cjs')
