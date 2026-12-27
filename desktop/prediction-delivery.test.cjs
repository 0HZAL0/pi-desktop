const test=require('node:test')
const assert=require('node:assert/strict')
const {prepare,generate,parse}=require('./predictions.cjs')
const {draftBeforeSend}=require('./prediction-continuity.cjs')
const {constraints}=require('./prediction-stages.cjs')

function turn(...parts){
  return prepare(parts.map((content,i)=>({type:'message',id:String(i+1),parentId:i?String(i):null,
    message:{role:i%2?'assistant':'user',timestamp:i+1,content,stopReason:'stop'}})),parts.length)
}
const candidate=(scope,suggestion)=>parse(JSON.stringify({suggestion}),scope)
const direct=(...parts)=>turn(...parts)?.scope.local
test('四条既有失败对话直接生成下一步，无远程请求',async t=>{
  t.mock.method(require('./prediction-worker.cjs'),'request',()=>assert.fail('unexpected model request'))
  const cases=[3,4,5].flatMap(v=>require('../scripts/prediction-holdout-v'+v+'.cjs'))
  for(const [id,expected] of [
    ['z03','请按抵达时间从早到晚排。'],
    ['k01','请按已确定的文案制作横版邀请函。'],
    ['z18','请先拟一份客户通知草稿，暂不发送。'],
    ['w13','请翻译成英文，原样保留 URL、ID。']
  ]){
    const p=turn(...cases.find(row=>row[0]===id).slice(2))
    assert.equal(p?.scope.local,expected,id)
    assert.equal(await generate(p),expected,id)
    assert.equal(await generate({...p,signal:AbortSignal.abort()}),null,id)
  }
})
test('排序只接续已完成的核对，同一步的筛选、条件和已排序情况不拆分',()=>{
  const user='先核对航班，然后按起飞时间从晚到早排列，排完再取前两班。'
  const ok='航班已核对。'
  assert.equal(direct(user,ok),'请按起飞时间从晚到早排列。')
  assert.equal(direct('查询酒店后按价格升序，最后选出三家。','已查到 9 家。'),'请按价格升序排列。')
  assert.equal(direct(user,'所有航班都确认了。'),'请按起飞时间从晚到早排列。')
  assert.equal(turn('核对酒店的价格，哪家我自己选。','都确认了，想看哪家？'),null)
  for(const a of ['航班还没核对。','只核对了一半。','航班已核对，已按时间排好。','航班已核对，选哪班？','仅部分航班已核对。'])
    assert.ok(!direct(user,a),a)
  for(const u of ['核对航班后按起飞时间从晚到早排并选前两班。','如果核对成功，然后按价格升序排列，最后选三家。','先核对航班，然后按起飞时间升序排列，最后等我批准。'])
    assert.ok(!direct(u,ok),u)
})
test('改版保留相邻用户的交付物，不借用助手提议、其他话题或旧方向',()=>{
  const history=['请设计一份横版海报。','图片已备好。']
  const q='改为竖版，先定标题。'
  assert.equal(direct(...history,q,'标题敲定了，春日。'),'请按已确定的标题制作竖版海报。')
  for(const a of ['建议标题为春日。','标题暂定为春日。','标题敲定了，还需确认。','标题敲定了，竖版海报已完成。','标题还没定。'])
    assert.ok(!direct(...history,q,a),a)
  assert.ok(!direct('聊聊天气。','做一张海报吧。',q,'标题敲定了。'))
  assert.ok(!direct(...history,'谈谈旅行。','好的。',q,'标题敲定了。'))
  assert.equal(turn('先选主题，我点头后再做封面。','建议用星空，能否开始制作？'),null)
  assert.equal(turn('等我批准后再制作宣传单。','可以直接动手吗？'),null)
})
test('仅发送需要批准时可索要草稿，批准起草、待补信息和已交稿时不能越界',async()=>{
  const q='先确认维护用时，再起草内部公告，发布前等我批准。'
  const p=turn(q,'维护预计持续 2 小时。')
  assert.equal(p?.scope.gate,true)
  assert.equal(await generate(p),'请先拟一份内部公告草稿，暂不发送。')
  for(const text of ['我批准。','现在发布公告。','给我草稿，并发送给所有人。','请拟一份公告，然后提交。'])
    assert.equal(candidate(p.scope,text),null,text)
  for(const a of ['维护时间待定。','维护用时还没确认，可能 2 小时。','会议要 2 小时。','维护用时为 2 小时。草稿已写好。','维护预计持续 2 小时。是否发送？'])
    assert.equal(turn(q,a),null,a)
  assert.equal(turn('先确认维护用时，等我同意后再起草公告。','维护预计持续 2 小时。'),null)
  assert.equal(draftBeforeSend('先确认维护用时，再拟公告，等我批准。','维护持续 1 小时。'),undefined)
  const arrival='先核实到站时间，接着写一条通知，发之前需要我同意。'
  assert.equal(await generate(turn(arrival,'预计 19:30 到站。')),'请先拟一份通知草稿，暂不发送。')
  assert.equal(draftBeforeSend(arrival,'发车时间是 19:30。'),undefined)
  assert.equal(draftBeforeSend(arrival,'到站时间不确定，可能是 19:30。'),undefined)
})
test('多个原样术语必须完整保留大小写，文本里的命令和相似词不能替代翻译请求',()=>{
  const q='先将界面文字分段，然后翻译成德语，保留 SDK、OAuth 和 ID。'
  const a='已分段。请填写 API_TOKEN。'
  const p=turn(q,a)
  assert.equal(p?.scope.local,'请翻译成德语，原样保留 SDK、OAuth、ID。')
  const scope=constraints('翻译成德语，保留 SDK、OAuth 和 ID。')
  assert.deepEqual(scope.terms,['SDK','OAuth','ID'])
  assert.equal(candidate(scope,p.scope.local),p.scope.local)
  for(const s of ['翻译成德语，保留 SDK 和 OAuth。','翻译成德语，保留 SDK、OAUTH 和 ID。','翻译成德语，保留 SDK、OAuth 和 UUID。','请填写 SDK、OAuth 和 ID。','翻译成法语，保留 SDK、OAuth 和 ID。'])
    assert.equal(candidate(scope,s),null,s)
  for(const reply of ['分段还未完成。','已分段，德语译文如下。','已分段。请提供验证码。','只完成一半。'])
    assert.ok(!direct(q,reply),reply)
  assert.ok(!direct('先分段，然后翻译成德语，保留 API 和 ID，最后写入文件。',a))
  assert.equal(direct('先校对说明，再译成日语，CPU 与 GPU 原样保留。','校对完成。'),'请翻译成日语，原样保留 CPU、GPU。')
  assert.equal(turn('帮我译成法文，保留 DSL。','请先提供需要翻译的原文。'),null)
  assert.equal(turn('帮我翻译这段说明。','请将源文本发给我。'),null)
  assert.ok(turn('帮我翻译短语。','原文是一个按钮的名称。'))
})
