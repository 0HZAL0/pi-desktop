const {test}=require('node:test'),assert=require('node:assert/strict')
const {studio}=require('./studio.cjs')
const scopes=require('./extension-scopes.cjs')
function fixture(){
  const skill={id:'s',on:true,title:'说明',body:'使用公制'}
  const service={id:'m',on:true,title:'本地',url:'local',command:'node.exe',tools:[{title:'list',readOnly:true,body:'{}'}],allowed:['list']}
  const library={modeSettings:{0:{resourcePolicy:'smart'},1:{resourcePolicy:'smart'}},resources:{'assistant:default':{auto:true,skills:[skill],mcp:[service]}}}
  const c={id:'owner',mode:0}
  const api=studio({library,owner:()=>c,test:true,save(){}})
  const set=(layer,value,kind='skills',key='s',tool)=>api.extensionScopes({id:c.id,home:'assistant:default',kind,key,layer,value,tool})
  return {library,c,api,set}
}
test('登记一次，模式、项目、会话优先级与全局停用',async()=>{
  const {api,c,set}=fixture()
  const has=()=>api.internal.available().some(x=>x.startsWith('skill/s'))
  assert.ok(has())
  c.mode=1;c.id='review';c.folder='A'
  assert.ok(!has())
  set('mode',true)
  assert.ok(has())
  assert.equal(await api.internal.invoke({operation:'skill/s'},()=>true),'使用公制')
  set('context',false)
  assert.ok(!has())
  set('session',true)
  assert.ok(has())
  set('session',null)
  assert.ok(!has())
  c.id='other';c.folder='B'
  assert.ok(has())
  set('disabled',true)
  assert.ok(!has())
  assert.deepEqual(await api.resources({id:c.id,op:'slashCatalog'}),[])
  c.mode=0
  assert.ok(!has())
})
test('智能调用要求用户确认技能，外发参数与收紧规则重新审批',async()=>{
  const {api,set,c,library}=fixture()
  const skill={operation:'skill/s'},call=(input=skill)=>api.internal.invoke(input,()=>false)
  await assert.rejects(call())
  set('instructionsOnly',true)
  assert.equal(await call(),'使用公制')
  set('askAlways',true)
  await assert.rejects(call())
  set('manualOnly',true)
  await assert.rejects(call(),/未授权/)
  assert.equal((await api.resources({id:c.id,op:'slashCatalog'})).length,1)
  set('safeTools',true,'mcp','m','list')
  assert.match(await call({operation:'mcp/m/list',argument:'{}'}),/示例/)
  await assert.rejects(call({operation:'mcp/m/list',argument:'{"foo":1}'}))
  set('manualTools',true,'mcp','m','list')
  await assert.rejects(call({operation:'mcp/m/list'}),/未授权/)
  library.modeSettings[0].resourcePolicy='manual'
  assert.deepEqual(api.internal.available(),[])
})
test('插件作用域不提升市场授权，修改失效会话被拒绝',()=>{
  const {api,c,set,library}=fixture()
  set('mode',false,'plugin','computer-use')
  assert.equal(scopes.plugin(library,c,'computer-use'),false)
  set('session',true,'plugin','computer-use')
  assert.equal(scopes.plugin(library,c,'computer-use'),true)
  set('disabled',true,'plugin','computer-use')
  assert.equal(scopes.plugin(library,c,'computer-use'),false)
  assert.throws(()=>api.extensionScopes({id:'stale'}))
})
test('自动续接仅处理一次可确认的临时失败',()=>{
  const {recoverable}=require('./continuation.cjs'),reply={stopReason:'error',errorMessage:'HTTP 503'}
  const valid=patch=>recoverable({accepted:true,...patch},reply)
  assert.equal(valid({}),true)
  for(const name of ['resume','uncertain','switched','readTab','queued','selectedOnly','automated','computer','freefall'])
    assert.equal(valid({[name]:true}),false)
  for(const errorMessage of ['Invalid API key','Failed to fetch','billing 503','aborted'])
    assert.equal(recoverable({accepted:true},{...reply,errorMessage}),false)
})
test('依赖检查只识别明确支持的运行时',()=>{
  const {dependency}=require('./mcp-local.cjs')
  assert.equal(dependency('node.exe').id,'OpenJS.NodeJS.LTS')
  assert.equal(dependency('other.exe'),null)
})
