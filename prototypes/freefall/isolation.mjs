// No model, no network. All WordPad windows belong to this test.
import assert from 'node:assert/strict'
import {native} from './runtime.mjs'
import {startFreefall} from './host.mjs'
import {session} from './session.mjs'
if(!process.argv.includes('--scratch'))throw Error('需要 --scratch 才能打开临时文档')
const control=new AbortController()
const signal=AbortSignal.any([control.signal,AbortSignal.timeout(45000)])
const stop=e=>control.abort(e)
const scope={editor:true}
const target=await startFreefall(scope,signal)
let sibling
try{
  await assert.rejects(async()=>{
    const other=await startFreefall(scope,signal)
    await other.close()
  },/桌面正由其他任务使用/)
  // A second temporary, identical but unselected document, opened last.
  sibling=await native(scope,signal,stop)
  assert.equal((await sibling.observe()).text,'')
  const observe=()=>target.run({target:'editor',action:'observe'})
  const initial=await observe()
  assert.equal(initial.text,'')
  const ref=initial.items[0].ref
  const write=()=>target.run({target:'editor',action:'fill',text:'临时窗口 隔离验证',ref})
  assert.equal((await write()).text,'临时窗口 隔离验证')
  assert.equal((await sibling.observe()).text,'')
  await assert.rejects(write(),/重新观察/)
  assert.equal((await observe()).text,'临时窗口 隔离验证')
  assert.equal((await sibling.observe()).text,'')
  stop(Error('本次授权已撤销'))
  await assert.rejects(async()=>write(),/撤销/)
  console.log('PASS · 互斥、同名窗口、独立回读、旧引用、撤销')
}finally{
  await Promise.allSettled([sibling?.close(),target.close()])
}
const fresh=await startFreefall(scope,AbortSignal.timeout(20000))
try{
  assert.equal((await fresh.run({action:'observe',target:'editor'})).text,'')
  console.log('PASS · 已释放桌面锁，可启动新任务')
}finally{await fresh.close()}

// Simulate someone changing the newly opened document between observation
// and dispatch. The first operation is external to the agent session.
const changed=new AbortController()
const doc=await native(scope,AbortSignal.any([changed.signal,AbortSignal.timeout(20000)]),e=>changed.abort(e))
try{
  const task=session(scope,new Map([['editor',doc]]),changed.signal,e=>changed.abort(e))
  const ref=(await task.run({target:'editor',action:'observe'})).items[0].ref
  await doc.act({kind:'fill'},'其他输入')
  await assert.rejects(task.run({target:'editor',action:'fill',ref,text:'不应写入'}),/界面变化/)
  assert.equal((await doc.observe()).text,'其他输入')
  await assert.rejects(task.run({target:'editor',action:'observe'}),/临时文档/)
  assert.ok(changed.signal.aborted)
  console.log('PASS · 已改变的文档不会被覆盖或传给模型')
}finally{await doc.close()}
