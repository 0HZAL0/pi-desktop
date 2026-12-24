// Only the disposable WinForms child can be selected. No external provider.
const {spawn}=require('node:child_process')
const path=require('node:path')
const {setTimeout:wait}=require('node:timers/promises')
const assert=require('node:assert/strict')
const {startWorker}=require('../desktop/cu/host.cjs')
if(!process.argv.includes('--scratch'))throw Error('Requires --scratch')
const form=String.raw`
Add-Type -AssemblyName System.Windows.Forms
$f=New-Object Windows.Forms.Form
$f.Text='Pi CU fixture'
$t=New-Object Windows.Forms.TextBox
$t.AccessibleName='Message'
$t.Width=220
$b=New-Object Windows.Forms.Button
$b.Top=40
$b.Text='Apply'
$b.Add_Click({$t.Text='Applied '+$t.Text})
$p=New-Object Windows.Forms.TextBox
$p.Top=100
$p.UseSystemPasswordChar=$true
$p.Text='private-test-content'
$f.Controls.AddRange(@($t,$b,$p))
$f.Add_Shown({$f.Show();$f.Activate()})
[void]$f.ShowDialog()
`
async function main(){
  const child=spawn(path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
    ['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(form,'utf16le').toString('base64')],{windowsHide:true})
  child.stderr.resume()
  let task
  try{
    task=await startWorker({dir:path.resolve('plugins/computer-use'),execPath:process.execPath,scenario:{live:true},mode:'confirm',signal:AbortSignal.timeout(45000)})
    const run=(action,params)=>task.run({action,target:'window',...params})
    let choice
    for(let i=0;i<40&&!choice;i++){
      await wait(200)
      const owned=(await run('list')).filter(w=>w.pid===child.pid)
      choice=owned.find(w=>w.title==='Pi CU fixture')
    }
    assert.ok(choice,'Dedicated window not found')
    const first=await run('bind',{index:choice.index})
    assert.ok(!JSON.stringify(first).includes('private-test-content'))
    const edit=first.items.find(i=>i.role==='Edit'&&i.actions.includes('fill'))
    assert.ok(edit,JSON.stringify(first))
    const filled=await run('fill',{ref:edit.ref,text:'中文 123'})
    assert.ok(filled.items.some(i=>i.value==='中文 123'),JSON.stringify(filled))
    const button=filled.items.find(i=>i.name==='Apply')
    const clicked=await run('click',{ref:button.ref})
    assert.ok(clicked.items.some(i=>i.value==='Applied 中文 123'),JSON.stringify(clicked))
    const refreshed=await run('click',{ref:button.ref})
    assert.equal(refreshed.transition,'refreshed')
    assert.equal(refreshed.dispatched,false)
    assert.equal(refreshed.uncertain,false)
    const current=refreshed.items.find(i=>i.name==='Apply')
    assert.ok(current?.ref&&current.ref!==button.ref)
    assert.ok(refreshed.items.some(i=>i.value==='Applied 中文 123'),JSON.stringify(refreshed))
    const observed=await run('observe')
    assert.ok(observed.items.some(i=>i.value==='Applied 中文 123'),'stale ref must not apply twice')
    await task.close()
    task=await startWorker({dir:path.resolve('plugins/computer-use'),execPath:process.execPath,scenario:{live:true,full:true},mode:'confirm',signal:AbortSignal.timeout(30000)})
    const again=(await run('list')).find(w=>w.pid===child.pid&&w.handle===choice.handle&&w.title===choice.title)
    assert.ok(again)
    await run('bind',{index:again.index})
    // Only move the fixture window. Use its current screen and inspect all
    // work areas without taking a desktop screenshot or moving other apps.
    const {displays}=await run('displays')
    assert.ok(displays.length&&displays[0].primary)
    assert.ok(displays.every(d=>d.work.width>0&&d.work.height>0&&!('key' in d)))
    const before=await run('window',{operation:'info'})
    assert.ok(before.layout.verified&&!before.dispatched)
    const centered=await run('window',{operation:'center',display:before.layout.display})
    assert.equal(centered.layout.verified,true)
    const {bounds,work}=centered.layout
    assert.equal(bounds.x,work.x+Math.floor((work.width-bounds.width)/2))
    assert.equal(bounds.y,work.y+Math.floor((work.height-bounds.height)/2))
    assert.equal((await run('window',{operation:'minimize'})).layout.minimized,true)
    assert.equal((await run('window',{operation:'restore'})).layout.minimized,false)
    await assert.rejects(run('screenshot',{region:'window'}),/密码控件/)
    console.log('PASS isolated existing window, password exclusion, fill, click, readback, stale ref, screenshot blocked')
  }finally{
    child.kill()
    await task?.close()
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
