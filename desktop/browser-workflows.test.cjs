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

test('外部页面保留可操作的 UUID，清理网页文本并丢弃未知字段',()=>{
  const {sanitizeReply}=require('./browser/external.cjs')
  const ref=require('node:crypto').randomUUID()
  const data={text:'token=private',elements:[{ref,label:'user@example.org',html:'private'},{ref:'fake',label:'private'}]}
  const result=sanitizeReply(data,'read')
  assert.deepEqual(result.elements,[{ref,label:'[已隐藏]'}])
  assert.doesNotMatch(JSON.stringify(result),/private|example\.org/)
  assert.deepEqual(sanitizeReply({dispatched:true,text:'private'},'fill'),{dispatched:true})
})

test('下载正文的下一页偏移同时适用于主模型和独立任务',async()=>{
  const {Type}=await import('typebox')
  let tool
  require('./browser/tool.cjs').register({registerTool:x=>{tool=x}},Type)
  const schema=tool.parameters.properties
  assert.equal(schema.x.maximum,10000)
  assert.equal(schema.index.minimum,0)
  const file=path.join(os.tmpdir(),'pi-pages-'+require('node:crypto').randomUUID()+'.txt')
  const files=registry(null,[],new Map())
  fs.writeFileSync(file,'abc '.repeat(33000)+'final-page',{flag:'wx'})
  try{
    const ref=files.register('owner',file,'下载')
    for(const index of [0,120000]){
      const page=await files.run({action:'read_download',ref,index},{owner:'owner'})
      assert.equal(page.next,index+12000)
      assert.ok(page.next<=schema.index.maximum)
      const input=parse(JSON.stringify({action:'read_download',ref,index:page.next}),['read_download'])
      const next=await files.run(input,{owner:'owner'})
      if(index)assert.match(next.untrusted,/final-page/)
      else assert.equal(next.next,24000)
    }
    for(const index of [-1,1.5,Number.MAX_SAFE_INTEGER+1])
      assert.throws(()=>parse(JSON.stringify({action:'read_download',index}),['read_download']))
  }finally{fs.unlinkSync(file)}
})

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

test('浏览器预设逐级开放操作，保留内网、上传、外部标签和网页工具的独立授权',()=>{
  const {defaultsFor}=require('./browser/policy.cjs')
  const allow=name=>Object.keys(defaultsFor(name)).filter(k=>defaultsFor(name)[k]==='allow')
  assert.deepEqual(allow('read'),['read'])
  assert.equal(defaultsFor('read').write,'deny')
  assert.equal(defaultsFor('ask').write,'ask')
  assert.deepEqual(allow('auto'),['read','write'])
  assert.deepEqual(allow('full'),['read','write','download','debug','simulate','export'])
  for(const key of ['private','upload','external','mcp'])assert.equal(defaultsFor('full')[key],'ask')
  assert.throws(()=>defaultsFor('unknown'),/档位/)
})
