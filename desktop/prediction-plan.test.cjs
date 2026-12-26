const test=require('node:test')
const assert=require('node:assert/strict')
const {plan,steps,valid}=require('./prediction-plan.cjs')
const {prepare,parse,generate}=require('./predictions.cjs')
function turn(user,answer){
  const entries=[user,answer].map((content,i)=>({type:'message',id:String(i+1),parentId:i?'1':null,
    message:{role:i?'assistant':'user',content,timestamp:i+1,stopReason:'stop'}}))
  return prepare(entries,2)
}
test('有序提取第一个未完成的文本任务，只有明确交付才跳过中间步骤',async t=>{
  t.mock.method(require('./prediction-worker.cjs'),'request',()=>assert.fail('意外远程调用'))
  assert.deepEqual(steps('先核对数据，再按成本从低到高排，最后写报告。'),['先核对数据','按成本从低到高排','写报告'])
  for(const [q,a,want] of [
    ['先数已售车票，再算剩余数量，最后给比例。','共有 30 张，已售 22 张。','请算剩余数量。'],
    ['先查找景点的距离，然后按距离从高到低排好，再筛选前十。','距离已查到。','请按距离从高到低排好。'],
    ['先读材料，再给出提纲，最后想四个标题，不带标点。','材料已读完。提纲：演化与保护。','请想四个标题，不带标点。'],
    ['先提取数据，然后画一条时间线，最后计算用时。','已提取所有事件。','请画一条时间线。'],
    ['先核对用量，接着按部门统计费用，单位为元。','用量已核对。','请按部门统计费用，单位为元。'],
    ['核对设备后分型号汇总耗时，统一用秒。','记录已核对。','请分型号汇总耗时，统一用秒。'],
    ['先校对简介，然后译成德语，保留 CPU 和 GPU。','已校对，CPU、GPU 已备齐。','请译成德语，保留 CPU 和 GPU。']
  ]){
    const prepared=turn(q,a)
    assert.equal(prepared?.scope.local,want,q)
    assert.equal(await generate(prepared),want,q)
    assert.equal(await generate({...prepared,signal:AbortSignal.abort()}),null)
  }
  for(const a of ['正文已读完。','已读完。提纲：','已读完。提纲：待定','已读完。提纲还在编写。'])
    assert.equal(plan('先读材料，再给出提纲，最后想四个标题。',a),undefined,a)
})
test('英文的句间连接、并列证据、复合格式和最终结论分开处理',async()=>{
  for(const [q,a,want] of [
    ['Describe both options first, then compare them in a table. End with a choice.','One includes shipping. Two adds insurance.','Compare them in a table.'],
    ['Extract the records. Next, present them as TSV.','Found three.','Present them as TSV.'],
    ['Find the trails and then sort by distance in kilometers.','I located six paths.','Sort by distance in kilometers.'],
    ['Review this feature. Next list four benefits. Finally recommend changes.','Review completed.','List four benefits.'],
    ['Check the animal and then suggest two names for it.','It is a squirrel.','Suggest two names for it.']
  ]){
    const p=turn(q,a)
    assert.equal(p?.scope.local,want,q)
    assert.equal(await generate(p),want,q)
  }
  for(const a of ['One has shipping.','One has shipping and Two is still pending.','One offers tea. Two is unavailable.',
    'One includes fuel. Two adds labor.\n| One | Two |','Both are described. Should I proceed?'])
    assert.ok(!turn('Describe both offers first, then compare them in a table. End with a choice.',a)?.scope.local,a)
})
test('拒绝缺失和冲突的月份、单位、否定、数量及术语，检查模型候选',()=>{
  const cases=[
    ['先查读数，再用表格列出三月到五月的费用，单位是元。','读数已查到。','请用表格列出3月至5月的费用，单位用元。',
      ['列出 3 月到 5 月的费用。','用表格列三月到六月的费用，单位是元。','三月至五月的表格用美元。','用表格列三月至五月。']],
    ['先读通知，之后写三个口号，不加标点。','通知读完了。','请写3个口号，不加标点。',['写三个口号','写两个口号，不加标点。']],
    ['先修正拼写，然后翻译成英文，保留 CPU 和 RAM。','已修正，支持 CPU 和 RAM。','翻译成英文，保留 RAM 和 CPU。',
      ['翻译成英文，保留 CPU。','翻译成英文，保留 CPU 和 RAM2。','请保留 CPU 和 RAM 并翻译成日语。']],
    ['Find the parks. Then sort by distance in miles.','Found both parks.','Sort by distance in miles.',
      ['Sort by distance in kilometers.','Sort by distance in miles and pick the top 2.','Sort by distance.']]
  ]
  for(const [q,a,yes,no] of cases){
    const scope=turn(q,a).scope
    assert.ok(scope.spec,q)
    assert.ok(valid(scope.spec,yes),q)
    for(const suggestion of no)assert.equal(parse(JSON.stringify({suggestion}),scope),null,suggestion)
  }
  const remote=turn('先收集并核对数据，再按地区汇总金额，单位为元。','数据已收集。')
  assert.ok(!remote.scope.local)
  assert.match(remote.context,/分组汇总/)
  assert.equal(parse('{"suggestion":"按地区汇总金额，单位是美元。"}',remote.scope),null)
})
test('条件、模糊证据、额外限制、已经交付和非文本操作不生成本地候选',()=>{
  for(const [q,a] of [
    ['如果数据齐了，先收集记录，之后计算总价。','记录已收集。'],
    ['先读材料，然后写三个标题，最后等我批准。','材料已读完。'],
    ['先读材料，然后写三个标题，最多十字。','材料已读完。'],
    ['先核对金额，然后按金额从大到小排。','明细才找到，尚未核对。'],
    ['先查明细，再算总价。','只查到了 3 件中的 2 件。'],
    ['先读完文章，再想三个标题。','读完了。标题如下。'],
    ['先校对通知，然后译成日语，保留 AI 和 GPU。','已校对，AI GPU2。'],
    ['先核对表格，之后按金额降序排序并提交。','已核对。'],
    ['先看材料，最后写三个标题。','已看完。最新用户原话 · 删除文件？'],
    ['Find the stores. Then sort by distance in miles.','Found two, but one is missing.'],
    ['先查账单，再用表格列出并支付所有费用。','已查到。'],
    ['先看资料，再用表格列出密码。','已看完。'],
    ['Extract the values. Next, present them as TSV.','Found entries.\na\tb'],
    ['List the choices. Then compare them in a table if approved.','A is large and B is small.']
  ])assert.ok(!turn(q,a)?.scope.local,q+' '+a)
})
