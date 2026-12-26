const {app,BrowserWindow,screen}=require('electron')
const {spawn}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path')
const {setTimeout:wait}=require('node:timers/promises')
const {randomUUID}=require('node:crypto')
const assert=require('node:assert/strict')
const supervise=require('../../desktop/desktop-agent/process-group.cjs')
const {showIndicator}=require('../../desktop/desktop-agent/indicator.cjs')
if(!['--scratch','--foreground','--live'].every(x=>process.argv.includes(x)))throw Error('未授权增量实测')
app.setPath('userData',process.env.PI_FF_SCRATCH)
const root=path.join(__dirname,'../../dist/freefall-runs')
const execPath=path.resolve(__dirname,'../../node_modules/node-win-x64/bin/node.exe')
const {CUSTOM_LLM_API_KEY:key,CUSTOM_LLM_ENDPOINT:baseUrl}=process.env
if(!key||!/^https:\/\/api\.91vip\.cloud\/v1\/?$/.test(baseUrl))throw Error('配置错误')
fs.mkdirSync(root,{recursive:true})
const log=path.join(root,'additional-'+randomUUID()+'.log')
const model='deepseek-v4.1-flash'
const job=new AbortController()
let payload
async function check(){
  if(process.argv.includes('--installed'))payload=await require('../../scripts/freefall-installed-modules.cjs')()
  const load=name=>payload?payload.load(name):import('./'+name)
  const installed=payload?.installed
  const {fingerprint,assertCandidate}=await import('./revision.mjs')
  const revision=fingerprint()
  console.log('候选版本',revision)
  const {windows,perform,picker}=await load('control.mjs')
  const {selectedTask}=await load('selected.mjs')
  const {environment}=await load('runtime.mjs')
  const {runDesktopAgent}=await import('../../desktop/desktop-agent/rpc.mjs')
  const user=require('koffi').load('user32.dll')
  const position=user.func('int __stdcall SetWindowPos(intptr_t,intptr_t,int,int,int,int,uint32_t)')
  const active=user.func('intptr_t __stdcall GetForegroundWindow()')
  const move=user.func('void __stdcall mouse_event(uint32_t,int,int,uint32_t,uintptr_t)')
  const owner=new BrowserWindow({show:false,webPreferences:{sandbox:true}})
  await owner.loadURL('about:blank')
  const file=path.join(environment.ProgramFiles,'Windows NT/Accessories/wordpad.exe')
  const open=async()=>{
    const child=spawn(file,[],{stdio:'ignore',env:environment})
    supervise(child)
    const done=new Promise(r=>child.once('close',r))
    const choice=async()=> (await windows()).find(w=>w.pid===child.pid)
    const close=async()=>{if(child.exitCode===null)child.kill();await Promise.race([done,wait(2500)])}
    try{
      let prev
      for(let i=0;i<36;i++){
        await wait(240,null,{signal:job.signal})
        const row=await choice()
        if(row&&i>=5&&JSON.stringify(prev)===JSON.stringify(row))return {choice,close,row}
        prev=row
      }
      throw Error('无法绑定稳定的专用窗口')
    }catch(e){await close();throw e}
  }
  for(const group of ['takeover','overlay','names','opened','display']){
    for(let rep=1;rep<=5;rep++){
      if(fs.existsSync(path.join(root,'stop'))||job.signal.aborted)throw Error('停止')
      assertCandidate(revision)
      const row={group,rep,revision,installed,passed:false}
      let pad,sibling,cover,hide,task
      const signal=AbortSignal.any([job.signal,AbortSignal.timeout(100000)])
      try{
        pad=await open()
        const front=['takeover','overlay'].includes(group)
        const selection=picker()
        if(group==='names'){
          sibling=await open()
          assert.equal(pad.row.title,sibling.row.title)
        }
        if(group==='display'){
          const [l,t,r,b]=pad.row.bounds
          const current=screen.getDisplayNearestPoint(screen.screenToDipPoint({x:(l+r)/2,y:(t+b)/2}))
          const target=screen.getAllDisplays().find(d=>d.id!==current.id&&d.scaleFactor!==current.scaleFactor)
          if(!target)throw Error('没有不同缩放的第二屏')
          const p=screen.dipToScreenPoint({x:target.workArea.x+45,y:target.workArea.y+45})
          const restore=user.func('int __stdcall ShowWindow(intptr_t,int)')
          if((await pad.choice())?.editor!==pad.row.editor)throw Error('窗口失效')
          restore(pad.row.window,9)
          assert.ok(position(pad.row.window,0,p.x,p.y,1050,720,0x14))
          await wait(800)
          const stale=await perform(pad.row,'inspect','',signal)
          assert.ok(stale.error)
          const next=await pad.choice()
          const [x,y,X,Y]=next.bounds
          assert.equal(screen.getDisplayNearestPoint(screen.screenToDipPoint({x:(x+X)/2,y:(y+Y)/2})).id,target.id)
          row.scale=[current.scaleFactor,target.scaleFactor]
        }
        const list=selection.present((await windows()).filter(w=>[pad.row.pid,sibling?.row.pid].includes(w.pid)))
        const entry=list.find(item=>item.label.includes('PID '+pad.row.pid+' ·'))
        const selected=selection.take(entry.id)
        assert.equal(selected.editor,pad.row.editor)
        const [x,y,X,Y]=selected.bounds
        const centre={x:Math.round((x+X)/2),y:Math.round((y+Y)/2)}
        hide=await showIndicator({owner,job,model:front?'FreeFall · 接管测试':model+' · FreeFall',front})
        if(front){
          if(group==='overlay'){
            const p=screen.screenToDipPoint(centre)
            cover=new BrowserWindow({show:false,frame:false,focusable:false,alwaysOnTop:true,
              x:p.x-90,y:p.y-60,width:180,height:120,webPreferences:{sandbox:true}})
            await cover.loadURL('data:text/plain,FreeFall%20test')
            cover.showInactive()
            // Centre, then partial-path obstruction. Electron bounds are DIPs,
            // but the native helper emits physical coordinates.
            const h=Number(cover.getNativeWindowHandle().readBigInt64LE())
            assert.ok(position(h,-1,centre.x+(rep%2?-40:42),centre.y-60,170,120,0x10))
            await wait(300)
          }
          let simulated=false
          const receipt=await perform(selected,'drag','',signal,n=>{
            if(n!==5||group!=='takeover'||Number(active())!==selected.window)return
            const p=screen.dipToScreenPoint(screen.getCursorScreenPoint())
            if(p.x<=x+20||p.x>=X-20||p.y<=y+20||p.y>=Y-20)return
            simulated=true
            move(1,1,0,0,0)
          })
          row.receipt=receipt
          if(receipt.takeover&&!simulated)throw Error('人工接管')
          assert.ok(receipt.released&&receipt.error)
          if(group==='overlay')assert.ok(receipt.events===0&&/遮挡/.test(receipt.error))
          else assert.ok(receipt.takeover&&receipt.events===5&&receipt.lastUs<=receipt.stopUs)
        }else{
          const value='窗口核对 '+group+' '+rep
          task=selectedTask(selected,'background',value,signal,()=>{})
          const response=await runDesktopAgent('freefall',task,{model,key,baseUrl,execPath,
            prompt:'观察 editor，在指定的空白正文中填入“'+value+'”，回读核实。'})
          row.requests=response.requests
          row.tokens=response.usage.reduce((n,u)=>n+u.totalTokens,0)
          assert.ok(task.receipt?.verified)
          const after=await perform(await pad.choice(),'inspect','',signal)
          assert.equal(after.length,value.length)
          if(sibling)assert.equal((await perform(sibling.row,'inspect','',signal)).empty,true)
        }
        row.passed=true
      }catch(e){
        row.reason=e.message.slice(0,130)
        if(frontRisk(group)||task?.receipt||signal.aborted)job.abort()
      }finally{
        hide?.()
        cover?.destroy()
        await sibling?.close()
        await pad?.close()
        assertCandidate(revision)
        fs.appendFileSync(log,JSON.stringify(row)+'\n',{flush:true})
        console.log(group,rep,row.passed,row.reason||'')
      }
    }
  }
  owner.destroy()
}
function frontRisk(group){return ['overlay','takeover'].includes(group)}
console.log(log)
app.whenReady().then(check).finally(()=>payload?.close()).then(()=>app.exit(0),e=>{console.error(e.message);app.exit(1)})
