const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {spawn}=require('node:child_process')
const {createProviders}=require('./providers.cjs')
const prompts=require('./system-prompts.cjs')

test('固定思考模型忽略旧配置中多余的关闭档，不影响可切换模型',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-fixed-effort-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const store=createProviders(dir,{})
  await store.save({protocol:'gpt',name:'test',url:'http://127.0.0.1:12345',models:[
    {id:'required',thinkingControl:'fixed',supportedLevels:['off','high']},
    {id:'optional',thinkingControl:'toggle',supportedLevels:['off','high']}
  ]})
  const [required,optional]=(await store.runtime())[0].config.models
  assert.equal(required.thinkingLevelMap.off,null)
  assert.equal(optional.thinkingLevelMap.off,undefined)
  assert.deepEqual(store.list()[0].models.map(m=>m.supportedLevels),[['high'],['off','high']])
})

test('mode prompts distinguish disabled, custom and native settings',()=>{
  const entries=prompts.validate(prompts.defaults)
  assert.equal(prompts.resolve(undefined,0),'')
  assert.equal(prompts.resolve(undefined,1),entries[1].text)
  assert.equal(prompts.resolve(undefined,2),null)
  entries[0].enabled=true
  assert.throws(()=>prompts.validate(entries),/填写/)
  entries[0].text='custom'
  entries[1].enabled=false
  entries[2].native=false
  entries[2].text='code'
  assert.deepEqual([0,1,2].map(i=>prompts.resolve(prompts.validate(entries),i)),['custom','','code'])
  assert.throws(()=>prompts.validate(entries.slice(0,2)),/无效/)
})

test('automatic suffix, manual paths, saved addresses and key reuse',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-suffix-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const urls=[]
  const store=createProviders(dir,{
    encryptStringAsync:async s=>Buffer.from(s),decryptStringAsync:async b=>({result:b.toString()}),
    isAsyncEncryptionAvailable:async()=>true
  },async url=>{
    urls.push(url)
    return Response.json({models:[],data:[],choices:[{message:{content:'OK'}}],content:[{type:'text',text:'OK'}],candidates:[{content:{parts:[{text:'OK'}]}}]})
  })
  for(const [protocol,suffix,route] of [['gpt','/v1','/chat/completions'],['claude','/v1','/messages'],['gemini','/v1beta','/models/demo:generateContent']]){
    const url='https://example.org/gateway/'
    const args={protocol,url,name:protocol,autoSuffix:true,models:['demo']}
    await assert.rejects(store.discover({...args,url:''}),/有效的接口地址/)
    const id=await store.save({...args,key:'secret'})
    assert.equal(store.list().find(p=>p.id===id).url,url)
    for(const [input,on,expected] of [[url,true,suffix],[url+suffix.slice(1),true,suffix],[url+'v2',true,'/v2'],[url,false,'']]){
      const data={...args,id,url:input,autoSuffix:on,key:'secret'}
      await store.discover(data)
      await store.test({...data,model:{id:'demo'}})
      const base=url.slice(0,-1)+expected
      assert.deepEqual(urls.slice(-2),[base+'/models',base+route])
    }
    await store.save({...args,id,autoSuffix:false})
    const saved=store.list().find(p=>p.id===id)
    assert.equal(saved.autoSuffix,false)
    await store.discover(saved)
    assert.equal(urls.at(-1),url+'models')
    await assert.rejects(store.discover({...saved,url:'https://other.example.org'}),/密钥/)
  }
})

test('discover, save, select and stream from all three protocols', {timeout:30000},async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-protocols-'))
  const requests=[]
  const server=require('node:http').createServer(async(req,res)=>{
    let body=''
    for await(const chunk of req)body+=chunk
    const pathname=new URL(req.url,'http://localhost').pathname
    const key=req.headers['x-api-key']||req.headers['x-goog-api-key']||req.headers.authorization?.slice(7)
    if(req.method==='GET'){
      const pages={
        '/v1/models':{data:[{id:key}]},
        '/v1beta/models':{models:[{name:'models/'+key},{name:'models/embed',supportedGenerationMethods:['embedContent']}]}
      }
      return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(pages[pathname]))
    }
    requests.push({pathname,body:JSON.parse(body),key})
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    const send=data=>res.write((data.type?'event: '+data.type+'\n':'')+'data: '+JSON.stringify(data)+'\n\n')
    if(pathname==='/v1/messages'||pathname==='/proxy/messages'){
      send({type:'message_start',message:{id:'a',role:'assistant',content:[],usage:{input_tokens:1,output_tokens:0}}})
      send({type:'content_block_start',index:0,content_block:{type:'text',text:''}})
      send({type:'content_block_delta',index:0,delta:{type:'text_delta',text:key}})
      send({type:'content_block_stop',index:0})
      send({type:'message_delta',delta:{stop_reason:'end_turn'},usage:{output_tokens:1}})
      send({type:'message_stop'})
    }else if(pathname==='/v1beta/models/demo:streamGenerateContent'){
      send({candidates:[{index:0,content:{role:'model',parts:[{text:key}]},finishReason:'STOP'}]})
    }else if(pathname==='/v1/responses'){
      const item={type:'message',role:'assistant',id:'msg',content:[]}
      send({type:'response.created',response:{id:'res',model:'demo'}})
      send({type:'response.output_item.added',output_index:0,item})
      const part={type:'output_text',text:'',annotations:[]}
      send({type:'response.content_part.added',output_index:0,content_index:0,part})
      send({type:'response.output_text.delta',output_index:0,content_index:0,delta:'response-test'})
      send({type:'response.output_item.done',output_index:0,item:{...item,content:[{...part,text:'response-test'}]}})
      send({type:'response.completed',response:{status:'completed'}})
    }else if(pathname==='/v1/chat/completions'){
      send({id:'a',model:'demo',object:'chat.completion.chunk',choices:[{index:0,delta:{role:'assistant',content:key},finish_reason:'stop'}]})
      res.write('data: [DONE]\n\n')
    }
    res.end()
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>{server.close();fs.rmSync(dir,{recursive:true,force:true,maxRetries:3})})
  const store=createProviders(dir,{
    encryptStringAsync:async s=>Buffer.from(s),decryptStringAsync:async b=>({result:b.toString()}),
    isAsyncEncryptionAvailable:async()=>true
  },fetch)
  const ids=['gpt','claude','gemini'],url='http://127.0.0.1:'+server.address().port
  const keys={}
  for(const id of ids){
    keys[id]=await store.save({protocol:id,name:id,key:id+'-test',url,models:['demo']})
    assert.deepEqual(await store.discover({id:keys[id],protocol:id,url}),[id+'-test'])
    await assert.rejects(store.discover({id:keys[id],protocol:id,url:url+'/changed'}),/密钥/)
  }
  await assert.rejects(store.save({protocol:'gpt',name:'empty',url,models:[{id:'demo',supportedLevels:[]}]}),/至少选择/)
  keys.response=await store.save({protocol:'gpt',name:'second',url,models:[{id:'demo',api:'responses',supportedLevels:['medium','xhigh']}]})
  keys.manual=await store.save({protocol:'claude',name:'custom',url:url+'/proxy',autoSuffix:false,key:'manual-test',models:['demo']})
  const oauth='sk-ant-oat-mock'
  keys[oauth]=await store.save({protocol:'claude',name:'local-oauth',url,key:oauth+'-test',models:['demo']})
  const match=require('./matcher.js')(require('./catalog.cjs').createCatalog(dir).records())
  const reviewed=['kimi-k2.7-code','kimi-k2.7-code-highspeed','kimi-for-coding-highspeed','nova-2-pro-v1',
    'glm-4.6v','glm-4.6v-flash','glm-5-turbo','glm-5v-turbo','humain-m3-research-preview',
    'agnes-2.5-flash','agnes-2.5-pro-alpha','agnes-3.0-flash']
  const reviewedId=await store.save({protocol:'gpt',name:'reviewed',url,key:'local-test',models:reviewed.map(id=>match(id,'gpt'))})
  const providers=await store.runtime()
  const child=spawn('node_modules/node-win-x64/bin/node.exe',[
    'node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js','--mode','rpc',
    '--no-extensions','--no-tools','--no-context-files','--no-mcp','--no-skills','--no-session',
    '-e',path.resolve('desktop/provider-extension.mjs')
  ],{stdio:['pipe','pipe','inherit','ipc'],env:{...process.env,PI_CODING_AGENT_DIR:dir}})
  t.after(()=>child.kill())
  const {once}=require('node:events')
  assert.equal((await once(child,'message'))[0],'providers')
  child.send(providers)
  const events=require('node:readline').createInterface({input:child.stdout})[Symbol.asyncIterator]()
  async function until(type){
    for(;;){
      const {value,done}=await events.next()
      assert.ok(!done)
      const e=JSON.parse(value)
      if(e.type==='response')assert.ok(e.success,e.error)
      if(e.type===type)return e
    }
  }
  for(const id of [...ids,oauth,'manual','response']){
    child.stdin.write(JSON.stringify({type:'set_model',provider:'desktop-'+keys[id],modelId:'demo'})+'\n')
    await until('response')
    if(id==='response'){
      child.stdin.write('{"type":"get_available_thinking_levels"}\n')
      assert.deepEqual((await until('response')).data.levels,['medium','xhigh'])
    }
    child.stdin.write(JSON.stringify({type:'set_thinking_level',level:id==='response'?'xhigh':'off'})+'\n')
    await until('response')
    for(const prompt of ['only-this-prompt-'+id,'']){
      const ack=once(child,'message')
      child.send({type:'set',id,prompt})
      assert.deepEqual((await ack)[0],{type:'prompt-response',id})
      child.stdin.write(JSON.stringify({type:'prompt',message:'Hello'})+'\n')
      let e
      do{e=await until('message_end')}while(e.message.role!=='assistant')
      assert.equal(e.message.content[0]?.text,id+'-test',e.message.errorMessage)
      await until('agent_settled')
      const {body}=requests.at(-1)
      const instructions=(body.messages??body.input??[]).filter(m=>['system','developer'].includes(m.role))
      for(const key of ['instructions','system','system_instruction','systemInstruction']){
        if(key in body)instructions.push(body[key])
      }
      if(prompt){
        assert.equal(instructions.length,1,id)
        assert.ok(JSON.stringify(instructions).includes(prompt),id)
        assert.doesNotMatch(JSON.stringify(instructions),/You are Claude Code/)
      }else assert.deepEqual(instructions,[],id)
      assert.doesNotMatch(JSON.stringify(body),/coding assistant running inside pi|Current working directory/i)
    }
  }
  assert.equal(requests.at(-3).pathname,'/proxy/messages')
  assert.equal(requests.at(-1).pathname,'/v1/responses')
  assert.equal(requests.at(-1).body.reasoning?.effort,'xhigh')
  assert.equal(requests.at(-1).key,undefined)
  for(const modelId of reviewed){
    const fixed=/^(kimi-|nova-)/.test(modelId)
    child.stdin.write(JSON.stringify({type:'set_model',provider:'desktop-'+reviewedId,modelId})+'\n')
    await until('response')
    child.stdin.write('{"type":"get_available_thinking_levels"}\n')
    assert.deepEqual((await until('response')).data.levels,fixed?['high']:['off','high'],modelId)
    for(const level of fixed?['high']:['off','high']){
      child.stdin.write(JSON.stringify({type:'set_thinking_level',level})+'\n')
      await until('response')
      child.stdin.write('{"type":"prompt","message":"Hello"}\n')
      await until('agent_settled')
      const {body}=requests.at(-1)
      assert.equal(body.model,modelId)
      assert.equal(body.reasoning_effort,undefined,modelId)
      if(fixed)assert.equal(body.thinking,undefined,modelId)
      else if(modelId.startsWith('agnes-'))assert.equal(body.chat_template_kwargs?.enable_thinking,level==='high',modelId)
      else assert.equal(body.thinking?.type,level==='high'?'enabled':'disabled',modelId)
    }
  }
})

test('旧模型列表和旧备份保留排列，新提供商自动排序，显式设置优先',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-order-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const store=createProviders(dir,{})
  const args={name:'legacy',protocol:'gpt',url:'http://localhost:9900/v1',models:['z','a']}
  const id=await store.save(args)
  assert.equal(store.list()[0].manualOrder,false)
  const file=path.join(dir,'providers.json'),data=JSON.parse(fs.readFileSync(file,'utf8'))
  delete data[0].manualOrder
  fs.writeFileSync(file,JSON.stringify(data))
  assert.equal(store.list()[0].manualOrder,true)
  await store.save({...args,id})
  assert.equal((await store.runtime())[0].manualOrder,true)
  await store.save({...args,id,manualOrder:false})
  assert.equal(store.list()[0].manualOrder,false)
  const imported=await store.prepareImport({providers:data},{includeProviders:true,overwrite:true})
  imported.commit()
  assert.equal(store.list()[0].manualOrder,true)
  assert.deepEqual(store.list()[0].models.map(m=>m.id),['z','a'])
})
test('empty list, migration, multiple providers, sorting, disabled state and probes',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-provider-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const calls=[]
  const store=createProviders(dir,{decryptStringAsync:async()=>({result:'legacy-key'})},async(url,req)=>{
    calls.push({url,req})
    return Response.json({choices:[{message:{content:'OK'}}],output:[{type:'message',content:[{type:'output_text',text:'OK'}]}],content:[{type:'text',text:'OK'}],candidates:[{content:{parts:[{text:'OK'}]}}]})
  })
  assert.deepEqual(store.list(),[])
  const url='http://localhost:9900/v1'
  fs.writeFileSync(path.join(dir,'providers.json'),JSON.stringify({gpt:{baseUrl:url,secret:'abc',models:['demo']}}))
  assert.equal((await store.runtime())[0].provider,'desktop-gpt')
  const args={protocol:'gpt',name:'Proxy',api:'responses',url,models:[]}
  const id=await store.save(args)
  assert.equal((await store.runtime()).length,1)
  await store.save({...args,id,models:[{id:'b',images:false},{id:'a',api:'chat'}]})
  await store.save({order:[id,'gpt']})
  assert.deepEqual(store.list().map(p=>p.id),[id,'gpt'])
  const first=(await store.runtime())[0].config.models
  assert.deepEqual(first.map(m=>m.api),['openai-responses','openai-completions'])
  assert.deepEqual(first[0].input,['text'])
  await store.save({id,toggle:true})
  assert.equal((await store.runtime()).length,1)
  assert.equal(store.list()[0].models.length,2)
  await store.save({id,remove:true})
  assert.equal(store.list().length,1)
  await store.test({...args,model:{id:'demo'}})
  await store.test({...args,model:{id:'demo',api:'chat'}})
  await store.test({...args,protocol:'claude',model:{id:'demo'}})
  await store.test({...args,protocol:'gemini',model:{id:'demo'}})
  assert.deepEqual(calls.map(c=>c.url),['/responses','/chat/completions','/messages','/models/demo:generateContent'].map(s=>url+s))
  for(const {req} of calls)assert.equal(req.headers.Authorization,undefined)
})

test('提供商计费规则保存、覆盖、重置和备份恢复',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-billing-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const store=createProviders(dir,{}),billing={mode:'multiply',multiplier:1.8}
  const id=await store.save({protocol:'gpt',name:'test',url:'http://127.0.0.1:12345',billing,models:[{id:'m'}]})
  const [p]=store.list()
  assert.deepEqual(p.billing,billing)
  const data=await store.backup(false)
  assert.ok(p.ratesFrom>0)
  await assert.rejects(store.save({...p,billing:{mode:'custom',price:{input:1,currency:'EUR'}}}),/币种/)
  await assert.rejects(store.save({...p,billing:{mode:'multiply',multiplier:0}}),/计费规则/)
  await assert.rejects(store.save({...p,billing:{mode:'custom',price:{input:-1}}}),/单价/)
  await store.save({...p,billing:null})
  assert.equal(store.list()[0].billing,undefined)
  const plan=await store.prepareImport(data,{includeProviders:true,overwrite:true,restore:true})
  plan.commit()
  assert.equal(store.list()[0].id,id)
  assert.deepEqual(store.list()[0].billing,billing)
})

test('提供商能力与单模型覆盖分层，恢复后自动匹配数据不丢失',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-model-cap-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const store=createProviders(dir,{})
  const capabilities={contextWindow:64000,maxTokens:4000,images:false,supportedLevels:['low','high']}
  await store.save({protocol:'gpt',name:'test',url:'http://127.0.0.1:12345',capabilities,
    models:[{id:'a',manual:[],images:true,contextWindow:32000,maxTokens:2000},
      {id:'b',images:true,manual:['images','contextWindow','supportedLevels'],supportedLevels:['off'],contextWindow:20000,maxTokens:1000},
      {id:'legacy',images:false,supportedLevels:['off'],contextWindow:12000,maxTokens:500}]})
  const [p]=store.list()
  assert.equal(p.models[0].images,true)
  const [r]=await store.runtime()
  const [a,b]=r.config.models
  assert.deepEqual(a.input,['text'])
  assert.deepEqual(b.input,['text','image'])
  assert.deepEqual(r.levels,['low','off','off'])
  assert.equal(r.config.models[2].contextWindow,12000)
  assert.deepEqual([a.contextWindow,b.contextWindow,a.maxTokens,b.maxTokens],[64000,20000,4000,4000])
  assert.equal(store.visionModels().length,1)
  await assert.rejects(store.save({...p,capabilities:{maxTokens:33000}}),/最大输出/)
  await store.save({...p,capabilities:{}})
  const restored=(await store.runtime())[0].config.models[0]
  assert.deepEqual(restored.input,['text','image'])
  assert.equal(restored.contextWindow,32000)
  assert.equal(restored.maxTokens,2000)
  const mixed={...store.list()[0],capabilities:{contextWindow:64000},models:[{...p.models[0],manual:['maxTokens'],maxTokens:40000}]}
  await store.save(mixed)
  assert.equal((await store.runtime())[0].config.models[0].maxTokens,40000)
  await assert.rejects(store.save({...store.list()[0],capabilities:{}}),/最大输出/)
})

test('设置页获取模型与连接测试按服务隔离临时请求标识',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-probe-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const ids=new Set()
  const store=createProviders(dir,{},async(url,{headers,redirect})=>{
    assert.equal(redirect,'error')
    assert.equal(headers.Authorization,'Bearer synthetic')
    const id=headers['x-opencode-session']
    if(new URL(url).origin==='https://api.91vip.cloud'){
      assert.match(id,/^[a-f0-9-]{36}$/)
      assert.match(headers['user-agent'],/^Pi-Desktop\//)
      ids.add(id)
    }else{
      assert.equal(id,undefined)
      assert.equal(headers['user-agent'],undefined)
    }
    return Response.json({data:[{id:'demo'}],choices:[{message:{content:'OK'}}]})
  })
  for(const host of ['api.91vip.cloud','api.91vip.cloud.example.org']){
    const args={protocol:'gpt',url:'https://'+host+'/v1',key:'synthetic'}
    await store.discover(args)
    await store.test({...args,model:{id:'demo'}})
  }
  assert.equal(ids.size,2)
})

test('连接测试拒绝空回复和仅包含思考内容的响应',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-empty-probe-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const store=createProviders(dir,{},async()=>Response.json({
    choices:[{message:{content:' ',reasoning_content:'thinking'},finish_reason:'length'}],
    output:[{type:'reasoning',content:[{text:'thinking'}]}],
    content:[{type:'thinking',thinking:'thinking'}],
    candidates:[{content:{parts:[{thought:true,text:'thinking'}]}}]
  }))
  for(const [protocol,api] of [['gpt','chat'],['gpt','responses'],['claude'],['gemini']])
    await assert.rejects(store.test({protocol,api,url:'https://example.org',model:{id:'demo'}}),/文本回复/)
})

test('延迟保存和已准备的导入不能恢复已清除的密钥',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-provider-race-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const wait=Promise.withResolvers(),entered=Promise.withResolvers()
  const store=createProviders(dir,{
    isAsyncEncryptionAvailable:async()=>true,
    encryptStringAsync:async value=>Buffer.from(value),
    decryptStringAsync:async value=>{entered.resolve();await wait.promise;return {result:value.toString()}}
  })
  const args={name:'test',protocol:'gpt',url:'https://example.org/v1',models:['demo']}
  const id=await store.save({...args,key:'synthetic'})
  const [editor]=store.list()
  const plan=await store.prepareImport(await store.backup(false),{includeProviders:true,overwrite:true})
  const stale=store.save({...args,id})
  await entered.promise
  await store.save({...args,id,clearKey:true,enabled:false})
  wait.resolve()
  await assert.rejects(stale,/已变化/)
  assert.throws(()=>plan.commit(),/已变化/)
  await assert.rejects(store.save(editor),/已变化/)
  const [item]=store.list()
  assert.equal(item.hasKey,false)
  assert.equal(item.enabled,false)
})

test('明确拒绝、推理片段和失败状态不作为连接成功',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-refused-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  for(const [protocol,api,result] of [
    ['gpt','chat',{choices:[{finish_reason:'error',message:{content:'partial'}}]}],
    ['gpt','chat',{choices:[{message:{content:[{type:'reasoning',text:'partial'}]}}]}],
    ['gpt','responses',{status:'failed',output:[{type:'message',content:[{text:'partial'}]}]}],
    ['gemini',null,{candidates:[{finishReason:'SAFETY',content:{parts:[{text:'partial'}]}}]}]
  ]){
    const store=createProviders(dir,{},async()=>Response.json(result))
    await assert.rejects(store.test({protocol,api,url:'https://example.org',model:{id:'demo'}}),/文本回复/)
  }
})

test('模型列表仅对明确缺少工具支持的条目启用仅讨论',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-tools-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const store=createProviders(dir,{},async()=>({ok:true,json:async()=>({data:[
    {id:'plain',supported_parameters:['temperature']},{id:'unknown'},{id:'agent',supported_parameters:['tools']}
  ]})}))
  const arg={protocol:'gpt',name:'fixture',url:'http://127.0.0.1:12345'}
  const details=await store.discover({...arg,details:true})
  assert.deepEqual(details.noTools,['plain'])
  assert.deepEqual(await store.discover(arg),details.ids)
  await store.save({...arg,models:[{id:'plain',tools:false},{id:'unknown'}]})
  assert.equal(store.list()[0].models[0].tools,false)
  assert.deepEqual((await store.runtime())[0].noTools,['plain'])
})
