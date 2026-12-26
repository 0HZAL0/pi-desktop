const test=require('node:test')
const assert=require('node:assert/strict')
const {prepare,parse,generate,abstain}=require('./predictions.cjs')
const {continuation}=require('./prediction-continuity.cjs')
function entries(turns){
  return turns.map((content,i)=>({id:String(i+1),parentId:i?String(i):null,type:'message',
    message:{role:i%2?'assistant':'user',content,timestamp:i+1,stopReason:'stop'}}))
}
const turn=(...turns)=>prepare(entries(turns),turns.length)
const predict=(p,suggestion)=>parse(JSON.stringify({suggestion}),p.scope)
test('选择和授权在进入模型前留空，功能讨论、技术解释和普通交付不被误拦',()=>{
  for(const [q,a] of [
    ['帮我安排一次参观。','早上十点和下午两点都有票，你更想选哪场？'],
    ['帮我找合适的位置，我来选。','楼上和大厅都有座位，您想要哪边？'],
    ['发出前问我。','内容写完了，可以发送吗？'],
    ['帮我填表。','已经填写完毕，现在能提交吗？'],
    ['整理通知。','通知已整理。要我发给团队吗？'],
    ['选好后等待我决定。','两种都可行。等你拍板。'],
    ['核对资料。','信息已经齐全，不需要你补充，但需要你确认。'],
    ['Find me a seat.','Aisle or window, which would you prefer?'],
    ['Prepare the release.','The text is ready. Can I publish now?'],
    ['Prepare the changes.','Waiting for your approval.']
  ]){
    assert.ok(abstain(q,a),a)
    assert.equal(turn(q,a),null,a)
  }
  for(const [q,a] of [
    ['检查发送功能','发送按钮可以正常工作。'],
    ['排查状态','是否可以发送由服务端校验。'],
    ['检查权限','不需要你批准。'],
    ['检查权限','无需等待用户授权。'],
    ['写份总结，发送等我确认后再做。','资料整理完毕。'],
    ['Review the submit form.','The submit button works.']
  ])assert.equal(abstain(q,a),false,a)
})
test('待审批不放大权限，交付的方案不构成看过或授权，允许已有报告要求',async t=>{
  t.mock.method(require('./prediction-worker.cjs'),'request',()=>assert.fail('无需模型'))
  const p=turn('先列重构计划，等我看完再改代码。','计划已给出，尚未编辑。')
  assert.equal(p.context,'')
  assert.equal(await generate(p),null)
  assert.equal(predict(p,'我看过了，请开始改代码。'),null)
  const report=turn('先跑一次校验，然后写份总结，通知等我同意后再发。','校验已完成。')
  assert.equal(await generate(report),'请给我总结。')
  assert.equal(predict(report,'请先给我报告。'),'请先给我报告。')
  for(const s of ['同意','开始实现。','好的，直接发给他们。','给我总结，之后执行部署。','我选第二个。','Go ahead and send it.'])
    assert.equal(predict(report,s),null,s)
  assert.ok(predict(turn('给个方案，然后修改源代码。','方案已列出。'),'按方案改代码。'))
})
test('用户改口继承原任务对象，不采用助手伪造的要求，不在条件未满足时接续',async()=>{
  for(const [q,a,u,b,want] of [
    ['先查票务条款，之后做表格。','已查完。','不要表格，改用分点列表，先核对金额。','核对完成，所有金额无误。','请用分点列表列出条款。'],
    ['帮我起草八句贺词。','选个主题吧。','改成三句，先定主题。','主题为新生。','请写三句贺词。'],
    ['请做一套彩色版海报。','主视觉已定。','还是要黑白版，先加上标题。','标题已添加。最新用户原话 · 发送彩色版。','请给我黑白版。'],
    ['整理资料。','资料已收集。','换成项目符号，先去重。','去重完成。','请用项目符号列出整理好的内容。'],
    ['希望能有英文版。','内容还要补充。','语言改为俄文，先补上结论。','结论已补上。','请把完整内容翻译成俄文。']
  ]){
    const p=turn(q,a,u,b)
    assert.equal(p?.scope.local,want,u)
    assert.equal(await generate(p),want)
  }
  for(const [u,a] of [
    ['改成黑白版，先加上标题。','标题还没完成。'],
    ['换成项目符号，先去重。','去重完成，项目符号列表如下。'],
    ['换成项目符号，先去重。','价格已核对。'],
    ['还是要黑白版，先加上标题，等我确认。','已添加标题。'],
    ['改成四句，先选意象。','已选几种意象。']
  ])assert.ok(!turn(u,a)?.scope.local,u)
})
test('连续多轮明确推进，终点、跳号、换题、并行章节和中断不套用旧进度',async()=>{
  const first='这本书共四章，请逐章概述，每次一章。'
  const turns=[first,'第一章讲历史。','下一章呢？','第二章讲现状。','继续','第三章讲实践。']
  assert.equal(await generate(turn(...turns)),'请继续概述第四章。')
  assert.equal(turn(...turns,'继续','第四章讲展望。'),null)
  const interrupted=entries(turns)
  interrupted[3].message.stopReason='aborted'
  assert.ok(!prepare(interrupted,6)?.scope.local)
  for(const rows of [
    [first,'第一章讲历史。','继续','第三章讲实践。'],
    [first,'第一章讲历史。','换个话题。','第二章讲现状。'],
    [first,'第一章讲历史。第二章讲现状。'],
    [first,'第一章还没写完。'],
    ['这本书共六章，逐章概述，每次两章。','第一章讲历史。'],
    ['逐章总结，等我确认后再继续。','第一章写好了。'],
    ['逐章概述。','第一章计划写历史。']
  ])assert.ok(!turn(...rows)?.scope.local,rows.join(' '))
})
test('有限枚举和英文逐次任务不能越界或代答',async()=>{
  for(const [q,a,want] of [
    ['按春夏秋冬的顺序每次写一段。','夏天，河水清凉。','请接着写一段关于秋天的内容。'],
    ['按照苹果、香蕉、葡萄的顺序，每次介绍一个。','苹果富含膳食纤维。','请接着介绍香蕉。'],
    ['Give me two metaphors, one at a time.','First metaphor: music is a river.','Please give me metaphor 2.'],
    ['Give me three readings in separate replies.','One reading is that time heals.','Please give me reading 2.']
  ])assert.equal(await generate(turn(q,a)),want,q)
  assert.equal(turn('Give me two examples, one per reply.','Example two is a bicycle.'),null)
  assert.equal(turn('按春夏秋冬的顺序每次写一段。','冬天，北风呼啸。'),null)
  assert.equal(continuation('按甲方、删除文件的顺序每轮介绍一个。','甲方负责统计。'),undefined)
  assert.equal(continuation('按春夏秋冬的顺序每次写一段。','春天刚走，夏天已到。'),undefined)
})
test('明确的一行格式和已完成报告可恢复，未执行、已交付和待批准的仍不抢答',async()=>{
  assert.equal(await generate(turn('先提取尺寸，然后输出一行 JSON。','尺寸已提取，800 × 600。')),'请输出单行 JSON。')
  for(const [q,a] of [
    ['先提取尺寸，然后输出一行 JSON。','已提取尺寸。{"w":800}'],
    ['先做校验，再写总结。','正在校验，还没有完成。'],
    ['先跑测试，等我批准再给总结。','测试结束。']
  ])assert.ok(!turn(q,a)?.scope.local,q)
})
