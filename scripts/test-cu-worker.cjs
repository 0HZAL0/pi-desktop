// Explicit opt-in. No model. --installed also reads a public Selenium page.
const {startWorker,scenarios}=require('../desktop/cu/host.cjs')
const path=require('node:path'),assert=require('node:assert/strict')
const {setTimeout:delay}=require('node:timers/promises')
if(!process.argv.includes('--scratch'))throw Error('需要 --scratch 授权独立空白写字板')
async function trial(mode,root){
  const controller=new AbortController()
  const options={scenario:scenarios.editor,mode:mode==='stop'?'confirm':mode,execPath:process.execPath,
    signal:AbortSignal.any([controller.signal,AbortSignal.timeout(25000)]),dir:root,
    approve:async()=>{controller.abort(Error('测试停止'));return true}}
  const worker=await startWorker(options)
  try{
    const read={target:'editor',action:'observe'}
    const snapshot=await worker.run(read)
    assert.equal(snapshot.text,'')
    const fill={target:'editor',action:'fill',ref:snapshot.items[0].ref,text:'临时正文'}
    if(mode==='observe'){
      await assert.rejects(worker.run(fill),/仅允许观察/)
      assert.equal((await worker.run(read)).text,'')
      await assert.rejects(startWorker(options),/其他任务/)
    }else if(mode==='stop'){
      await assert.rejects(worker.run(fill),/测试停止/)
      assert.throws(()=>worker.run(read),/测试停止/)
    }else{
      assert.equal((await worker.run(fill)).text,fill.text)
      await assert.rejects(worker.run(fill),/重新观察/)
      assert.equal((await worker.run(read)).text,fill.text)
    }
    console.log('PASS',mode)
  }finally{await worker.close()}
}
;(async()=>{
  const installed=process.argv.includes('--installed')?await require('./cu-test-store.cjs')():null
  const dir=installed?.dir||path.resolve(__dirname,'../plugins/computer-use')
  try{
    for(const mode of ['observe','stop','task']){await trial(mode,dir);await delay(100)}
    if(!installed)return
    for(const [name,action] of [['ocr','ocr'],['vision','image'],['electron','observe'],['notepad','observe']]){
      const worker=await startWorker({dir,mode:'observe',scenario:scenarios[name],execPath:process.execPath,
        signal:AbortSignal.timeout(65000),approve:async()=>false})
      try{
        const target=action==='observe'?'editor':'web'
        const r=await worker.run({target,action})
        if(action==='image')assert.ok(r.image.length>100)
        if(action==='ocr'){assert.ok(r.words.length>0);assert.equal(r.image,undefined)}
        if(name==='electron')assert.ok(r.text.includes('杭州'))
        if(name==='notepad')assert.equal(r.text,'')
        if(target==='web')await assert.rejects(worker.run({target,action:'observe'}),/未授权/)
        console.log('PASS installed',name)
      }finally{await worker.close()}
    }
  }finally{await installed?.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1})
