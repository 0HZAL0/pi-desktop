// Runs the signed CU actor against public pages and private scratch windows.
// No live model, personal browser or system pointer is used.
const {app,BrowserWindow,screen}=require('electron')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const assert=require('node:assert/strict')
const {setTimeout:wait}=require('node:timers/promises')
const host=require('../desktop/cu/host.cjs')
const {showIndicator,locate}=require('../desktop/cu/indicator.cjs')
if(!process.argv.includes('--scratch'))throw Error('Requires --scratch')
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'pi-cu-trace-')))
const execPath=path.resolve(__dirname,'../node_modules/node-win-x64/bin/node.exe')
const scenarios=['editor','dynamic','canvas','shape','excel','notepad','electron']
async function trial(owner,dir,name){
  const job=new AbortController()
  const close=await showIndicator({owner,job,model:'Pi 测试',observe:name==='electron'})
  let task
  const events=[]
  try{
    const scenario=name==='excel'?{excel:true}:host.scenarios[name]
    task=await host.startWorker({scenario,dir,mode:name==='electron'?'observe':'task',execPath,
      signal:AbortSignal.any([job.signal,AbortSignal.timeout(65000)]),onStop:close,
      onPointer:p=>{events.push(p);close.pointer(p)}})
    const target=name==='excel'?'excel':scenario.url?'web':'editor'
    const run=(action='observe',ref,text)=>task.run({target,action,ref,text})
    let state=await run()
    async function act(kind,match,text){
      const item=state.items.find(i=>i.kind===kind&&match.test(i.label))
      assert.ok(item,'missing '+kind)
      await wait(430,null,{signal:job.signal})
      state=await run(kind,item.ref,text)
    }
    if(name==='canvas'||name==='shape'){
      await act('click',name==='canvas'?/Rectangle/:/#e03131/)
      await act('drag',/.*/,name==='canvas'?'515,243,948,507':'623,330,723,330')
      const drag=events.filter(e=>e?.phase==='drag')
      assert.ok(drag.length>=10)
      assert.ok(drag.at(-1).x-drag.at(-10).x>50)
    }else if(name!=='electron'){
      if(name==='dynamic')await act('click',/Reveal/)
      await act('fill',/.*/,'Pi CU 123')
      if(name==='dynamic')assert.ok(state.items.some(i=>i.value==='Pi CU 123'))
      else assert.ok(state.text.includes('Pi CU 123'))
      assert.ok(events.some(e=>e?.phase==='fill'))
    }
    assert.ok(events.length>0&&events.every(p=>locate(screen,p)),'Missing screen coordinates')
    await wait(750,null,{signal:job.signal})
    console.log('PASS',name,events.length)
  }finally{
    console.log('pointer',name,events.filter(p=>p?.phase!=='drag').slice(0,8))
    await task?.close()
    close()
  }
}
async function check(){
  const owner=new BrowserWindow({show:false,webPreferences:{sandbox:true}})
  await owner.loadURL('about:blank')
  const installed=await require('./cu-test-store.cjs')({execPath})
  try{
    const names=process.argv.filter(s=>scenarios.includes(s))
    for(const name of names.length?names:scenarios)await trial(owner,installed.dir,name)
  }finally{await installed.close();owner.destroy()}
}
app.whenReady().then(check).then(()=>app.exit(0),error=>{console.error(error);app.exit(1)})
