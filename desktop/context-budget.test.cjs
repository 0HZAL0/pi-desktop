const test=require('node:test'),assert=require('node:assert/strict')
const limits=require('./context-budget.cjs')
const model={provider:'fixture',id:'main',contextWindow:65536,maxTokens:32768}
const budget=(limit,options)=>limits.budget({windows:{global:{kind:'tokens',value:limit}}},0,model,options)
const api='openai-completions'
// Keep the byte length independent of both the estimator and local experiment files.
function payload(tokens){
  const data={messages:[{role:'user',content:''}]}
  data.messages[0].content='a'.repeat(Math.floor((tokens-16)*2.5)-Buffer.byteLength(JSON.stringify(data)))
  return data
}
test('T03 32K / 8K 预留，恰好容纳与超出一个 Token',()=>{
  for(const limit of [32768,8192,4096]){
    const b=budget(limit),end=limit*3/4,body=payload(end)
    assert.equal(limits.measureRequest(body,api,b).input,end)
    assert.deepEqual(body,payload(end))
    limits.fitRequest(body,api,b)
    assert.equal(body.max_tokens,b.reserve)
    assert.throws(()=>limits.fitRequest(payload(end+1),api,b),/窗口/)
  }
  const small=limits.budget({},0,{...model,contextWindow:3072})
  assert.equal(small.limit,3072)
  assert.equal(limits.chooseSummary(small,[]),null)
  assert.throws(()=>limits.fitRequest({messages:[],thinking:{budget_tokens:400}},'anthropic-messages',budget(4096,{output:400})),/思考/)
})
test('T03 预检下界只用于同一模型和上下文版本',()=>{
  const b=limits.bindFloor(budget(8192),6100,'branch1')
  const body=payload(300)
  assert.equal(limits.measureRequest(body,api,b).input,6100)
  assert.equal(limits.measureRequest(body,api,{...b,revision:'branch2'}).input,300)
  assert.equal(limits.measureRequest(body,api,{...b,modelKey:'other'}).input,300)
  const unknown=limits.assessTurn(b,null,'hello')
  assert.equal(unknown.status,'unknown')
  assert.ok(unknown.fixed>0)
})
test('T03 四种请求体的独立摘要上限、图片和思考预算',()=>{
  const work=limits.bindFloor(budget(16384,{output:81}),14000,'before')
  const b=limits.summaryBudget(work,3000,2)
  assert.equal(b.reserve,2048)
  for(const [protocol,raw,field] of [
    [api,{messages:[],max_completion_tokens:9000},'max_completion_tokens'],
    ['openai-responses',{input:[],max_output_tokens:9000},'max_output_tokens'],
    ['anthropic-messages',{messages:[],max_tokens:9000},'max_tokens'],
    ['google-generative-ai',{contents:[],config:{maxOutputTokens:9000}},'maxOutputTokens']
  ]){
    assert.ok(limits.measureRequest(raw,protocol,b).input<100)
    limits.fitRequest(raw,protocol,b)
    assert.equal((raw.config??raw)[field],2048)
  }
  for(const image of ['data:image/png;base64,'+'a'.repeat(30000),{type:'image',mimeType:'image/png',data:'a'.repeat(30000)}]){
    const {input}=limits.measureRequest({messages:[{content:[image]}]},api,b)
    assert.ok(input>2048&&input<2150)
  }
  assert.throws(()=>limits.fitRequest({contents:[],config:{thinkingConfig:{thinkingBudget:2048}}},'google-generative-ai',b),/思考/)
  assert.throws(()=>limits.fitRequest({},api,b),/协议/)
  assert.equal(limits.summaryBudget(work,16300),null)
})
test('T04 单条附件超限、固定提示过大和可恢复的历史压力分开判断',()=>{
  const b=budget(4096)
  assert.equal(limits.assessTurn(b,0,'ok',[{},{}]).status,'fixed')
  assert.equal(limits.assessTurn(b,null,'ok',[],'字'.repeat(3000)).status,'fixed')
  assert.equal(limits.assessTurn(b,3050,'ok',[{}]).status,'history')
  assert.equal(limits.assessTurn(b,0,'ok',[{}]).status,'send')
  assert.throws(()=>limits.checkTurn(b,3050,'ok',[{}]),/历史/)
})
test('T13 两个预算同时满足才选切点，16K 实测等长请求超出 490',()=>{
  const b={...budget(16384,{output:1000}),floor:16000}
  const first={summaryInput:limits.measureRequest(payload(12778),api).input,retained:4000}
  assert.equal(limits.summaryPlan(b,first).shortfall,490)
  const noWork={summaryInput:6000,retained:15384}
  assert.equal(limits.summaryPlan(b,noWork).reason,'work-overflow')
  assert.equal(limits.chooseSummary(b,[first,noWork]),null)
  const good={summaryInput:12288,retained:4000}
  const chosen=limits.chooseSummary(b,[first,noWork,good])
  assert.equal(chosen.index,2)
  assert.equal(chosen.budget.reserve,4096)
  const request=payload(12288)
  limits.fitRequest(request,api,chosen.budget)
  assert.equal(request.max_tokens,4096)
  assert.throws(()=>limits.fitRequest(payload(12289),api,chosen.budget),/窗口/)
  assert.equal(limits.summaryPlan(b,{...good,retained:14000}).budget.reserve,923)
  assert.equal(b.floor,16000)
})
test('策略只给出建议，阈值不改变输入硬上限',()=>{
  const {decide}=require('./context-policy.cjs')
  const s={...budget(32768),policy:'custom',enabled:true,threshold:80}
  const observe=(input,extra={},options={})=>decide({...s,...options},{input,fixed:500,...extra})
  assert.equal(observe(1000).trigger,23839)
  assert.equal(observe(1000).action,'send')
  assert.equal(observe(15000).action,'inspect')
  assert.equal(observe(27000,{reclaimable:5200}).action,'clean')
  assert.equal(observe(27000,{reclaimable:5200}).expectedRelease,5200)
  assert.equal(observe(23839).action,'summarize')
  assert.equal(observe(24000,{}, {policy:'ask'}).action,'ask')
  assert.equal(observe(24000,{}, {policy:'native',reduced:false}).action,'native')
  assert.equal(observe(24576,{}, {enabled:false}).action,'send')
  assert.equal(observe(24577,{}, {automated:true}).action,'block')
  assert.equal(observe(24577,{hasCut:false}).action,'block')
  assert.equal(observe(25000,{fixed:25000}).status,'fixed')
  assert.equal(observe(null).status,'unknown')
})
