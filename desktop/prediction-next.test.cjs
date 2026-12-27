const test=require('node:test')
const assert=require('node:assert/strict')
const {parse,prepare,generate}=require('./predictions.cjs')
const {comparison,sequenceStep}=require('./prediction-next.cjs')
const turn=(...turns)=>prepare(turns.map((content,i)=>({type:'message',id:String(i+1),parentId:i?String(i):null,
  message:{role:i%2?'assistant':'user',timestamp:i+1,content,stopReason:'stop'}})),turns.length)
const candidate=(scope,suggestion)=>parse(JSON.stringify({suggestion}),scope)
test('忽略模型回显的完整指令，同时保留普通用户的格式请求',()=>{
  const prompt=require('./prediction-prompt.cjs')
  assert.equal(candidate({},prompt.text),null)
  assert.equal(candidate({},prompt.text.split('。')[0]+'！'),null)
  assert.equal(candidate({},'English input requires English output.'),null)
  assert.equal(candidate({},'请把数据整理成 JSON。'),'请把数据整理成 JSON。')
  assert.equal(candidate({},'比较两种方案，再列出风险。'),'比较两种方案，再列出风险。')
})
test('只选择比较表格，不能把后置推荐或执行合并进来',async t=>{
  t.mock.method(require('./prediction-worker.cjs'),'request',()=>assert.fail('不应请求远程模型'))
  const query='先查两地的班次，然后用表格比较发车频率，推荐放在最后。'
  const p=turn(query,'查到了，分别是三次和五次。')
  assert.equal(await generate(p),'请用表格比较发车频率。')
  const q='Gather the options. Then compare the costs in a table. Finally pick one.'
  assert.equal(await generate(turn(q,'I found both plans.')),'Compare the costs in a table.')
  for(const a of ['只查到甲地。','正在查询。','已收集两地信息，确认继续吗？','已有对比表。','已找到。\n|甲|乙|'])
    assert.ok(!turn(query,a)?.scope.local,a)
  for(const u of ['先查数据，如果成功，然后用表格比较费用。','先查数据，然后用表格比较费用，等我批准。','先查数据，然后用表格比较费用并提交。'])
    assert.equal(comparison(u,'已查到。'),undefined,u)
  const remote=turn(query,'我拿到了两份时刻表。')
  assert.ok(!remote.scope.local)
  assert.equal(candidate(remote.scope,'请用表格比较发车频率，最后推荐一个。'),'请用表格比较发车频率。')
  assert.equal(candidate(remote.scope,'选哪个？'),null)
  assert.equal(candidate(remote.scope,'把它们做成表格，最后推荐并付款。'),null)
  assert.equal(candidate(remote.scope,'请执行脚本生成表格，然后推荐。'),null)
  assert.equal(candidate(remote.scope,'比较一下，最后推荐。'),null)
  assert.equal(candidate({tableStep:'en'},'Compare the costs in a table, then pick one.'),'Compare the costs in a table.')
})
test('按实际交付识别语义阶段，不能仅依赖轮数或跳过未交付的部分',async()=>{
  const q='一个词分三轮讲，依次给读音、释义、例句。'
  const a='读作 /meɪ/。'
  assert.equal(await generate(turn(q,a)),'请给出释义。')
  assert.equal(await generate(turn(q,a,'下一项。','意思是可能。')),'请给出例句。')
  assert.equal(turn(q,a,'下一项。','意思是可能。','继续。','例句：It may rain.'),null)
  assert.equal(await generate(turn('按背景、原因、影响的顺序，每轮只讲一项。','背景如下。','下一个环节。','原因是材料短缺。')),'请给出影响。')
  for(const rows of [[q,'下一步讲读音。'],[q,'读音未完成。'],[q,'读作 /meɪ/，意思是可能。'],
    [q,a,'换个话题。','意思是可以。'],[q,a,'下一项。','我还没完成释义。'],[q,'读作 /meɪ/。','继续。','这里讲的是其他事情。']])
    assert.ok(!turn(...rows)?.scope.local,rows.join(' '))
  assert.equal(sequenceStep('依次给读音、授权、例句，每轮一个。',a,[]),undefined)
})
test('普通报告用语与真实写入分离，附加操作仍被拦截',()=>{
  const scope={readOnly:true,gate:true}
  for(const s of ['请列出具体改动。','给我看本次修改明细。','请给出修改建议。','Show me the proposed changes.'])
    assert.equal(candidate(scope,s),s,s)
  for(const s of ['列出具体改动，然后提交。','请修改内容。','展示修改清单里的文件并删除。','Show the changes and apply them.','列出修改建议，执行修复。'])
    assert.equal(candidate(scope,s),null,s)
  assert.equal(turn('我来选择。','你打算约谁？'),null)
  assert.equal(turn('请检查。','Can I proceed now?'),null)
})
test('独立后续任务缩短旧历史，前置权限和跨轮指代保留',()=>{
  const old=['咖啡店一号','路线甲','公交站二号','路线乙']
  const q='先收集会议时间，然后写一段场地说明。'
  const a='时间已经查到。'
  const p=turn(...old,q,a)
  assert.doesNotMatch(p.context,/咖啡店一号/)
  assert.match(p.context,/公交站二号/)
  assert.match(turn(...old,'先整理刚才的信息，然后写一段场地说明。',a).context,/咖啡店一号/)
  assert.match(turn('未经批准别发布。',...old.slice(1),q,a).context,/未经批准别发布/)
  assert.match(turn(...old,'继续。',a).context,/咖啡店一号/)
})
test('英文多轮练习按编号继续，不跨越明确终点',async()=>{
  const q='Give me three practice exercises, one per turn.'
  const a='Exercise 1: Stand tall.'
  assert.equal(await generate(turn(q,a,'Next one please.','Exercise 2: Look ahead.')),'Please give me exercise 3.')
  assert.equal(turn(q,'Exercise 3: Walk slowly.'),null)
})
