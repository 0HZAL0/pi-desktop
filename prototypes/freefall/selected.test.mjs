import test from 'node:test'
import assert from 'node:assert/strict'
import {selectedTask} from './selected.mjs'
function setup(action='background',value='批准的文字'){
  const calls=[]
  const abort=new AbortController()
  const task=selectedTask({title:'私人标题'},action,value,abort.signal,()=>{},async (choice,op,text)=>{
    calls.push({op,text})
    return op==='inspect'?{empty:true}:{verified:true,released:true}
  })
  return {calls,task,abort,observe:()=>task.run({target:'editor',action:'observe'}),
    fill:(ref,text=value)=>task.run({target:'editor',action:'fill',text,ref})}
}
test('目标标题与已有正文不进入工具状态，每次授权只派发一次',async()=>{
  const t=setup()
  const state=await t.observe()
  assert.doesNotMatch(JSON.stringify(state),/私人标题/)
  await t.fill(state.items[0].ref)
  await assert.rejects(t.fill(state.items[0].ref),/授权/)
  assert.equal(t.calls.filter(c=>c.op==='background').length,1)
})
test('拒绝替换输入、复用旧引用、仅观察时写入以及撤销后派发',async()=>{
  for(const mode of ['text','stale','inspect','stop']){
    const t=mode==='inspect'?setup('inspect',''):setup()
    const state=await t.observe()
    if(mode==='stale')await t.observe()
    if(mode==='stop')t.abort.abort()
    await assert.rejects(t.fill(state.items[0]?.ref,mode==='text'?'替换内容':undefined))
    assert.ok(t.calls.every(c=>c.op==='inspect'))
  }
})
