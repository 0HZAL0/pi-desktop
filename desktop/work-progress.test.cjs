const test=require('node:test'),assert=require('node:assert/strict')
const progress=require('./work-progress.cjs')
const history=[{role:'toolResult',content:[]}]
function fixture(){
  let time=0
  const tracker=progress.create(()=>time)
  tracker.start({mode:2})
  const tools=(n,isError=false)=>{
    for(let i=0;i<n;i++)tracker.record({role:'toolResult',isError})
  }
  return {tracker,tools,at(ms){time=ms;return tracker.project(history)}}
}
test('工作进度仅适用于交互任务',()=>{
  const {tracker,tools,at}=fixture()
  for(const mode of [0,1,2])assert.equal(tracker.start({mode}),progress.instruction)
  for(const budget of [undefined,{mode:0,automated:true},{mode:2,webReport:true}]){
    assert.equal(tracker.start(budget),'')
    tools(10)
    assert.equal(at(120000),history)
  }
})
test('连续八个工具且满20秒才提醒，不修改历史或连续重复',()=>{
  const {tracker,tools,at}=fixture()
  tools(7)
  assert.equal(at(19999),history)
  tools(1)
  assert.equal(at(19999),history)
  const projected=at(20000)
  assert.equal(projected[1].content,progress.reminder)
  assert.equal(projected[0],history[0])
  assert.equal(history.length,1)
  assert.equal(at(80000),history)
  tools(1)
  tracker.stop()
  assert.equal(at(150000),history)
})
test('可见文字重置计时，推理和空白不重置，用户追加指令优先',()=>{
  const {tracker,tools,at}=fixture()
  tools(1)
  at(50000)
  tracker.record({role:'assistant',content:[{type:'text',text:'已核对'}]})
  tools(1)
  tracker.record({role:'assistant',content:[{type:'thinking'},{type:'text',text:' '}]})
  assert.equal(at(109999),history)
  const user=[...history,{role:'user'}]
  assert.equal(tracker.project(user),user)
  assert.equal(at(110000).length,2)
  tools(2)
  tracker.record({role:'user'})
  assert.equal(at(180000),history)
})
test('三次连续工具错误可提前提醒，成功会打断错误计数',()=>{
  const {tools,at}=fixture()
  tools(2,true);tools(1);tools(2,true)
  assert.equal(at(20000),history)
  tools(1,true)
  assert.equal(at(20001).length,2)
})
