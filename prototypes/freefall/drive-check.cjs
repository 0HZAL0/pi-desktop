const {app,BrowserWindow}=require('electron')
const {spawn}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path')
const {setTimeout:wait}=require('node:timers/promises')
const {randomUUID}=require('node:crypto')
const assert=require('node:assert/strict')
const supervise=require('../../desktop/desktop-agent/process-group.cjs')
const {showIndicator}=require('../../desktop/desktop-agent/indicator.cjs')
if(!process.argv.includes('--scratch')||!process.argv.includes('--foreground'))throw Error('需要显式前台测试授权')
app.setPath('userData',process.env.PI_FF_SCRATCH)
const root=path.join(__dirname,'../../dist/freefall-runs')
fs.mkdirSync(root,{recursive:true})
const report=path.join(root,'drive-'+randomUUID()+'.log')
const job=new AbortController()
let payload
async function check(){
  if(process.argv.includes('--installed'))payload=await require('../../scripts/freefall-installed-modules.cjs')()
  const load=name=>payload?payload.load(name):import('./'+name)
  const installed=payload?.installed
  const {fingerprint,assertCandidate}=await import('./revision.mjs')
  const revision=fingerprint()
  console.log('候选版本',revision)
  const {windows,perform}=await load('control.mjs')
  const {environment}=await load('runtime.mjs')
  const owner=new BrowserWindow({show:false,webPreferences:{sandbox:true}})
  await owner.loadURL('about:blank')
  const hide=await showIndicator({owner,job,model:'FreeFall · 专用前台测试'})
  const file=path.join(environment.ProgramFiles,'Windows NT/Accessories/wordpad.exe')
  const external=process.argv.includes('--takeover')
  const interrupt=process.argv.includes('--interrupt')||external
  const user=require('koffi').load('user32.dll')
  const active=user.func('intptr_t __stdcall GetForegroundWindow()')
  const move=user.func('void __stdcall mouse_event(uint32_t,int,int,uint32_t,uintptr_t)')
  const {screen}=require('electron')
  console.log('displays',screen.getAllDisplays().map(d=>d.scaleFactor))
  const batch=interrupt?['type','select','drag']:['click','select','drag','scroll','type']
  let child
  const release=async()=>{
    if(child&&child.exitCode===null){
      const done=new Promise(r=>child.once('exit',r))
      child.kill()
      await Promise.race([done,wait(2000)])
      if(child.exitCode===null&&child.signalCode===null)throw Error('临时进程未退出')
    }
  }
  try{
    for(let attempt=1;attempt<=(interrupt?10:1);attempt++){
      if(fs.existsSync(path.join(root,'stop')))throw Error('停止标记')
      child=spawn(file,[],{stdio:'ignore',env:environment})
      supervise(child)
      let choice
      for(let i=0;i<35;i++){
        await wait(180,null,{signal:job.signal})
        choice=(await windows()).find(w=>w.pid===child.pid)
        if(choice)break
      }
      assert.ok(choice)
      // The splash animation and ribbon can resize the RichEdit client.
      await wait(1200,null,{signal:job.signal})
      for(const action of batch){
        job.signal.throwIfAborted()
        assertCandidate(revision)
        const current=(await windows()).find(w=>w.pid===child.pid)
        assert.equal(current?.editor,choice.editor)
        const cut=action==='type'?10:action==='select'?1:5
        let simulated=false
        const cancel=new AbortController()
        const text=action==='type'?(interrupt?'测试中文输入'.repeat(20):'前台测试 123'):''
        const row=await perform(current,action,text,AbortSignal.any([job.signal,cancel.signal,AbortSignal.timeout(22000)]),
          n=>{
            if(!interrupt||n!==cut)return
            if(!external)return cancel.abort()
            const p=screen.dipToScreenPoint(screen.getCursorScreenPoint())
            const [l,t,r,b]=current.bounds
            if(Number(active())!==current.window||p.x<l+20||p.x>r-20||p.y<t+20||p.y>b-20)return cancel.abort()
            // A single relative pixel inside the scratch document. No button or key.
            simulated=true
            move(1,1,0,0,0)
          })
        assertCandidate(revision)
        fs.appendFileSync(report,JSON.stringify({attempt,action,...row,revision,installed})+'\n',{flush:true})
        console.log(attempt,action,JSON.stringify(row))
        if(row.takeover&&!simulated)throw Error('人工接管，停止本轮')
        assert.equal(row.released,true)
        if(interrupt){
          assert.ok((external?simulated&&row.takeover:cancel.signal.aborted)&&row.error&&row.stopUs&&row.lastUs<=row.stopUs)
          assert.equal(row.events,cut)
        }else{
          assert.ok(!row.error&&row.events>0)
          if(action==='type')assert.equal(row.verified,true)
        }
      }
      await release()
    }
  }finally{hide();await release();owner.destroy()}
}
console.log(report)
app.whenReady().then(check).finally(()=>payload?.close()).then(()=>app.exit(0),e=>{console.error(e.message);app.exit(1)})
