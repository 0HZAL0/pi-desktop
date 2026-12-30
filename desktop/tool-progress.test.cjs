const test=require('node:test')
const assert=require('node:assert/strict')
const {createToolProgress}=require('./tool-progress.cjs')
const {toolArgs}=require('./usage.cjs')

function fixture(){
  const approvals=new Map(),events=[]
  const tools=createToolProgress(approvals,event=>{
    assert.equal(event.type,'tool-progress')
    events.push(event.tool)
  })
  const wait=id=>{
    approvals.set(id,{preview:'approval-only'})
    tools.permission(id,'bash','waiting')
  }
  const answer=(id,allowed)=>{
    approvals.delete(id)
    tools.permission(id,'bash',allowed?'running':'denied')
  }
  return {tools,events,approvals,wait,answer}
}
const call=(id,command='echo ok')=>({id,name:'bash',...toolArgs({command})})

test('授权先于工具声明时，状态行等到脱敏参数就绪，且不抢占第二条工具记录',()=>{
  const {tools,events,approvals,wait,answer}=fixture()
  wait('b')
  assert.ok(approvals.has('b'))
  assert.deepEqual(events,[])
  assert.deepEqual(tools.snapshot(),[])
  const b=call('b','curl https://example.org/?key=private-key')
  tools.declare([call('a'),b])
  assert.equal(events.length,1)
  assert.equal(events[0].id,'b')
  assert.equal(events[0].command,b.command)
  assert.doesNotMatch(JSON.stringify(events),/private-key|approval-only/)
  tools.update({id:'b',name:'bash',phase:'start'})
  assert.equal(events.at(-1).phase,'waiting')
  assert.equal(tools.snapshot().length,1)
  answer('b',true)
  assert.equal(events.at(-1).phase,'running')
  assert.equal(events.at(-1).startedAt,events[0].startedAt)
  tools.update({id:'b',name:'bash',phase:'end',output:'done'})
  assert.equal(tools.snapshot()[0].phase,'end')
})

test('拒绝先于工具声明时，后续执行回报不会把拒绝显示为执行成功',()=>{
  const {tools,events,wait,answer}=fixture()
  wait('a')
  answer('a',false)
  assert.deepEqual(events,[])
  tools.declare([call('a')])
  tools.update({id:'a',name:'bash',phase:'start'})
  tools.update({id:'a',name:'bash',phase:'end',error:true})
  assert.deepEqual(events.map(t=>t.phase),['denied','denied','end'])
  assert.equal(events.at(-1).denied,true)
  assert.equal(events.at(-1).command,'echo ok')
})

test('下一条回答复用工具编号时，早到的授权不能带回旧命令、输出或拒绝状态',()=>{
  const {tools,events,wait,answer}=fixture()
  tools.declare([call('same','old command')])
  answer('same',false)
  tools.update({id:'same',name:'bash',phase:'end',output:'old output'})
  const count=events.length
  wait('same')
  assert.equal(events.length,count)
  tools.declare([call('same','new command')])
  assert.equal(events.at(-1).command,'new command')
  assert.equal(events.at(-1).phase,'waiting')
  assert.doesNotMatch(JSON.stringify(tools.snapshot()),/old |denied/)
})

test('已声明的工具先检查权限，自动批准和正常顺序不会回到等待状态',()=>{
  const {tools,events,answer}=fixture()
  tools.declare([call('a')])
  tools.update({id:'a',name:'bash',phase:'start'})
  assert.equal(events.at(-1).phase,'checking')
  answer('a',true)
  assert.equal(events.at(-1).phase,'running')
  answer('b',true)
  tools.declare([call('b')])
  assert.equal(events.at(-1).phase,'running')
  tools.update({id:'b',name:'bash',phase:'start'})
  assert.equal(events.at(-1).phase,'start')
  assert.equal(events.at(-1).command,'echo ok')
})

test('中断和新任务清除未声明的状态，各个运行实例相互隔离',()=>{
  const {tools,events,answer,wait}=fixture()
  answer('a',false)
  answer('b',true)
  const other=fixture()
  other.tools.declare([call('b')])
  assert.deepEqual(other.events,[])
  tools.declare([call('a')],true)
  tools.declare([call('a')])
  tools.clear()
  tools.declare([call('b')])
  assert.deepEqual(events,[])
  assert.deepEqual(tools.snapshot(),[])
  // A queued turn can start on the stdout channel after its IPC prompt.
  wait('c')
  tools.clear()
  tools.declare([call('c')])
  assert.equal(events[0].phase,'waiting')
  assert.equal(events[0].id,'c')
})

test('独立的工作流确认不依赖模型的工具编号',()=>{
  const {tools,events,approvals}=fixture()
  approvals.set('workflow',{})
  tools.permission('workflow','desktop_resource','waiting',true)
  approvals.delete('workflow')
  tools.permission('workflow','desktop_resource','denied')
  assert.deepEqual(events.map(t=>t.phase),['waiting','denied'])
  assert.equal(events.at(-1).id,'workflow')
})
