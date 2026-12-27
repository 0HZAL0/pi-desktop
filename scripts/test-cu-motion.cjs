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
$ProgressPreference='SilentlyContinue'
$ErrorActionPreference='Stop'
[Console]::WriteLine([Diagnostics.Process]::GetCurrentProcess().StartTime.ToFileTimeUtc().ToString())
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
$b=New-Object Windows.Forms.Button
$b.Text='Details'
$b.Location=[Drawing.Point]::new(20,310)
$b.Add_Click({
  $dialog=New-Object Windows.Forms.Form
  $dialog.Text='Fixture details'
  $label=New-Object Windows.Forms.Label
  $label.Text='Temporary info'
  $dialog.Controls.Add($label)
  $dialog.Add_MouseUp({$label.Text='Clicked'})
  $timer=New-Object Windows.Forms.Timer
  $timer.Interval=if($env:PI_TEST_REVIEW -eq '1'){15000}else{2400}
  $timer.Add_Tick({$timer.Stop();$dialog.Close()})
  $timer.Start()
  try{[void]$dialog.ShowDialog($f)}finally{$timer.Dispose();$dialog.Dispose()}
})
$f.Controls.Add($b)
$f.Add_Paint({
  param($sender,$eventArgs)
  $eventArgs.Graphics.FillRectangle([Drawing.Brushes]::SteelBlue,120,90,340,200)
})
$f.Add_KeyDown({
  param($sender,$eventArgs)
  if($eventArgs.KeyCode -eq [Windows.Forms.Keys]::W -and $eventArgs.Shift){
    $status.Text='HELD'
    [Console]::WriteLine('HELD')
  }
})
$f.Add_KeyUp({
  param($sender,$eventArgs)
  if($eventArgs.KeyCode -eq [Windows.Forms.Keys]::F2){$b.PerformClick()}
  if($eventArgs.KeyCode -eq [Windows.Forms.Keys]::W -and $status.Text -eq 'HELD'){$status.Text='W UP'}
  if($eventArgs.KeyCode -eq [Windows.Forms.Keys]::ShiftKey -and $status.Text -eq 'W UP'){$status.Text='RELEASED'}
})
$f.Add_MouseDown({$status.Text='PRESSED'})
$f.Add_MouseUp({$status.Text='MOUSE UP'})
$f.Add_Shown({$f.Show();$f.Activate()})
[void]$f.ShowDialog()
`
async function main(){
  const child=spawn(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],
    {windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,PI_MOTION_FIXTURE:title,PI_TEST_REVIEW:process.argv.includes('--review')?'1':'0'}})
  child.stderr.setEncoding('utf8').on('data',s=>console.error('Fixture diagnostic:',s.slice(0,500)))
  let task,interrupt=false,paused=false,birth
  require('node:readline').createInterface({input:child.stdout}).on('line',line=>{
    if(/^\d+$/.test(line))birth=line
    if(interrupt&&line==='HELD')task.pause()
  })
  try{
    const stop=new AbortController()
    const signal=AbortSignal.any([stop.signal,AbortSignal.timeout(60000)])
    task=await startWorker({dir:path.resolve('plugins/computer-use'),execPath:process.execPath,
      scenario:{live:true,full:true,admin:'off'},mode:'confirm',signal,
      onPause:(active,reason)=>{
        if(!active)return
        if(interrupt&&reason==='已手动暂停'){paused=true;task.resume()}
        else stop.abort(Error(reason||'用户接管，终止实机验证'))
      }})
    const run=(action,args={})=>task.run({target:'window',action,...args})
    let candidate
    for(let n=0;n<40&&!candidate;n++){
      await delay(200,undefined,{signal})
      candidate=(await run('list')).find(w=>w.pid===child.pid&&w.title===title)
    }
    assert.ok(candidate,'fixture window missing')
    const bound=await run('bind',{index:candidate.index})
    assert.equal(bound.privilege,'standard')
    if(process.argv.includes('--review')){
      const session=require('../desktop/cu/chat.cjs').createSession({
        level:'full',model:{id:'fixture',input:['image']},valid:()=>!signal.aborted,
        open:async()=>'',begin:()=>new AbortController(),end(){}
      },{
        start:async()=>({signal,close:async()=>{},run:async input=>{
          const result=await task.run(input)
          return input.action==='list'?result.filter(w=>w.pid===child.pid&&w.title===title):result
        }}),
        pick:async(_,__,data)=>data.windows[0],show:async()=>()=>{},
        confirm:async()=>assert.fail('Unexpected review prompt')
      })
      try{
        await session.run({action:'select'})
        const opened=JSON.parse(await session.run({action:'hotkey',keys:'F2'}))
        assert.ok(opened.popup&&opened.transition==='popup',JSON.stringify(opened))
        const shot=JSON.parse((await session.run({action:'screenshot'})).text)
        const click=await session.run({action:'click_at',ref:shot.ref,x:500,y:500,space:'1000'})
        const receipt=JSON.parse(click.text||click)
        assert.equal(receipt.dispatched,true)
        if(receipt.uncertain)assert.match(receipt.hint,/不要重放/)
        const result=JSON.parse(await session.run({action:'observe'}))
        assert.ok(result.items.some(i=>i.name==='Clicked'),JSON.stringify(result))
        assert.equal(session.checkpoint().pending,undefined)
        console.log('PASS live hotkey -> popup -> screenshot -> click_at without review prompt')
      }finally{session.stop()}
      return
    }
    if(process.argv.includes('--admin-check')){
      const admin=require('../desktop/cu/admin.cjs')
      assert.ok(admin.available(),'请先编译管理员辅助程序')
      assert.ok(birth)
      await assert.rejects(admin.connect({pid:child.pid,windowId:candidate.handle,birth},
        'Local\\PiCU-'+randomUUID(),signal,5),/管理员授权未完成/)
      console.log('PASS admin helper rejects ordinary window before UAC')
    }
    const button=bound.items.find(i=>i.name==='Details'&&i.actions.includes('click'))
    assert.ok(button?.ref,'missing dialog trigger')
    const opened=await run('click',{ref:button.ref})
    assert.ok(opened.popup&&opened.transition==='popup')
    await delay(2600,undefined,{signal})
    const back=await run('observe')
    assert.ok(!back.popup&&back.transition==='returned')
    console.log('PASS standard privilege, popup and return to owner')
    const displays=await run('displays')
    const before=await run('window',{operation:'info'})
    assert.ok(displays.displays.some(s=>s.display===before.layout.display))
    const second=displays.displays.find(s=>s.display!==before.layout.display)
    if(second){
      console.log('BEFORE',JSON.stringify(before.layout))
      for(const display of [second.display,before.layout.display]){
        const placed=await run('window',{operation:'move',display})
        console.log('MOVE',display,JSON.stringify(placed.layout),placed.error)
        assert.equal(placed.layout?.display,display,placed.error)
        assert.equal(placed.layout.verified,true)
      }
      console.log('PASS move to second monitor and back')
    }
    assert.ok((await run('window',{operation:'minimize'})).layout.minimized)
    assert.equal((await run('window',{operation:'restore'})).layout.minimized,false)
    await run('window',{operation:'focus'})
    const {waitFor,executeBatch,validateBatch}=require('../desktop/cu/sequence.cjs')
    const steps=[{action:'window',operation:'info'},{action:'wait',condition:'stable',timeoutMs:5000}]
    validateBatch(steps,10)
    const batch=await executeBatch(steps,async step=>JSON.stringify(step.action==='wait'?
      await waitFor(step,query=>run('observe',{query}),signal):await run(step.action,step)),()=>{},()=>false)
    assert.equal(batch.completed.length,2,batch.reason)
    console.log('PASS display enumeration, minimize/restore, batch and stable wait',displays.displays.length)
    const probe=await run('screen_probe')
    assert.equal(probe.surface.focused,true)
    assert.equal(probe.observation.capture,'visible')
    const {words}=await require('../desktop/cu/perception.cjs').localWords(probe.image,probe,signal)
    if(process.argv.includes('--diagnose')&&process.env.PI_TEST_OUTPUT){
      console.log('OCR',words.map(w=>w.text).join(' '))
      require('node:fs').writeFileSync(path.join(process.env.PI_TEST_OUTPUT,'motion.png'),Buffer.from(probe.image,'base64'))
    }
    // Windows OCR may split the English label into several adjacent boxes.
    const label=words.filter(w=>w.cy>probe.height*.07&&w.cy<probe.height*.22&&w.cx<probe.width*.25)
    assert.equal(label.sort((a,b)=>a.cx-b.cx).map(w=>w.text).join('').replace(/\s/g,'').toUpperCase(),'READY')
    const same=await run('screenshot',{incremental:true})
    assert.equal(same.delta?.baseRef,probe.ref)
    console.log('PASS local OCR and incremental screenshot')
    const pressed=await run('hold_keys',{ref:same.ref,keys:'Shift+W',durationMs:180})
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
    const final=await run('screenshot')
    interrupt=true
    const interrupted=await run('hold_keys',{ref:final.ref,keys:'Shift+W',durationMs:3000})
    assert.ok(paused&&interrupted.uncertain&&interrupted.transition==='resumed')
    assert.ok((await run('observe')).items.some(i=>i.name==='RELEASED'))
    console.log('PASS simulated pause during native hold, release and re-observe without replay')
  }finally{
    await task?.close()
    if(child.exitCode===null)child.kill()
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
