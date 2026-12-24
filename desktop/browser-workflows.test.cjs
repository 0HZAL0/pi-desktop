const test=require('node:test')
const assert=require('node:assert/strict')
const {classify,parse,budget,allowed,decide}=require('./browser/scheduler.cjs')
const {matches}=require('./browser/interactions.cjs')
const {difference}=require('./browser/surface.cjs')
const {validate}=require('./browser/webmcp.cjs')
const {locator,redact}=require('./browser/state.cjs')
const {locationOf,body}=require('./browser/diagnostics.cjs')
const {registry}=require('./browser/files.cjs')
const {report}=require('./browser/delivery.cjs')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')

test('执行计划拒绝未知动作、越界坐标与不合法文件引用',()=>{
  const ops=['click','observe']
  for(const x of [{action:'shell'},{action:'click',x:1e9},{action:'click',refs:[3]}])
    assert.throws(()=>parse(JSON.stringify(x),ops))
  assert.equal(parse('{"action":"observe"}',ops).action,'observe')
})
test('浏览器计划按模式、视觉能力和站点限制裁剪',()=>{
  const j={mode:0,t:{view:{webContents:{getURL:()=> 'https://example.test'}}}}
  const ops=allowed(j,{level:(_,type)=>type==='upload'?'deny':'allow'})
  for(const x of ['agent','external_action','body','screenshot','attach_files','drop_files'])assert.ok(!ops.includes(x))
  assert.ok(ops.includes('observe'))
})
test('动态预算与重试分类',()=>{
  const s={steps:80,requests:120,minutes:10}
  assert.ok(budget(s,'批量分析').steps>budget(s,'取标题').steps)
  assert.equal(classify(Error('429 Retry-After: 6')).wait,6000)
  assert.equal(classify(Error('ECONNRESET')).kind,'网络中断')
  assert.equal(classify(Error('503')).kind,'服务端异常')
})
test('计划失败后先观察，取消后不再请求',async()=>{
  const calls=[]
  const j={t:{view:{webContents:{getURL:()=> 'https://example.test'}}},task:'取标题',data:[],evidence:[],requests:0,budget:{requests:3,ms:60000},
    timeout:10,errors:[],controller:new AbortController(),plan:async()=>{calls.push('plan');return calls.length===1?'invalid':'{"summary":"ok"}'}}
  const result=await decide(j,{}, {level:()=> 'allow'},async()=>{calls.push('observe');return {}},()=>{},()=>j.controller.signal.throwIfAborted())
  assert.equal(result.summary,'ok')
  assert.deepEqual(calls,['plan','observe','plan'])
  j.controller.abort()
  await assert.rejects(decide(j,{}, {},null,null,()=>j.controller.signal.throwIfAborted()))
  assert.equal(j.requests,2)
})
test('检查点移除令牌与非分页参数，网络输出不包含凭据值',()=>{
  const url='https://example.test/list?page=3&token=secret#login'
  assert.equal(locator(url),'https://example.test/list?page=3')
  assert.doesNotMatch(JSON.stringify(locationOf(url)),/secret/)
  assert.doesNotMatch(body('{"Authorization":"Bearer abc","person":"Alice","count":20}'),/Alice|Bearer abc/)
  assert.equal(redact({password:'abc'}).password,'***')
})
test('等待响应只采用基准请求之后的新记录',()=>{
  const row={seq:10,origin:'https://example.test',path:'/list',status:200}
  assert.ok(!matches(row,{text:'/list'},10))
  assert.ok(!matches(row,{status:404},9))
  assert.ok(matches(row,{text:'/list',status:200},9))
})
test('截图忽略微小变化并报告有效差异范围',()=>{
  const a=Buffer.alloc(40000),b=Buffer.from(a)
  b[0]=255
  assert.ok(difference(a,b,100,100).unchanged)
  b.fill(255,4000,8000)
  assert.ok(difference(a,b,100,100).height<100)
})
test('文件引用绑定聊天、任务与文件版本',()=>{
  const file=path.join(os.tmpdir(),'pi-web-'+require('node:crypto').randomUUID())
  const files=registry(null,[],new Map())
  fs.writeFileSync(file,'sample',{flag:'wx'})
  try{
    const ref=files.register('one',file,'下载','task')
    assert.equal(files.resolve('one',ref,'task').size,6)
    assert.throws(()=>files.resolve('two',ref))
    assert.throws(()=>files.resolve('one',ref,'other'))
    fs.appendFileSync(file,' changed')
    assert.throws(()=>files.resolve('one',ref))
  }finally{fs.unlinkSync(file)}
})
test('网页工具按声明验证，报告不解释站点脚本',()=>{
  const schema={type:'object',properties:{count:{type:'integer',maximum:4}},required:['count']}
  assert.ok(validate({count:2},schema))
  for(const x of [{},{count:8},{count:1,cookie:'x'}])assert.throws(()=>validate(x,schema))
  assert.doesNotMatch(report({summary:'<script>bad()</script>'},[],[],'html'),/<script>/)
})
