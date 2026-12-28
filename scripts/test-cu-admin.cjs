// Explicit interactive test. Both Windows elevation prompts and CU's own
// per-window consent dialog must be handled by the user. No model or network.
const fs=require('node:fs')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const {execFileSync}=require('node:child_process')
const {setTimeout:delay}=require('node:timers/promises')
const assert=require('node:assert/strict')
const {env}=require('./cu-office-real.cjs')
const {startWorker}=require('../desktop/cu/host.cjs')
const admin=require('../desktop/cu/admin.cjs')
if(!admin.available()||!process.argv.includes('--scratch')||!process.argv.includes('--uac'))
  throw Error('Requires Windows x64, build:cu-admin, --scratch and --uac')
const title='Pi CU Admin Test '+randomUUID().slice(0,8)
const code=`using System;
using System.Windows.Forms;
class PiCuTestWindow {
  [STAThread] static void Main(){
    Application.EnableVisualStyles();
    var f=new Form {Text="${title}",Width=440,Height=230,StartPosition=FormStartPosition.CenterScreen};
    var label=new Label {Text="Ready",Top=36,Left=40,AutoSize=true};
    var button=new Button {Text="Check fixture",Top=85,Left=40,Width=220,Height=40};
    var close=new Timer {Interval=180000};
    close.Tick+=delegate { f.Close(); };
    button.Click+=delegate {
      label.Text="Verified";
      button.Enabled=false;
      close.Interval=12000;
    };
    f.Controls.AddRange(new Control[]{label,button});
    close.Start();
    Application.Run(f);
    close.Dispose();
  }
}`
async function main(){
  const dir=fs.mkdtempSync(path.resolve('dist/cu-admin-fixture-'))
  const file=path.join(dir,'PiCuTestWindow.cs'),exe=path.join(dir,'PiCuTestWindow.exe')
  const root=env.SystemRoot
  let pid
  try{
    fs.writeFileSync(file,code,{flag:'wx'})
    execFileSync(path.join(root,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),
      ['/nologo','/target:winexe','/platform:x64','/reference:System.Windows.Forms.dll',
        '/reference:System.Drawing.dll','/out:'+exe,file],{windowsHide:true,env,stdio:'inherit'})
    console.log('Fixture:',exe,title)
    const shell=path.join(root,'System32/WindowsPowerShell/v1.0/powershell.exe')
    const launch="$ErrorActionPreference='Stop'; (Start-Process -FilePath $env:CU_TEST_APP -Verb RunAs -WindowStyle Normal -PassThru).Id"
    pid=Number(execFileSync(shell,['-NoProfile','-NonInteractive','-Command',launch],
      {env:{...env,CU_TEST_APP:exe},cwd:dir,windowsHide:true,encoding:'utf8',timeout:120000}).trim())
    assert.ok(Number.isSafeInteger(pid)&&pid>0)
    console.log('Fixture PID',pid)
    for(const policy of ['off','turn']){
      const stop=new AbortController()
      const signal=AbortSignal.any([stop.signal,AbortSignal.timeout(155000)])
      const worker=await startWorker({dir:path.resolve('plugins/computer-use'),execPath:process.execPath,
        scenario:{live:true,full:true,admin:policy,minutes:5},mode:'confirm',signal,
        onPause:(active,reason)=>{if(active)stop.abort(Error(reason))},onStatus:message=>console.log(message)})
      try{
        const run=(action,param={})=>worker.run({target:'window',action,...param})
        let row
        for(let i=0;i<40&&!row;i++){
          await delay(200,undefined,{signal})
          row=(await run('list')).find(w=>w.pid===pid&&w.title===title)
        }
        assert.ok(row,'missing elevated test window')
        const bind=()=>run('bind',{index:row.index})
        if(policy==='off'){
          await assert.rejects(bind(),/检测到管理员窗口/)
          console.log('PASS elevated window detected and refused by disabled policy')
          continue
        }
        const view=await bind()
        assert.equal(view.privilege,'administrator')
        assert.equal(view.activeTitle,title)
        // Let the consent dialog close. A focus change may invalidate the first set of refs.
        await delay(1500,undefined,{signal})
        const fresh=await run('observe')
        assert.equal(fresh.activeTitle,title)
        assert.equal(fresh.privilege,'administrator')
        const button=fresh.items.find(item=>item.name==='Check fixture'&&item.actions.includes('click'))
        assert.ok(button?.ref)
        const receipt=await run('click',{ref:button.ref})
        console.log('Fixture click',JSON.stringify({transition:receipt.transition,dispatched:receipt.dispatched,
          uncertain:receipt.uncertain,error:receipt.error}))
        assert.notEqual(receipt.dispatched,false)
        // Poll only reads. Never replay a click whose delivery is uncertain.
        let verified=false
        for(let n=0;n<8&&!verified;n++){
          await delay(300,undefined,{signal})
          const result=await run('observe')
          assert.equal(result.activeTitle,title)
          verified=result.items.some(item=>item.name==='Verified')
        }
        assert.ok(verified,'Fixture did not acknowledge the click')
        console.log('PASS interactive UAC, window-specific CU consent, real admin click and readback')
      }finally{await worker.close()}
    }
  }finally{
    fs.unlinkSync(file)
    if(fs.existsSync(exe)){
      for(let n=0;n<80;n++){
        try{fs.unlinkSync(exe);break}catch(e){if(!['EPERM','EBUSY','EACCES'].includes(e.code))throw e}
        await delay(200)
      }
    }
    if(!fs.existsSync(exe))fs.rmdirSync(dir)
    else console.log('Fixture will close on its own. Clean up after exit:',exe)
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1})
