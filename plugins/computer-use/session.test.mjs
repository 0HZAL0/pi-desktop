import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Task} from './session.mjs'
import {resolveScenario} from '../../desktop/cu/host.cjs'
import guard from './guard.cjs'

test('按住 Esc 不触发第二次，短时间内重新按下报告急停来源',()=>{
  const reasons=[]
  const sample=guard.doubleEscape(reason=>reasons.push(reason))
  sample(true,0)
  sample(true,110)
  sample(false,160)
  sample(true,1500)
  assert.deepEqual(reasons,[])
  sample(false,1600)
  sample(true,1700)
  assert.deepEqual(reasons,['escape'])
})

test('双标签分别限制地址和协议，不允许第二页绕过校验',()=>{
  assert.throws(()=>resolveScenario('pair','https://example.org','file:///test'))
  assert.throws(()=>resolveScenario('pair','https://example.org','https://example.org/'))
  assert.equal(resolveScenario('pair','https://example.org','https://example.com').second,'https://example.com/')
})

test('单页观察需显式目标，测试场景不接受 URL 覆盖',()=>{
  for(const value of ['file:///C:/','http://example.com','https://user@example.com','https://example.com/?a=1'])
    assert.throws(()=>resolveScenario('page',value))
  assert.equal(resolveScenario('page','https://example.com').url,'https://example.com/')
  assert.equal(resolveScenario('page','https://example.com').editable,undefined)
  assert.match(resolveScenario('form','https://example.com').url,/selenium\.dev/)
  assert.throws(()=>resolveScenario('constructor'))
})

function fixture(options={}){
  let version=1,calls=0
  const target={
    async observe(){return {version,text:'test',items:[{label:'字段',kind:'fill'}]}},
    async act(){calls++}
  }
  const task=new Task({targets:{web:target},mode:'confirm',approve:async()=>true,...options})
  return {task,target,change(){version++},calls:()=>calls}
}
const observe={target:'web',action:'observe'}
const fill=ref=>({...observe,action:'fill',ref,text:'测试'})
test('同名控件被重建时，即使版本信息没有变化也要求重新观察',async()=>{
  const f=fixture()
  let token=0
  f.target.observe=async()=>{
    const current=++token
    return {version:1,text:'相同',items:[{kind:'fill',label:'同名',current,matches:next=>next.current===current}]}
  }
  const state=await f.task.run(observe)
  await assert.rejects(f.task.run(fill(state.items[0].ref)),/变化/)
  assert.equal(f.calls(),0)
})
test('授权后降级为高风险动作时不能沿用原来的低风险许可',async()=>{
  const f=fixture({mode:'task'})
  let reads=0
  f.target.observe=async()=>({version:1,text:'',items:[{kind:'fill',label:'字段',lowRisk:++reads===1}]})
  const state=await f.task.run(observe)
  await assert.rejects(f.task.run(fill(state.items[0].ref)),/变化/)
  assert.equal(f.calls(),0)
})
test('默认只读，拒绝未知目标与未观察的动作',async()=>{
  const {task,calls}=fixture({mode:undefined})
  await assert.rejects(task.run({...observe,target:'other'}))
  await assert.rejects(task.run(fill('fake')))
  const {items}=await task.run(observe)
  await assert.rejects(task.run(fill(items[0].ref)))
  assert.equal(calls(),0)
})
test('批准期间页面发生变化，旧引用不能使用',async()=>{
  const f=fixture({approve:async()=>{f.change();return true}})
  const {items}=await f.task.run(observe)
  await assert.rejects(f.task.run(fill(items[0].ref)),/变化/)
  assert.equal(f.calls(),0)
})
test('拒绝或急停后不派发，结束后不接受新请求',async()=>{
  for(const stop of [true,false]){
    const f=fixture({approve:async()=>{if(stop)f.task.stop();return stop}})
    const {items}=await f.task.run(observe)
    await assert.rejects(f.task.run(fill(items[0].ref)))
    if(stop)await assert.rejects(f.task.run(observe))
    assert.equal(f.calls(),0)
  }
})
test('输入只执行一次，回读更新引用，不能重放',async()=>{
  const {task,calls}=fixture()
  const {items}=await task.run(observe)
  const input=fill(items[0].ref)
  const result=await task.run(input)
  assert.notEqual(result.items[0].ref,input.ref)
  await assert.rejects(task.run(input))
  assert.equal(calls(),1)
})
test('拒绝并发；执行后失联无法重放',async()=>{
  const f=fixture()
  f.target.act=async()=>{await assert.rejects(f.task.run(observe));throw Error('断开')}
  const {items}=await f.task.run(observe)
  const input=fill(items[0].ref)
  await assert.rejects(f.task.run(input),/核对/)
  await assert.rejects(f.task.run(input))
})
test('只授权 OCR 时不发送网页结构或截图',async()=>{
  const task=new Task({targets:{web:{ocr:async()=>({words:[{text:'示例',x:1}]})}}})
  await assert.rejects(task.run(observe))
  await assert.rejects(task.run({...observe,action:'image'}))
  const result=await task.run({...observe,action:'ocr'})
  assert.equal(result.words[0].text,'示例')
  assert.equal(result.image,undefined)
})
test('任务级授权仍需单独确认高风险动作，编号不能跨目标使用',async()=>{
  let confirmations=0
  const adapter={observe:async()=>({version:'1',text:'',items:[{label:'提交',kind:'click'}]}),act:async()=>assert.fail()}
  const task=new Task({targets:{web:adapter,editor:{...adapter}},mode:'task',approve:()=>{confirmations++;return false}})
  const click=async target=>task.run({action:'click',target,ref:(await task.run(observe)).items[0].ref})
  await assert.rejects(click('editor'))
  assert.equal(confirmations,0)
  await assert.rejects(click('web'),/未批准/)
  assert.equal(confirmations,1)
})
test('下一次观察后不用先前的编号，且达到步数上限会终止任务',async()=>{
  const f=fixture({steps:3})
  const {items}=await f.task.run(observe)
  await f.task.run(observe)
  await assert.rejects(f.task.run(fill(items[0].ref)))
  await assert.rejects(f.task.run(observe),/步数/)
  assert.equal(f.task.signal.aborted,true)
})
