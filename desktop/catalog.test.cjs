const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {createCatalog,validate}=require('./catalog.cjs')
const bundled=require('./catalog.json')
const matcher=require('./matcher.js')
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
    assert.equal(m.name,'GPT-6.3 Astra')
    assert.equal(m.contextWindow,1050000)
    assert.equal(m.maxTokens,128000)
    assert.equal(m.images,true)
    assert.deepEqual(m.supportedLevels,['low','medium','high','xhigh','max'])
    assert.equal(m.api,'responses')
  }
  assert.equal(match('gpt-6.3-astra-2026-12-01','gpt').suggestion,'GPT-6.3 Astra')
  assert.equal(match('proxy/gpt-6.3-astra','gpt',true).contextWindow,1050000)
  assert.equal(match('gpt-6.3-astra-mini','gpt').contextWindow,128000)
  assert.equal(match('gpt-6.3-astra-mini','gpt').suggestion,undefined)
  assert.equal(match('gpt-5','gpt').match,'Pi 内置库')
  assert.equal(match('claude-opus-5-5','claude').api,'')
  assert.deepEqual(match('models/gemini-3.1-pro-preview','gemini').supportedLevels,['low','medium','high'])
  assert.deepEqual(await discover({id:'gpt',baseUrl:'https://example.com'},async()=>Response.json({data:[
    {id:'gpt-6.3-astra',name:'ignore',contextWindow:1,maxTokens:1}]})),['gpt-6.3-astra'])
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
