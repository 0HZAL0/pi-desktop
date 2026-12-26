const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {createCatalog,validate}=require('./catalog.cjs')
const catalog=require('./catalog.json')
const {items}=require('./official-prices.json')
const matcher=require('./matcher.js')
const {automatic,estimate,keys}=require('./prices.js')
const {openUsage,csv,aggregate}=require('./usage.cjs')
const models=[...catalog.models,...catalog.supplements]
const rates=Object.fromEntries(models.filter(m=>items[m.id]).map(m=>[m.id,items[m.id]]))
test('参数与计价共用已核实的型号映射，保留请求 ID 和日期规则',()=>{
  const match=matcher(createCatalog(__dirname).records())
  for(const [id,target] of [
    ['deepseek-v4.1-flash','deepseek-flash'],['DeepSeek-V4.1-Flash-1214','deepseek-flash'],
    ['deepseek-ai/DeepSeek-V4.1-Flash-1017','deepseek-ai/DeepSeek-V4.1-Flash'],
    ['deepseek-v4-pro-0813','deepseek-v4-pro'],['gemini-4-helium','gemini-helium'],
    ['models/gemini-helium','gemini-helium'],['openai/GPT-6.3-Astra','gpt-6.3-astra'],
    ['anthropic/claude-sonnet-5-5','claude-sonnet-5-5'],['z-ai/glm-5.3-flash','glm-5.3-flash']
  ]){
    const model=match(id,'gpt')
    assert.equal(model.id,id)
    assert.equal(model.matchedId,target)
    for(const timestamp of [Date.parse('2026-12-21T01:00Z'),Date.parse('2026-12-21T05:00Z')]){
      const cost=name=>keys.map(k=>automatic(name,{input:400000},{timestamp})[k])
      assert.deepEqual(cost(id),cost(target))
    }
  }
  const flash=match('deepseek-v4.1-flash','gpt')
  assert.deepEqual([flash.contextWindow,flash.maxTokens,flash.images],[1000000,384000,true])
  assert.deepEqual(automatic('gemini-4-helium').base,[1.5,7.5,.075,null])
  assert.match(automatic('deepseek-ai/DeepSeek-R1').note,/历史/)
})
test('渠道、跨厂商前缀、错误日期和手动参数别名不冒用标准价',()=>{
  const match=matcher({...createCatalog(__dirname).records(),aliases:[{alias:'my-service',target:'gemini-helium'}]})
  for(const suffix of ['fast','free']){
    const id='deepseek-v4.1-flash-'+suffix
    assert.equal(match(id,'gpt').matchedId,'deepseek-flash')
    assert.equal(automatic(id),null)
  }
  for(const id of ['my-service','openai/gemini-helium','proxy/gemini-4-helium','deepseek-v4.1-flash-0230',
    'gemini-4-helium-free','google/openai/gpt-6.3-astra','deepseek-v4.1-flash-fast-free'])assert.equal(automatic(id),null,id)
  assert.equal(automatic('google/gemini-helium',{},{tier:'fast'}),null)
  assert.equal(match('my-service','gpt').rule,'alias')
})
test('catalog: every unknown price has a reason, external references cannot be relabeled',()=>{
  const gaps=require('./price-gaps.json')
  assert.deepEqual(gaps.map(g=>g.id).sort(),models.filter(m=>!items[m.id]).map(m=>m.id).sort())
  for(const g of gaps){
    assert.ok(g.note&&g.source.startsWith('https://')&&g.reference.endsWith('/'+g.id+'.toml'))
    assert.equal(automatic(g.id),null)
  }
  for(const id of ['glm-5-turbo','nvidia/nemotron-3.5-lightning-30b-a3b']){
    const r=items[id]
    assert.throws(()=>validate({...catalog,rates:{[id]:{...r,source:r.source+'/different-model'}}}),/价格规则/)
  }
  const model=models.find(m=>m.id==='chat-latest')
  assert.throws(()=>validate({version:1,models:[{...model,review:{...model.review,source:'https://example.com'}}]}),/核对来源/)
})
test('catalog: independent reference prices, alias dates, provider tiers and zero boundaries',()=>{
  const at=time=>({timestamp:Date.parse(time)})
  assert.equal(automatic('gemini-flash-latest',{},at('2026-12-31T23:59:59Z')).output,3.75)
  assert.equal(automatic('gemini-flash-latest',{},at('2027-01-01T00:00:00Z')).output,7.5)
  assert.equal(automatic('MiniMax-M3',{input:512000}).input,0.3)
  assert.equal(automatic('MiniMax-M3',{input:512000,cacheRead:1}).input,0.6)
  assert.equal(automatic('gpt-6.1-terra-healthcare',{input:272001}).output,7.5)
  assert.equal(automatic('fugu',{},at('2027-01-05T00:59:59Z')),null)
  assert.equal(automatic('fugu',{input:272000},at('2027-01-05T01:00:00Z')).input,7)
  const usage={input:1000,output:100,cacheRead:500,cacheWrite:0}
  for(const [id,amount] of [['north-mini-code-1.0',0],['LongCat-2.5',0.000423],['glm-5-turbo',0.00172],
    ['Beam-1.0-501B-A23B',0.0001725],['nvidia/nemotron-3.5-lightning-30b-a3b',0.0000346],
    ['kimi-for-coding',null],['humain-m3-preview',null]])close(estimate(usage,automatic(id)),amount,id)
})
const timestamp=Date.parse('2026-12-20T03:00:00Z') // Sunday, 11:00 in Beijing
const active=Object.fromEntries(Object.entries(rates).filter(([,r])=>!r.startsAt||timestamp>=Date.parse(r.startsAt)))
const close=(actual,expected,id)=>expected==null?assert.equal(actual,null,id):
  assert.ok(actual!=null&&Math.abs(actual-expected)<1e-12,id+' '+actual+' vs '+expected)

test('catalog: every exact ID matches, records once, survives restart and exports with known/unknown costs',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-catalog-ledger-'))
  const match=matcher(createCatalog(dir).records())
  const library={chats:[],trash:[],projectsByMode:{},insights:{currency:'USD'}}
  const open=()=>openUsage(dir,library,dir,{list:()=>[]})
  let db=open()
  t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true})})
  for(const [i,m] of models.entries()){
    const id=m.id,result=match(id,'gpt'),rule=active[id]
    assert.equal(result.rule,'exact',id)
    assert.equal(result.matchedId,id)
    assert.deepEqual(result.manual,[])
    for(const field of ['images','contextWindow','maxTokens','supportedLevels','name'])
      assert.deepEqual(result[field],m[field],id+' '+field)
    const price=automatic(id.toUpperCase(),{},{timestamp})
    if(rule)assert.deepEqual(keys.map(k=>price[k]),rule.base,id)
    else assert.equal(price,null,id)
    assert.equal(automatic(id+'-unknown'),null,id)
    const message={model:id,provider:'desktop-qa',timestamp:timestamp+i,entryId:'e'+i,
      usage:{input:100,output:50,cacheRead:0,cacheWrite:0}}
    for(let j=0;j<2;j++)db.record({id:'qa',folder:dir},{...message})
  }
  db.close();db=open()
  const rows=db.read()
  assert.equal(rows.length,models.length)
  assert.equal(new Set(rows.map(r=>r.model)).size,models.length)
  assert.equal(csv(rows).split('\r\n').length,models.length+1)
  for(const r of rows){
    const rule=active[r.model]
    if(rule?.currency&&rule.currency!=='USD'&&rule.base[0]>0)assert.equal(r.cost,null,r.model)
  }
  for(const currency of ['USD','CNY']){
    library.insights={currency,rate:7,inrRate:80}
    const converted=db.read()
    let sum=0
    for(const r of converted){
      const rule=active[r.model]
      const divisor={USD:1,CNY:7,INR:80}[rule?.currency||'USD']
      const cost=rule?(100*rule.base[0]+50*rule.base[1])/1e6/divisor*(currency==='USD'?1:7):null
      close(r.cost,cost,r.model)
      assert.equal(r.currency,currency)
      if(cost!=null)sum+=cost
    }
    const totals=aggregate(converted,'cost')
    assert.equal(totals.missing,models.length-Object.keys(active).length)
    close(totals.value,sum,currency)
  }
})
test('catalog: validated price updates and per-tier boundaries include cached input',()=>{
  assert.deepEqual(validate({...catalog,rates}).rates,rates)
  const id='glm-5.3-flash'
  for(const bad of [{currency:'EUR'},{source:'https://example.org/'},{base:[1,-1,2,3]},{upperLimit:1},{changeOn:'bad'}])
    assert.throws(()=>validate({...catalog,rates:{[id]:{...rates[id],...bad}}}),/价格规则无效/)
  for(const [model,r] of Object.entries(rates)){
    const effective=r.startsAt?Date.parse(r.startsAt):timestamp
    const check=(counts,values,at=effective)=>{
      const p=automatic(model,counts,{timestamp:at})
      if(!values)return assert.equal(p,null,model)
      assert.deepEqual(keys.map(k=>p[k]),values,model)
    }
    if(r.startsAt){
      check({},null,effective-1)
      check({},r.base,effective)
    }
    for(const [limit,before,after] of [[r.limit,r.base,r.high],[r.upperLimit,r.high,r.upper]]){
      if(!limit)continue
      check({input:limit-2,cacheRead:1,cacheWrite:1},before)
      check({input:limit-2,cacheRead:1,cacheWrite:2},after)
    }
    if(r.changeOn){
      check({},r.base,Date.parse(r.changeOn)-1)
      check({},r.next,Date.parse(r.changeOn))
    }
    if(r.peak)check({},r.peak,Date.parse('2026-12-21T01:00Z'))
    if(r.daytime)for(const [h,v] of [[-1,null],[0,r.base],[13,r.base],[14,null]])
      check({},v,Date.parse('2026-12-20T00:00Z')+h*3600000)
    for(const [i,k] of keys.entries()){
      const usage={input:0,output:0,cacheRead:0,cacheWrite:0,[k]:1}
      close(estimate(usage,automatic(model,usage,{timestamp:effective})),r.base[i]==null?null:r.base[i]/1e6,model+' '+k)
    }
  }
})
test('catalog: TTLs and independent text billing examples',()=>{
  assert.equal(automatic('qwen4-35b-a3b',{},{cacheTTL:'1h'}).cacheWrite,0.113)
  assert.equal(automatic('qwen3.7-flash',{input:32769}).cacheRead,0.017)
  assert.equal(automatic('amazon.nova-lite-v1:0').cacheRead,0.006)
  assert.equal(automatic('kimi-k3',{},{cacheTTL:'1h'}).cacheWrite,6)
  assert.equal(automatic('gpt-6.3-astra',{},{cacheTTL:'12h'}).cacheWrite,20)
  for(const [model,input,output,expected] of [['claude-haiku-5-5',20,3,0.0000035],
    ['deepseek-v4-pro',90,43,0.00014454],['gemini-3-flash-preview',8,1,0.000007]]){
    const counts={input,output,cacheRead:0,cacheWrite:0}
    close(estimate(counts,automatic(model,counts,{timestamp})),expected,model)
  }
})
