const test=require('node:test'),assert=require('node:assert/strict')
const {resolve,clean,update,usage,due,key}=require('./context-window.js')
const {budget,checkTurn,fitRequest}=require('./context-budget.cjs')
const {prefs}=require('./usage.cjs')
const m=Object.freeze({id:'demo',provider:'A',contextWindow:262144,maxTokens:131072})
const fixed=value=>({kind:'tokens',value}),pct=value=>({kind:'percent',value}),full={kind:'full'}
const {convert,preference,same,ticks}=require('./context-window.js')
test('window editor: conversions follow the layer, not a model override or effective cap',()=>{
  const w=update({global:fixed(63333)},'model',0,m,fixed(65536))
  const v=preference(w,'global',0,m)
  assert.deepEqual(convert(v,'percent',262144),pct(24))
  assert.deepEqual(convert(v,'tokens',262144),v)
  assert.deepEqual(convert(pct(24),'tokens',262144),fixed(62914))
  assert.deepEqual(convert(pct(1),'tokens',4096),fixed(4096))
  assert.deepEqual(convert(fixed(63333),'percent',8192),pct(100))
  assert.deepEqual(convert(fixed(63333),'tokens',8192),fixed(63333))
  assert.equal(convert(v,'percent',null),undefined)
  assert.ok(same(null,undefined)&&same(full,{kind:'full'}))
  assert.ok(!same(undefined,full)&&!same(pct(60),fixed(65536)))
})
test('window editor: fixed percentage ticks and responsive token ticks',()=>{
  for(const width of [260,350,432]){
    assert.deepEqual(ticks('percent',100,width),[1,25,50,75,100])
    const list=ticks('tokens',128000,width)
    assert.equal(list[0],4096)
    assert.equal(list.at(-1),128000)
    assert.equal(new Set(list).size,list.length)
    assert.ok(list.length<=Math.floor(width/60))
  }
  assert.deepEqual(ticks('tokens',4096,260),[4096])
})
test('window: inherited, full, model identity and mode isolation',()=>{
  let w=update({},'global',0,m,pct(25))
  assert.equal(resolve(w,2,m).limit,65536)
  w=update(w,'mode',1,m,full)
  assert.equal(resolve(w,1,m).limit,m.contextWindow)
  w=update(w,'model',0,m,fixed(63636))
  for(const i of [0,1,2])assert.equal(resolve(w,i,m).limit,63636)
  assert.equal(resolve(w,0,{...m,provider:'B'}).limit,65536)
  assert.equal(resolve(w,1,{...m,id:'other'}).limit,m.contextWindow)
  assert.equal(resolve(update(w,'model',0,m,null),1,m).source,'mode')
  assert.deepEqual(clean(JSON.parse(JSON.stringify(w))),w)
  assert.deepEqual(clean(w,()=> 'B').models[key({...m,provider:'B'})],fixed(63636))
})
test('window: invalid settings, low capacity, clamp without mutating preference',()=>{
  const w=clean({global:fixed(90000),modes:{0:pct(0),1:pct(101)},models:{broken:full}})
  assert.deepEqual(w.modes,{})
  assert.deepEqual(w.models,{})
  assert.equal(resolve(w,0,{...m,contextWindow:3072}).limit,3072)
  assert.equal(resolve(w,0,m).limit,90000)
  assert.equal(resolve({global:pct(1)},0,m).limit,4096)
  assert.equal(resolve(prefs().windows,0,m).limit,m.contextWindow)
  for(const r of [fixed(4095),fixed(4.2),pct(101),pct(0),fixed(Infinity),{}])
    assert.throws(()=>update(w,'global',0,m,r))
})
test('window: unknown usage, thresholds and Pi full-window handoff',()=>{
  const w=resolve({global:pct(25)},0,m)
  const stat=usage({tokens:32768},w)
  assert.equal(stat.percent,50)
  assert.equal(stat.modelLimit,m.contextWindow)
  for(const policy of ['custom','ask']){
    assert.ok(due(stat,prefs({policy,threshold:50})))
    assert.ok(!due(stat,prefs({policy,threshold:51})))
    assert.ok(!due(stat,prefs({policy,threshold:10,enabled:false})))
    assert.ok(!due(usage({tokens:null},w),prefs({policy})))
  }
  assert.equal(usage({tokens:null},w).percent,null)
  assert.ok(due(usage({tokens:49153},w),prefs()))
  assert.ok(!due(usage({tokens:250000},resolve({},0,m)),prefs()))
})
test('window: fixed prompts, unknown capacity, images, output conflicts',()=>{
  const p={windows:{global:fixed(4096)}},b=budget(p,0,m)
  assert.throws(()=>budget(p,0,{...m,contextWindow:0}))
  assert.throws(()=>budget(p,0,m,{params:{max_tokens:4096}}))
  assert.throws(()=>checkTurn(b,0,'ok',[{},{}]),/附件/)
  assert.throws(()=>checkTurn(b,0,'ok',[],'字'.repeat(4096)))
  assert.throws(()=>checkTurn(b,3200,'ok'))
  assert.doesNotThrow(()=>checkTurn(b,null,'ok'))
  assert.throws(()=>fitRequest({messages:[],tools:[{description:'X'.repeat(16000)}]},'openai-completions',b))
  assert.throws(()=>fitRequest({messages:[],thinking:{budget_tokens:4096}},'anthropic-messages',b))
  assert.throws(()=>fitRequest({},'unknown',b))
})
test('window: final SDK payload respects each protocol and output ceiling, including continuation tools',()=>{
  const b=budget({windows:{global:pct(25)}},0,m)
  b.floor=checkTurn(b,32768,'hello')
  for(const [api,body,field] of [
    ['openai-completions',{messages:[],max_completion_tokens:70000},'max_completion_tokens'],
    ['openai-responses',{input:[],instructions:'test'},'max_output_tokens'],
    ['anthropic-messages',{messages:[],max_tokens:70000},'max_tokens'],
    ['google-generative-ai',{contents:[],config:{}},'maxOutputTokens']
  ]){
    fitRequest(body,api,b)
    assert.equal((body.config||body)[field],b.limit-b.floor)
  }
  const payload={messages:[{content:'tool'.repeat(60000)}]}
  assert.throws(()=>fitRequest(payload,'openai-completions',b))
  assert.equal(payload.messages[0].content.length,240000)
})
