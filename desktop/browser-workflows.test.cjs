const test=require('node:test')
const assert=require('node:assert/strict')
test('用户限定单一本地站点时在创建任务前校验端口，不替换用户网址',()=>{
  const {checkLocalTarget}=require('./browser/tool.cjs')
  const msg='请打开 http://127.0.0.1:50396/job 。仅使用这个本地测试站点。'
  const input={action:'agent',url:'http://127.0.0.1:54321/job'}
  assert.throws(()=>checkLocalTarget(msg,input),/未启动/)
  assert.equal(input.url,'http://127.0.0.1:54321/job')
  checkLocalTarget(msg,{...input,url:'http://127.0.0.1:50396/second'})
  checkLocalTarget('比较两个站点 http://127.0.0.1:50396/job',input)
  assert.throws(()=>checkLocalTarget(msg,{action:'open_many',urls:[input.url]}),/未启动/)
  for(const action of ['tabs','observe','click','popup','extract','recover','external_read']){
    assert.equal(checkLocalTarget(msg,{action}),'http://127.0.0.1:50396')
    assert.equal(checkLocalTarget('比较两个站点 http://127.0.0.1:50396/job',{action}),undefined)
  }
})
test('本地站点限制同样约束已授权的外部标签和导入操作',async t=>{
  const {EventEmitter}=require('node:events')
  const win=new EventEmitter(),asks=[]
  const bridge=require('./browser/external.cjs').bridge(win,{ask:async(_,type,url)=>asks.push([type,url])})
  t.after(()=>bridge.stop())
  const ctx={owner:'test',valid:()=>true,siteOrigin:'http://127.0.0.1:50396'}
  const [port,token]=(await bridge.ui(ctx.owner,{cmd:'pair'})).split(' ')
  const tabs=[ctx.siteOrigin,'http://127.0.0.1:54321'].map((url,i)=>({id:String(i),url:url+'/',grantId:require('node:crypto').randomUUID(),granted:true}))
  const res=await fetch('http://127.0.0.1:'+port+'/pi',{method:'POST',body:JSON.stringify({tabs}),
    headers:{origin:'chrome-extension://'+'a'.repeat(32),'x-pi-pair':token}})
  assert.equal(res.status,200)
  await res.json()
  const quote={tab:'0',grantId:tabs[0].grantId,url:tabs[0].url,kind:'link'}
  assert.deepEqual(await bridge.quote(ctx.owner,quote,ctx.valid),{url:quote.url})
  await assert.rejects(bridge.quote('wrong',quote,ctx.valid))
  const poll=async reply=>(await fetch('http://127.0.0.1:'+port+'/pi',{method:'POST',body:JSON.stringify({tabs,reply}),
    headers:{origin:'chrome-extension://'+'a'.repeat(32),'x-pi-pair':token}})).json()
  const pending=bridge.quote(ctx.owner,{...quote,kind:'selection'},ctx.valid)
  await new Promise(resolve=>setImmediate(resolve))
  const cmd=await poll()
  assert.equal(cmd.op,'selection')
  await poll({id:cmd.id,data:{text:'片段',elements:[{}]}})
  assert.deepEqual(await pending,{url:quote.url,text:'片段'})
  assert.deepEqual((await bridge.run({action:'external_tabs'},ctx)).tabs,[])
  asks.length=0
  for(const x of tabs)bridge.ui(ctx.owner,{cmd:'grant',tab:x.id,grantId:x.grantId,url:x.url})
  assert.deepEqual((await bridge.run({action:'external_tabs'},ctx)).tabs.map(x=>x.tab),['0'])
  for(const action of ['external_read','external_action','external_import'])
    await assert.rejects(bridge.run({action,tab:'1'},ctx),/限定的本地站点/)
  assert.deepEqual(asks,[])
  assert.equal((await bridge.run({action:'external_import',tab:'0'},ctx)).url,tabs[0].url)
  tabs[0].grantId=require('node:crypto').randomUUID()
  await poll()
  assert.equal(bridge.ui(ctx.owner,{cmd:'grant',...quote})[0].allowed,false)
  await assert.rejects(bridge.quote(ctx.owner,quote,ctx.valid),/重新授权/)
  await assert.rejects(bridge.run({action:'external_read',tab:'0'},ctx),/未授权/)
  bridge.ui(ctx.owner,{cmd:'grant',...quote,grantId:tabs[0].grantId,readOnly:true})
  assert.equal(bridge.canRead(ctx.owner),true)
  t.mock.method(Date,'now',()=>Number.MAX_SAFE_INTEGER)
  assert.deepEqual(bridge.ui(ctx.owner,{cmd:'list'}),[])
  assert.equal(bridge.canRead(ctx.owner),false)
})
test('无痕参数不能隐式选择登录身份或覆盖当前身份',()=>{
  const {normalizeIdentity}=require('./browser/tool.cjs')
  for(const action of ['agent','open','open_many']){
    assert.deepEqual(normalizeIdentity({action,private:true}),{action,identity:'private'})
    assert.throws(()=>normalizeIdentity({action,private:false}),/冲突/)
    assert.throws(()=>normalizeIdentity({action,private:true,identity:'current'}),/冲突/)
  }
  assert.throws(()=>normalizeIdentity({action:'click',private:true}),/冲突/)
})
test('浏览器结果回传只发文字，不向模型提供可执行工具',()=>{
  const {scopeTools}=require('./browser/tool.cjs')
  for(const mode of [0,2]){
    const shared=[{name:'browser_use'}]
    const payload={tools:shared,tool_choice:'auto',parallel_tool_calls:true,config:{tools:shared,toolConfig:{}},messages:[]}
    scopeTools(payload,mode,true)
    assert.deepEqual(payload,{messages:[],config:{}})
    assert.equal(shared.length,1)
  }
})
test('普通聊天限制浏览器诊断参数且不修改编程模式的共享定义',()=>{
  const {scopeTools,actions}=require('./browser/tool.cjs')
  const parameters={properties:{action:{enum:actions}}}
  const fn={name:'browser_use',parameters}
  const payload={tools:[{function:fn},fn,{name:fn.name,input_schema:parameters}],config:{tools:[{functionDeclarations:[fn]}]}}
  scopeTools(payload,0)
  for(const schema of [payload.tools[0].function.parameters,payload.tools[1].parameters,payload.tools[2].input_schema,payload.config.tools[0].functionDeclarations[0].parameters]){
    assert.ok(schema.properties.action.enum.includes('network'))
    assert.ok(!schema.properties.action.enum.includes('body'))
  }
  assert.ok(parameters.properties.action.enum.includes('body'))
})
test('只将 wait_tasks 的超长整数等待压到上限，不改写目标或放宽其他动作校验',async()=>{
  const {Type}=await import('typebox')
  const {validateToolArguments}=await import('@earendil-works/pi-ai')
  let tool
  require('./browser/tool.cjs').register({registerTool:x=>{tool=x}},Type)
  const validate=args=>validateToolArguments(tool,{name:tool.name,arguments:tool.prepareArguments(args)})
  const input=Object.freeze({action:'wait_tasks',refs:['a','b'],timeout:300000})
  assert.deepEqual(validate(input),{...input,timeout:120000})
  assert.equal(input.timeout,300000)
  for(const timeout of [100,119999,120000])assert.deepEqual(validate({...input,timeout}),{...input,timeout})
  assert.deepEqual(validate({action:'wait_tasks'}),{action:'wait_tasks'})
  for(const timeout of [0,99,100.5,119999.5,120000.5,Number.MAX_SAFE_INTEGER+1])
    assert.throws(()=>validate({...input,timeout}),/timeout/)
  for(const action of ['click','wait','agent','wait_for_download'])
    assert.throws(()=>validate({action,timeout:120001}),/timeout/)
  assert.throws(()=>validate({...input,refs:Array(21).fill('a')}),/refs/)
  assert.throws(()=>validate({...input,action:'unknown'}),/action/)
})
test('未知等待条件和缺少匹配值必须在点击前拒绝',()=>{
  const {validateWait}=require('./browser/tool.cjs')
  for(const action of ['click','wait']){
    for(const until of ['核验码','text','no_text','visible','hidden','url','clickable','enabled'])
      assert.throws(()=>validateWait({action,until,text:' '}),e=>e.beforeDispatch===true)
    for(const until of ['response','popup','download','idle','stable',undefined])validateWait({action,until})
    validateWait({action,until:'text',text:'核验通过'})
  }
})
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
  assert.throws(()=>parse(JSON.stringify({action:'click',ref:'b',summary:'准备点击'}),['click']),/格式/)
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
test('仅浏览和站点写入受限时不推荐交互操作，可分页读取正文',()=>{
  const t={view:{webContents:{getURL:()=> 'https://example.test'}}}
  const j={mode:0,t}
  for(const policy of [{data:{preset:'read'},level:()=> 'allow'},{level:(_,type)=>type==='write'?'deny':'allow'}]){
    const ops=allowed(j,policy)
    for(const op of ['hover','focus','highlight','reveal','scroll','click','double_click','invoke','fill','answer_dialog','attach_files'])
      assert.ok(!ops.includes(op),op)
    for(const op of ['observe','extract'])assert.ok(ops.includes(op),op)
    assert.deepEqual(parse('{"action":"extract","index":3000}',ops),{action:'extract',index:3000})
  }
  assert.ok(allowed(j,{level:()=> 'allow'}).includes('scroll'))
  const read=allowed({...j,mode:2,canSee:true},{data:{preset:'read'},level:()=> 'allow'})
  for(const op of ['inspect','diagnostics','performance','responsive','manifest','assets','device','viewport','simulate','comparison','layout_source'])
    assert.ok(!read.includes(op),op)
  const child=allowed({...j,t:{...t,child:{origin:'https://child.test'}}},{level:(_,type,url)=>type==='write'&&url==='https://child.test'?'deny':'allow'})
  assert.ok(!child.includes('scroll')&&child.includes('extract'))
})
test('动态预算与重试分类',()=>{
  const s={steps:80,requests:120,minutes:10}
  assert.ok(budget(s,'批量分析').steps>budget(s,'取标题').steps)
  assert.equal(classify(Error('429 Retry-After: 6')).wait,6000)
  assert.equal(classify(Error('ECONNRESET')).kind,'网络中断')
  assert.equal(classify(Error('503')).kind,'服务端异常')
})
test('未执行点击不可完成，允许读取点击率和条件式指令',()=>{
  const {completionIssue}=require('./browser/scheduler.cjs')
  const check=(task,extra={})=>completionIssue({task,evidence:[],...extra},{summary:'成功'})
  assert.match(check('点击查询库存一次'),/执行记录/)
  for(const task of ['只查看点击统计，不要点击任何控件','跳过点击操作，看看点击统计','查看点击统计报表',
    '只看点击次数别点击任何东西','显示点击统计，不要执行点击',
    '只看点击统计不进行点击','仅看点击统计禁止执行任何点击','只看点击次数不进行任何点击',
    '仅看点击记录 不要进行双击','看一看点击分布，跳过执行点击',
    '只看点击统计信息，跳过所有点击操作','略过全部的双击','禁止进行任何一次点击','仅查看点击数，跳过 一切 单击',
    '仅显示点击记录统计，不进行点击操作','查看点击记录 12 对应的条目',
    '仅分析点击分布','跳过点击，只读取标题','查看点击统计并报告结果','只查看点击热力图'])
    assert.equal(check(task),undefined,task)
  for(const task of ['点击统计','请点击统计按钮','点击统计报表','先查看点击统计，再点击导出',
    '显示点击统计，不要执行点击，然后点击导出','点击次数最多的结果',
    '只看点击统计不进行点击，然后点击导出','只看标题再点击统计按钮','点击“只看点击统计不进行点击”',
    '点击所有按钮','跳过全部点击操作，然后点击导出','点击“跳过所有点击操作”','请执行一次点击',
    '点击记录 12 对应的条目','执行点击保存',
    '点击“点击统计”','请点击数量最多的那一项','不要点击取消，点击统计详情'])
    assert.match(check(task),/执行记录/,task)
  assert.match(check('点击查询库存一次，不点击其他按钮'),/执行记录/)
  for(const task of ['点击“未完成”','点击“特别优惠”','点击“不同意”','双击未读消息','点击确认后不要刷新','不要点击取消而要点击继续'])
    assert.match(check(task),/执行记录/,task)
  assert.match(check('读取页面',{criteria:'点击“不同意”'}),/执行记录/)
  for(const task of ['点击数字 1','请点击数量加号','请点击位置设置','先确认是否登录再点击保存',
    '请点击数据分析','点击记录详情','检查是否登录后点击确认','点击区域选择器','点击事件管理'])
    assert.match(check(task),/执行记录/,task)
  for(const task of ['查看点击数','统计点击次数','读取点击位置','检查是否点击保存','确认是否需要点击按钮',
    '查看点击事件记录','如果有数字键，点击数字 1','请勿点击位置设置'])
    assert.equal(check(task),undefined,task)
  for(const task of ['点击保存，然后检查是否保存成功','先点击下一页，如果有弹窗就关闭它','点击“可选项目”',
    '点击「是否同意」','点击可选项目','请点击“如果，若有”后检查','不要点击取消，然后点击保存',
    '点击按钮确认是否可用','Click save, then check if saved','如果出现弹窗请关闭，然后点击保存','检查是否可用，点击确认'])
    assert.match(check(task),/执行记录/,task)
  for(const task of ['请勿在此页面点击确认','仅当按钮可见时点击确认','仅当按钮可见时，点击确认',
    '禁止在网页上再次点击“确认”','如果找到，点击下一页','请不要在任何情况下双击确认','查看“点击保存”的说明',
    'If available, click next','仅仅读取，勿点击确认'])
    assert.equal(check(task),undefined,task)
  assert.match(check('双击打开文件',{didClick:true,evidence:[{action:'click'}]}),/执行记录/)
  assert.match(check('双击打开文件',{evidence:[{action:'double_click',verified:false}]}),/执行记录/)
  assert.match(check('点击保存',{evidence:[{action:'click',verified:false}]}),/执行记录/)
  assert.equal(check('双击打开文件',{didDoubleClick:true}),undefined)
  assert.equal(check('双击打开文件',{evidence:[{action:'double_click'}]}),undefined)
  assert.equal(check('点击查询库存一次',{didClick:true}),undefined)
  for(const task of ['读取点击率','查看按钮是否可点击','如果有更多结果，点击下一页','不要点击提交','打开并读取编号，不点击无关链接。','仅读取正文，切勿点击',
    '请勿点击确认按钮','请不要再次点击确认','禁止双击','别点击未完成','未点击确认',"Don't click confirm",'Click next if available'])
    assert.equal(check(task),undefined)
  assert.match(completionIssue({task:'获取标题',evidence:[]},{summary:'工具不可用',completed:false}),/未完成/)
})
test('仅在从未派发写入时纠正独立模型对工具不可用的误判',async()=>{
  for(const summary of ['浏览器工具不可用','当前会话未提供浏览器或页面操作工具'])for(const changed of [false,true]){
    const j={changed,t:{view:{webContents:{getURL:()=> 'https://example.test'}}},task:'点击查询',data:[],evidence:[],requests:0,
      budget:{requests:3,ms:60000},timeout:10,errors:[],controller:new AbortController(),
      plan:async s=>JSON.parse(s).previousError?'{"action":"click","ref":"target"}':JSON.stringify({completed:false,summary})}
    const result=await decide(j,{elements:[{role:'button',inView:true,ref:'target'}]},{level:()=> 'allow'},null,()=>{},()=>{})
    assert.equal(result.action,changed?undefined:'click')
    assert.equal(j.requests,changed?1:2)
  }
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
test('网址脱敏可能吞掉摘要时只重写结果，不执行第二次点击或回传原网址',async()=>{
  const prompts=[]
  const answers=['{"summary":"见 https://example.test/list?token=hidden，编号是 A123"}','{"action":"click","ref":"stale"}','{"summary":"编号是 A123"}']
  const j={t:{epoch:1,version:1,view:{webContents:{getURL:()=> 'https://example.test'}}},task:'取编号',data:[],evidence:[],requests:0,
    budget:{requests:3,ms:60000},timeout:10,errors:[],controller:new AbortController(),
    plan:async p=>{prompts.push(JSON.parse(p));return answers.shift()}}
  const result=await decide(j,{text:'A123'},{level:()=> 'allow'},()=>assert.fail('不得再次操作页面'),()=>{},()=>{})
  assert.equal(result.summary,'编号是 A123')
  assert.equal(j.requests,3)
  for(const p of prompts.slice(1)){
    assert.deepEqual(p.allowed,['handoff'])
    assert.doesNotMatch(JSON.stringify(p),/token=hidden/)
    assert.match(p.previousError,/脱敏/)
  }
})
test('已观察的网址和原文连写时仅分隔已核对结果，仍移除网址路径',async()=>{
  const url='https://example.test/page'
  const j={url,t:{epoch:1,version:1,view:{webContents:{getURL:()=>url}}},task:'取编号',data:[],evidence:[],requests:0,
    budget:{requests:1,ms:60000},timeout:10,errors:[],controller:new AbortController(),
    plan:async()=>JSON.stringify({summary:url+'，编号1234。'})}
  const result=await decide(j,{text:'编号1234'},{level:()=> 'allow'},null,()=>{},()=>{})
  assert.equal(require('./browser/page.cjs').clean(result.summary),'https://example.test ，编号1234。')
})
test('摘要中的固定标签和编号可由可见原文核对，禁止猜测编号或拆出私密路径',async()=>{
  const url='https://example.test/page'
  for(const [page,token,text,expected] of [
    [url,url+'，页面编号为abcd1234。','已保存 abcd1234',1],
    [url,url+'，编号：A1234','编号是 A1234',1],
    [url,url+'，编号：A1234','编号是 XA1234Z',2],
    [url,url+'，编号：A1234','没有编号',2],
    [url,url+'?secret=value，编号：A1234','A1234',2],
    [url+'#secret',url+'#secret，编号：A1234','A1234',2],
    [url,'https://other.test/page，编号：A1234','A1234',2],
    [url,url+'，编号：A1234额外正文','A1234',2]
  ]){
    const j={url:page,t:{epoch:1,version:1,view:{webContents:{getURL:()=>page}}},task:'保存并读取编号',didClick:true,
      data:[],evidence:[],requests:0,budget:{requests:2,ms:5000},timeout:5,errors:[],controller:new AbortController(),
      plan:async raw=>{
        const p=JSON.parse(raw)
        assert.match(p.summaryFormat,/省略网址/)
        if(j.requests===1)return JSON.stringify({summary:token})
        assert.deepEqual(p.allowed,['handoff'])
        assert.doesNotMatch(raw,/secret|other\.test|额外正文/)
        return JSON.stringify({summary:'重新核对结果'})
      }}
    const result=await decide(j,{text},{level:()=> 'allow'},()=>assert.fail('仅重排摘要'),()=>{},()=>{})
    assert.equal(j.requests,expected,token)
    assert.equal(result.summary,expected===1?token.replace(page,page+' '):'重新核对结果')
  }
})
test('无进展复核仅允许返回有依据的总结或交还',async()=>{
  let request
  const j={t:{epoch:1,version:1},task:'取标题',data:[],evidence:[],requests:0,budget:{requests:3,ms:60000},
    timeout:10,errors:[],controller:new AbortController(),plan:async p=>{request=JSON.parse(p);return '{"action":"handoff"}'}}
  const result=await decide(j,{title:'示例'},{},null,()=>{},()=>{},true)
  assert.deepEqual(request.allowed,['handoff'])
  assert.match(request.review,/证据/)
  assert.equal(result.action,'handoff')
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
  const query={...row,query:{click:'***',page:'2'}}
  assert.ok(matches(query,{text:'/list?click&page=2'},9))
  for(const text of ['/list?hover','/list?page=3','/list?click=***','/list?click=secret','/list?toString'])
    assert.ok(!matches(query,{text},9))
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

test('点击等待下载忽略元素引用，独立等待保留下载 ID 和任务范围',async()=>{
  const {wait}=require('./browser/interactions.cjs')
  const row={owner:'a',job:'j',tab:'t',time:10,status:'已完成'}
  const files=registry(null,[{...row,time:9},{...row,tab:'b'},{...row,owner:'b'},{...row,job:'k'},
    {...row,id:'first'},{...row,id:'second'}],new Map())
  const t={guard(){},cancelled:()=>false,id:'t',owner:'a',job:{id:'j'},beforeTime:10,view:{},files}
  const a={action:'click',ref:'button',until:'download',timeout:300}
  assert.equal((await wait(t,a)).id,'first')
  assert.equal((await wait(t,{...a,action:'wait',ref:'second'})).id,'second')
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
