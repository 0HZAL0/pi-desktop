const test=require('node:test'),assert=require('node:assert/strict')
const {verify,clean,catalog,allowed}=require('./workflow-resources.cjs')
const config=()=>({auto:true,search:'https://example.org/search',read:true,skills:[{id:'s',title:'检查',on:true,body:'private'}],mcp:[{id:'m',url:'https://example.org/mcp',secret:'private',on:true,allowed:['list'],tools:[{title:'list',body:'{}'},{title:'other',body:'{}'}]}]})
test('步骤按助手和模式限制工具列表，目录不携带密钥与技能正文',()=>{
  const library={resources:{'mode:1':config(),'assistant:default':config()}}
  const list=catalog(library)
  assert.deepEqual(list['mode:1'].map(t=>t.id),['search','read','skill/s'])
  assert.deepEqual(list['assistant:default'].map(t=>t.id),['search','read','skill/s','mcp/m/list'])
  assert.ok(!JSON.stringify(list).includes('private'))
  assert.throws(()=>verify(library,{mode:1,operations:['mcp/m/list']},true),/不可用/)
  const local=library.resources['mode:1'].mcp[0]
  local.command='sample';delete local.url
  local.safeTools=['list'];local.tools[0].readOnly=true
  const readStep={mode:1,operations:['mcp/m/list']}
  assert.deepEqual(verify(library,readStep,true),readStep.operations)
  local.safeTools=[]
  assert.throws(()=>verify(library,readStep),/不可用/)
  assert.throws(()=>verify(library,{assistantId:'other',operations:['read']},true))
  assert.deepEqual(verify(library,{}),[])
  assert.ok(!allowed([], 'list'))
  assert.ok(allowed(['skill/s 检查'],'skill/s'))
  assert.ok(!allowed(['skill/s 检查'],'skill'))
})
test('步骤资源更改、撤销或跨助手复用旧授权时中止，重新绑定前不派发',()=>{
  const s=config(),library={resources:{'assistant:default':s,'assistant:b':config()}}
  const step={operations:['skill/s','mcp/m/list','search']}
  verify(library,step,true)
  assert.deepEqual(verify(library,step),step.operations)
  assert.throws(()=>verify(library,{...step,assistantId:'b'}))
  for(const change of [()=>s.skills[0].body='new',()=>s.mcp[0].secret='new',()=>s.search='https://new.example.org']){
    change()
    assert.throws(()=>verify(library,step),/已变化/)
    verify(library,step,true)
  }
  s.mcp[0].allowed=[]
  assert.throws(()=>verify(library,step),/不可用/)
  s.auto=false
  assert.throws(()=>verify(library,{operations:['search']},true))
})

test('同一助手并行 MCP 的日志更新不撤销其他请求，撤回授权仍生效',async()=>{
  const s=config(),owner={id:'a',mode:0},library={resources:{'assistant:default':s}}
  const api=require('./studio.cjs').studio({library,owner:()=>owner,test:true,save(){}})
  const run=confirm=>api.internal.invoke({operation:'mcp/m/list',argument:'{}'},confirm)
  let approve
  const pending=()=>run(()=>new Promise(done=>{approve=done}))
  const first=pending()
  await run(()=>true)
  approve(true)
  assert.match(await first,/示例结果/)
  const last=pending()
  await api.resources({id:'a',op:'auto',value:false})
  approve(true)
  await assert.rejects(last,/授权发生变化/)
})

test('工作流跟随扩展范围，停用或收紧工具后拒绝旧配置',()=>{
  const s=config(),library={resources:{'assistant:default':s}}
  const step={operations:['mcp/m/list']}
  verify(library,step,true)
  s.mcp[0].manualTools=['list']
  assert.throws(()=>verify(library,step),/不可用/)
  s.mcp[0].manualTools=[]
  s.mcp[0].scopeRules={disabled:true}
  assert.throws(()=>verify(library,step),/不可用/)
  assert.ok(!catalog(library)['assistant:default'].some(t=>t.id==='mcp/m/list'))
})
