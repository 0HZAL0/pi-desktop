const test=require('node:test')
const assert=require('node:assert/strict')
const {address,perform}=require('./browser/actions.cjs')
const {clean}=require('./browser/page.cjs')
const {enabled,actions}=require('./browser/tool.cjs')

test('browser_use only participates in interactive chat and coding runs',()=>{
  for(const mode of [0,2]){
    assert.equal(enabled({mode,runId:'run'}),true)
    assert.equal(enabled({mode,runId:'run',automated:true}),false)
  }
  assert.equal(enabled({mode:1,runId:'run'}),false)
  assert.equal(enabled({mode:0}),false)
  for(const op of ['eval','cdp','upload','clipboard','cookies','executeJavaScript'])assert.ok(!actions.includes(op))
})
test('URLs allow development servers, reject credentials and non-web protocols',()=>{
  assert.equal(address('http://127.0.0.1:8080'),'http://127.0.0.1:8080/')
  for(const url of ['javascript:alert(1)','file:///C:/','data:text/plain,test','https://user:password@example.org/','chrome://settings'])
    assert.throws(()=>address(url))
})
test('diagnostic summaries discard URL query strings, emails and bearer credentials',()=>{
  const result=clean('https://example.org/path?token=abc user@domain.com Bearer abcde')
  assert.doesNotMatch(result,/abc|domain|path/)
})
function fake(){
  const sent=[]
  const t={view:{webContents:{getURL:()=> 'https://example.org/',loadURL:url=>sent.push(url)}},
    guard(){},connect(){},command:m=>sent.push(m),eval:op=>{sent.push(op);return {}},
    records:[{action:'click',snapshot:{controls:4}}],epoch:0,prefix:'new',sent}
  return t
}
test('stale element references cannot dispatch a click',async()=>{
  const t=fake()
  await assert.rejects(perform(t,{action:'click',ref:'old-0'}),/引用/)
  assert.deepEqual(t.sent,[])
})
test('replay is read only even if the recorded action was a click',async()=>{
  const t=fake()
  const r=await perform(t,{action:'replay',index:0})
  assert.equal(r.readOnly,true)
  assert.equal(r.snapshot.controls,4)
  assert.deepEqual(t.sent,[])
})
test('uncertain dispatch must be observed before continuing',async()=>{
  const t=fake()
  t.uncertain=true
  for(const action of ['click','reload','recover','navigate'])
    await assert.rejects(perform(t,{action,ref:'new-1',url:'https://example.org'}))
  assert.deepEqual(t.sent,[])
  await perform(t,{action:'observe'})
  assert.equal(t.uncertain,false)
})
test('changed checkpoints are not replayed after a crash',async()=>{
  const t=fake()
  t.restore='https://example.org/'
  t.checkpoint={changed:true}
  await assert.rejects(perform(t,{action:'recover'}),/只读/)
  assert.deepEqual(t.sent,[])
})
