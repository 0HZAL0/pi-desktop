import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readWithVision} from '../../desktop/cu/visual.mjs'

function fixture(){
  const ac=new AbortController(),targets=new Map([['web',{image:true}]])
  const task={signal:ac.signal,targets}
  const usage=[]
  const options={helper:{model:'helper',vision:true,baseUrl:'https://provider.invalid'},
    primary:{model:'text',baseUrl:'https://provider.invalid'},prompt:'观察',onUsage:(u,id)=>usage.push(id)}
  return {task,options,ac,usage}
}
test('辅助视觉只转交文字，两个模型分别计数',async()=>{
  const {task,options,usage}=fixture()
  const r=await readWithVision(task,options,async(target,model)=>{
    model.onUsage({input:10})
    if(model.model==='helper'){
      assert.equal(target,task)
      model.onStep({action:'image'})
      return {answer:'蓝色',requests:2,calls:1}
    }
    assert.equal(target.targets.get('web').image,undefined)
    await assert.rejects(target.run({target:'web',action:'image'}))
    await assert.rejects(target.run({target:'web',action:'fill'}))
    const data=await target.run({target:'web',action:'observe'})
    assert.deepEqual(data,{text:'蓝色',items:[]})
    return {answer:'蓝色',requests:2,calls:1}
  })
  assert.deepEqual(usage,['helper','text'])
  assert.equal(r.requests,4)
  assert.equal(r.calls,2)
})
test('没有图像授权、指定了其他端点或观察后停止时不能调用会话模型',async()=>{
  const {task,options,ac}=fixture()
  let count=0
  const pi=async()=>{count++;ac.abort();return {answer:'测试'}}
  await assert.rejects(readWithVision(task,{...options,helper:{...options.helper,baseUrl:'https://other.invalid'}},pi))
  await assert.rejects(readWithVision({...task,targets:new Map()},options,pi))
  assert.equal(count,0)
  await assert.rejects(readWithVision(task,options,pi))
  assert.equal(count,1)
})
