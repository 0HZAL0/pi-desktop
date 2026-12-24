// Simulate loss of the COM helper, on its own empty test workbook only.
const {spawn}=require('node:child_process')
const path=require('node:path'),assert=require('node:assert/strict')
const {createInterface}=require('node:readline')
const {setTimeout:wait}=require('node:timers/promises')
const {once}=require('node:events')
const install=require('./cu-test-store.cjs')
if(!process.argv.includes('--scratch'))throw Error('Requires --scratch')
async function test(){
  const installed=await install()
  const env=Object.fromEntries(['SystemRoot','TEMP','TMP','PATH','USERPROFILE','LOCALAPPDATA','APPDATA','ProgramFiles','ProgramFiles(x86)']
    .filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
  try{
    const exe=path.join(env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe')
    const ps=spawn(exe,['-NoProfile','-NonInteractive','-File',path.join(installed.dir,'excel-fixture.ps1'),'-Table'],
      {env,windowsHide:true,timeout:35000})
    ps.stderr.pipe(process.stderr)
    const done=once(ps,'exit')
    ps.stdin.on('error',()=>{})
    try{
      const lines=createInterface({input:ps.stdout})[Symbol.asyncIterator]()
      const row=JSON.parse((await lines.next()).value)
      assert.match(row.caption,/PiCU-[a-f0-9]{32}/)
      assert.deepEqual(row.values,['','','',''])
      assert.ok(Number.isSafeInteger(row.pid)&&row.pid>0)
      process.kill(row.pid,0)
      ps.kill()
      await done
      for(let n=0;n<80;n++){
        try{process.kill(row.pid,0)}catch(e){
          if(e.code!=='ESRCH')throw e
          console.log('PASS private Excel closed on helper crash',installed.version,installed.digest)
          return
        }
        await wait(100)
      }
      assert.fail('Private workbook still running')
    }finally{ps.stdin.end();await done}
  }finally{await installed.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
