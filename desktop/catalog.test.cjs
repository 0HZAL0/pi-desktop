const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {createCatalog,validate}=require('./catalog.cjs')
const bundled=require('./catalog.json')
const matcher=require('./matcher.js')
const assistantName=require('./assistant-name.js')
test('assistant labels prefer a recognized display family, then ID, then original text',()=>{
  for(const [name,id,expected] of [
    ['Gemini 4 Neon','gpt-5.4','Gemini'],['小助手','google/gemini-4-neon','Gemini'],
    ['GPT-6.3 Astra','','GPT'],['Claude Opus 4.6','','Claude'],['','deepseek-v3.2','DeepSeek'],
    ['QWEN3.5-Plus','','Qwen'],['','x-ai/grok-4','Grok'],['小助手','custom','小助手'],
    ['  ','custom','custom'],['MyGPTTools','test','MyGPTTools'],[null,null,'']
  ])assert.equal(assistantName({name,id}),expected)
  assert.equal(assistantName(null),'')
})
const {createProviders,discover}=require('./providers.cjs')
function temp(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'catalog-test-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  return dir
}
test('official sources follow model family across protocols and survive cache reload',async t=>{
  const dir=temp(t)
  let payload={...bundled,version:bundled.version+1}
  const catalog=createCatalog(dir,async()=>Response.json(payload))
  await catalog.update()
  const records=createCatalog(dir).records()
  const match=matcher(records)
  for(const [id,publisher] of [['gpt-5.5','OpenAI'],['claude-opus-5-5','Anthropic'],['gemini-3.1-pro-preview','Google']]){
    const m=match(id,'gpt')
    assert.equal(m.publisher,publisher)
    assert.ok(m.match.includes(publisher))
    assert.equal(m.effortSource,bundled.models.find(row=>row.id===id).effortSource)
  }
  for(const change of [{source:'https://platform.claude.com/docs/en/'},{source:'https://developers.openai.com.example.com/api/docs/'},
    {effortSource:'https://example.com/'},{verifiedOn:'2026-02-30'},{source:undefined}]){
    payload={version:bundled.version+2,models:[{...bundled.models[0],...change}]}
    await assert.rejects(catalog.update(),/官方来源/)
    assert.equal(catalog.status().version,bundled.version+1)
  }
})
test('exact, prefix, aliases, suggested matches and fallback',async t=>{
  const dir=temp(t),catalog=createCatalog(dir)
  catalog.configure({alias:'astra-team',target:'gpt-6.3-astra'})
  const match=matcher(createCatalog(dir).records())
  for(const id of ['openai/GPT-6.3-Astra','astra-team','gpt-6.3-astra']){
    const m=match(id,'gpt')
    assert.equal(m.id,id)
    assert.equal(m.rule,id==='astra-team'?'alias':id.includes('/')?'prefix':'exact')
    assert.equal(m.matchedId,'gpt-6.3-astra')
    assert.equal(m.name,'GPT-6.3 Astra')
    assert.equal(m.contextWindow,1050000)
    assert.equal(m.maxTokens,128000)
    assert.equal(m.images,true)
    assert.deepEqual(m.supportedLevels,['low','medium','high','xhigh','max'])
    assert.equal(m.api,'responses')
  }
  assert.equal(match('gpt-6.3-astra-2026-12-01','gpt').suggestion,'GPT-6.3 Astra')
  assert.equal(match('proxy/gpt-6.3-astra','gpt').rule,'pending')
  assert.equal(match('proxy/gpt-6.3-astra','gpt',true).rule,'confirmed')
  assert.equal(match('proxy/gpt-6.3-astra','gpt',true).contextWindow,1050000)
  assert.equal(match('gpt-6.3-astra-mini','gpt').rule,'fallback')
  assert.equal(match('gpt-6.3-astra-mini','gpt').contextWindow,128000)
  assert.equal(match('gpt-6.3-astra-mini','gpt').suggestion,undefined)
  assert.equal(match('gpt-5','gpt').match,'本地规则 · 默认参数')
  assert.equal(match('claude-opus-5-5','claude').api,'')
  assert.deepEqual(match('models/gemini-3.1-pro-preview','gemini').supportedLevels,['low','medium','high'])
  assert.deepEqual(await discover({id:'gpt',baseUrl:'https://example.com'},async()=>Response.json({data:[
    {id:'gpt-6.3-astra',name:'ignore',contextWindow:1,maxTokens:1}]})),['gpt-6.3-astra'])
})
test('catalog preserves official priority, source labels, snapshots and compatibility IDs',t=>{
  const catalog=createCatalog(temp(t)),records=catalog.records()
  const match=matcher(records)
  assert.equal(records.count,records.github.length+records.supplements.length)
  assert.equal(match('gpt-5.4-2026-03-05','gpt').contextWindow,1050000)
  assert.equal(match('deepseek-v4-flash','gpt').images,true)
  assert.equal(match('deepseek-v4-pro','gpt').images,false)
  assert.equal(match('gemini-4-argon','gemini').maxTokens,65536)
  assert.equal(match('gemini-4-carbon','gemini').maxTokens,65536)
  assert.equal(match('gemini-2.5-pro','gemini').name,'Gemini 3.8 Flash')
  assert.equal(match('z-ai/glm-5.4','gpt').publisher,'智谱')
  assert.equal(match('qwen/qwen4-max','gpt').maxTokens,262144)
  assert.match(match('kimi-k3','gpt').match,/官方 \+ models.dev/)
  assert.match(match('mimo-v2.6-pro','gpt').match,/官方 \+ models.dev/)
  assert.deepEqual(match('mimo-v2.6-pro','gpt').supportedLevels,['off','high'])
  assert.equal(match('ernie-5.5-flash-preview','gpt').maxTokens,1000000)
  assert.deepEqual(match('ernie-light-dt-1.0','gpt').supportedLevels,['off','low','high','max'])
  assert.equal(match('mistral-embed','gpt').match,'本地规则 · 默认参数')
  assert.throws(()=>validate({...bundled,supplements:[{...bundled.supplements[0],id:'GPT-6.3-ASTRA'}]}))
  assert.throws(()=>validate({...bundled,supplements:[{...bundled.supplements[0],source:'https://example.com'}]}))
  for(const m of [...records.github,...records.supplements]){
    const picked=match(m.id,'gpt')
    assert.equal(picked.id,m.id)
    assert.equal(picked.source,m.source)
    assert.ok(picked.supportedLevels.length&&!picked.supportedLevels.includes('minimal'))
  }
})
test('Flash model IDs match exactly with verified prices, including the full DeepSeek gateway ID',t=>{
  const catalog=createCatalog(temp(t)),match=matcher(catalog.records())
  const id='deepseek-ai/DeepSeek-V4.1-Flash',glm='glm-5.3-flash'
  for(const [model,max,levels] of [[id,384000,['off','low','high','max']],[glm,131072,['low','high','max']]]){
    const m=match(model,'gpt')
    assert.equal(m.id,model)
    assert.equal(m.rule,'exact')
    assert.equal(m.matchedId,model)
    assert.equal(m.api,'chat')
    assert.equal(m.contextWindow,1000000)
    assert.equal(m.maxTokens,max)
    assert.equal(m.images,true)
    assert.deepEqual(m.supportedLevels,levels)
    assert.equal(catalog.rates()[model].maker,m.publisher)
  }
  const rates={[id]:catalog.rates()[id],[glm]:catalog.rates()[glm]}
  assert.deepEqual(validate({...bundled,rates}).rates[id].peak,[0.3,1.2,0.006,null])
  for(const override of [{peak:[1]},{peak:[1,2,-1,null]},{source:'https://api-docs.deepseek.com.example.org/'},{limit:100}]){
    assert.throws(()=>validate({...bundled,rates:{[id]:{...rates[id],...override}}}),/价格/)
  }
  assert.throws(()=>validate({...bundled,rates:{...rates,[id.toLowerCase()]:rates[id]}}),/价格/)
})
test('confirmed match and target persist alongside manual overrides',async t=>{
  const dir=temp(t),store=createProviders(dir)
  const model=matcher(createCatalog(dir).records())('proxy/gpt-6.3-astra','gpt',true)
  await store.save({name:'Demo',protocol:'gpt',enabled:true,url:'https://example.com',
    models:[{...model,maxTokens:64000,manual:['maxTokens']}]})
  const saved=createProviders(dir).list()[0].models[0]
  assert.equal(saved.rule,'confirmed')
  assert.equal(saved.matchedId,'gpt-6.3-astra')
  assert.equal(saved.id,'proxy/gpt-6.3-astra')
  assert.deepEqual(saved.manual,['maxTokens'])
  assert.equal(saved.maxTokens,64000)
})
test('versioned cache, update scheduling, rollback protection and corrupt cache',async t=>{
  const dir=temp(t)
  let payload={...bundled,version:bundled.version+1}
  const catalog=createCatalog(dir,async()=>Response.json(payload))
  await catalog.automatic()
  assert.equal(catalog.automatic(),undefined)
  assert.equal(createCatalog(dir).status().version,payload.version)
  payload=bundled
  await assert.rejects(catalog.update(),/过旧/)
  assert.throws(()=>validate({...bundled,models:[{}]}))
  assert.equal(catalog.status().version,bundled.version+1)
  fs.writeFileSync(path.join(dir,'model-catalog.json'),'{')
  assert.equal(createCatalog(dir).status().version,bundled.version)
  catalog.configure({auto:false})
  assert.equal(createCatalog(dir).status().auto,false)
})
test('legacy Astra with off preference derives the five supported levels before editing and at runtime',async t=>{
  const dir=temp(t),file=path.join(dir,'providers.json')
  const astra={id:'gpt-6.3-astra',name:'gpt-6.3-astra',contextWindow:128000,maxTokens:8192,images:true,level:'off',api:''}
  const saved=JSON.stringify([{id:'test',protocol:'gpt',name:'Demo',enabled:true,url:'https://example.com',
    autoSuffix:true,baseUrl:'https://example.com/v1',api:'responses',models:[
      astra,{...astra,id:'openai/gpt-6.3-astra',name:'Custom',maxTokens:64000},
      {...astra,id:'gpt-5.5',supportedLevels:['medium','high'],manual:['supportedLevels']}
    ]}])
  fs.writeFileSync(file,saved)
  const store=createProviders(dir),[a,b,c]=store.list()[0].models
  assert.deepEqual(a.supportedLevels,['low','medium','high','xhigh','max'])
  assert.deepEqual(a.manual,[])
  assert.deepEqual(b.manual,['name','maxTokens'])
  assert.deepEqual(c.supportedLevels,['medium','high'])
  const [runtime]=await store.runtime()
  assert.equal(runtime.config.models[0].thinkingLevelMap.off,null)
  assert.equal(fs.readFileSync(file,'utf8'),saved)
})
test('persist manual fields and migrate minimal to low at runtime',async t=>{
  const store=createProviders(temp(t))
  await store.save({name:'Demo',protocol:'gpt',enabled:true,url:'https://example.com',
    models:[{id:'model',level:'minimal',supportedLevels:['minimal','high'],manual:['images'],images:false}]})
  const m=store.list()[0].models[0]
  assert.deepEqual(m.manual,['images'])
  assert.equal(m.level,'low')
  assert.deepEqual(m.supportedLevels,['low','high'])
  const runtime=(await store.runtime())[0].config.models[0]
  assert.equal(runtime.thinkingLevelMap.minimal,null)
  assert.deepEqual(runtime.input,['text'])
})
