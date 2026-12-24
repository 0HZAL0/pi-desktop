// Opt-in Windows integration fixture. Only the new child's PID and random
// window title are eligible. No user application, model or network is used.
const {randomUUID}=require('node:crypto')
const {spawn}=require('node:child_process')
const {setTimeout:delay}=require('node:timers/promises')
const path=require('node:path')
const assert=require('node:assert/strict')
const {startWorker}=require('../desktop/cu/host.cjs')
if(!process.argv.includes('--scratch')||process.platform!=='win32')throw Error('Windows --scratch only')
const title='Pi Motion '+randomUUID()
const script=String.raw`
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$f=New-Object Windows.Forms.Form
$f.Text=$env:PI_MOTION_FIXTURE
$f.Width=620
$f.Height=420
$f.KeyPreview=$true
$f.StartPosition='CenterScreen'
$f.BackColor=[Drawing.Color]::MidnightBlue
$status=New-Object Windows.Forms.Label
$status.AutoSize=$true
$status.Font=[System.Drawing.Font]::new('Segoe UI',16)
$status.ForeColor=[Drawing.Color]::White
$status.Text='READY'
$f.Controls.Add($status)
$f.Add_Paint({
  param($sender,$eventArgs)
  $eventArgs.Graphics.FillRectangle([Drawing.Brushes]::SteelBlue,120,90,340,200)
})
$f.Add_KeyDown({
  param($sender,$eventArgs)
  if($eventArgs.KeyCode -eq [Windows.Forms.Keys]::W -and $eventArgs.Shift){$status.Text='HELD'}
})
$f.Add_KeyUp({
  param($sender,$eventArgs)
  if($eventArgs.KeyCode -eq [Windows.Forms.Keys]::W -and $status.Text -eq 'HELD'){$status.Text='W UP'}
  if($eventArgs.KeyCode -eq [Windows.Forms.Keys]::ShiftKey -and $status.Text -eq 'W UP'){$status.Text='RELEASED'}
})
$f.Add_MouseDown({$status.Text='PRESSED'})
$f.Add_MouseUp({$status.Text='MOUSE UP'})
$f.Add_Shown({$f.Activate()})
[void]$f.ShowDialog()
`
async function main(){
  const child=spawn(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
    {windowsHide:true,stdio:'ignore',env:{...process.env,PI_MOTION_FIXTURE:title}})
  let task
  try{
    const stop=new AbortController()
    const signal=AbortSignal.any([stop.signal,AbortSignal.timeout(60000)])
    task=await startWorker({dir:path.resolve('plugins/computer-use'),execPath:process.execPath,
      scenario:{live:true,full:true,admin:'off'},mode:'confirm',signal,
      onPause:(paused,reason)=>{if(paused)stop.abort(Error(reason||'用户接管，终止实机验证'))}})
    const run=(action,args={})=>task.run({target:'window',action,...args})
    let candidate
    for(let n=0;n<40&&!candidate;n++){
      await delay(200,undefined,{signal})
      candidate=(await run('list')).find(w=>w.pid===child.pid&&w.title===title)
    }
    assert.ok(candidate,'fixture window missing')
    await run('bind',{index:candidate.index})
    await run('window',{operation:'focus'})
    const probe=await run('screen_probe')
    assert.equal(probe.surface.focused,true)
    assert.equal(probe.observation.capture,'visible')
    const pressed=await run('hold_keys',{ref:probe.ref,keys:'Shift+W',durationMs:180})
    assert.ok(pressed.released&&pressed.elapsedMs>=180)
    assert.ok((await run('observe')).items.some(i=>i.name==='RELEASED'))
    const stable=await run('watch_screen',{condition:'stable',intervalMs:150,timeoutMs:4000})
    assert.equal(stable.observation.matched,true)
    const moved=await run('move_pointer',{ref:stable.ref,x:500,y:500,space:'1000',durationMs:80})
    assert.ok(moved.dispatched)
    const relative=await run('move_relative',{ref:moved.ref,dx:8,dy:2,durationMs:120})
    assert.ok(relative.dispatched)
    const dragged=await run('hold_pointer',{ref:relative.ref,x:400,y:500,x2:600,y2:500,space:'1000',durationMs:250})
    assert.equal(dragged.released,true)
    assert.ok((await run('observe')).items.some(i=>i.name==='MOUSE UP'))
    console.log('PASS disposable foreground canvas: capture, stability, key-up and mouse-up')
  }finally{
    await task?.close()
    if(child.exitCode===null)child.kill()
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
