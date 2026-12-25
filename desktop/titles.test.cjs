const test=require('node:test'),assert=require('node:assert/strict')
const http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {createTitles,question,clean}=require('./titles.cjs')
const {layout}=require('./ux-rules.js')
const {createProviders}=require('./providers.cjs')
const model={provider:'desktop-1',id:'tiny',api:'openai-completions',baseUrl:'http://127.0.0.1:12345/v1'}

test('会话标题只读取已校验的提问范围，跳过纯附件并限制字符数',()=>{
  const q='正文\n\n附件 普通文字',file={name:'secret.txt',body:'private'}
  assert.equal(question(q+'\n\n附件 secret.txt\nprivate',layout(q,[file])),q)
  assert.equal(question('隐藏',null),'')
  const stub='请分析附件。'
  assert.equal(question(stub,layout(stub,[file])),'')
  assert.equal(question(stub,layout(stub,[{name:'private',image:'image'}])),'')
  const long='🎵'.repeat(2100)
  assert.equal(question(long,layout(long,[])),'🎵'.repeat(2000))
})
test('标题清理剔除思考内容、引号和前缀，拒绝多行、空白和超长输出',()=>{
  assert.equal(clean('<think>内文\n内容</think>\n标题：“算法导论”'),'算法导论')
  for(const v of [null,'\t','标题：','###','<think>未结束','回答\n下一行','长'.repeat(43)])assert.equal(clean(v),'')
})
function setup(generate){
  const chat={id:'abc',title:'原始标题'}
  const library={chats:[chat]}
  const service=createTitles({library,save(){},rename(c,title){c.title=title},locked:()=>false,generate})
  service.configure(model)
  const prepare=()=>service.prepare(chat,model,'提问',layout('提问',[]))
  return {service,chat,library,prepare}
}
test('自动标题将原会话 ID 传给独立请求',async()=>{
  const calls=[]
  const {service,prepare}=setup(async data=>{calls.push(data.sessionId)})
  await service.run(prepare(),async()=>({sessionId:'pi-original'}))
  assert.deepEqual(calls,['pi-original'])
})
test('标题偏好绑定提供商、模型、协议与地址，关闭时停止发送',()=>{
  const {service,prepare}=setup()
  assert.ok(prepare())
  for(const k of ['provider','id','api','baseUrl'])assert.equal(service.matches({...model,[k]:'changed'}),false)
  service.configure(null)
  assert.equal(prepare(),undefined)
})
test('改名、删除、关闭和变更标题模型时忽略迟到结果，异常保留原名',async()=>{
  for(const state of ['manual','remove','disable','change','failure']){
    const {service,prepare,chat,library}=setup(async()=>{
      if(state==='manual')chat.title='手动'
      if(state==='remove')library.chats=[]
      if(state==='disable')service.configure(null)
      if(state==='change')service.configure({...model,id:'other'})
      if(state==='failure')throw Error('offline')
      return {text:'迟到标题'}
    })
    await service.run(prepare(),async()=>({}))
    assert.equal(chat.title,state==='manual'?'手动':'原始标题')
  }
})
test('标题工作线程复用自定义服务地址和请求头，不发送占位密钥或工具',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-title-provider-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const requests=[]
  const server=http.createServer(async(req,res)=>{
    let body=''
    for await(const chunk of req)body+=chunk
    requests.push({body:JSON.parse(body),headers:req.headers,url:req.url})
    res.writeHead(200,{'content-type':'text/event-stream'})
    for(const [delta,finish_reason] of [[{role:'assistant',content:'标题结果'},null],[{},'stop']])
      res.write('data: '+JSON.stringify({id:'title',object:'chat.completion.chunk',model:'tiny',choices:[{index:0,delta,finish_reason}]})+'\n\n')
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  const providers=createProviders(dir,{})
  const id=await providers.save({protocol:'gpt',name:'local',url:'http://127.0.0.1:'+server.address().port,models:[{id:'tiny',supportedLevels:['off']}]})
  const [custom]=await providers.runtime('desktop-'+id)
  const target={...model,provider:custom.provider,baseUrl:custom.config.baseUrl}
  const {service,chat}=setup()
  service.configure(target)
  const task=service.prepare(chat,target,'仅提问',layout('仅提问',[]))
  await service.run(task,async()=>({custom,env:{...process.env,PI_CODING_AGENT_DIR:dir},headers:{'X-Label':'test'}}))
  assert.equal(requests.length,1)
  assert.equal(requests[0].url,'/v1/chat/completions')
  assert.equal(requests[0].headers.authorization,undefined)
  assert.equal(requests[0].headers['x-label'],'test')
  assert.equal(requests[0].body.model,'tiny')
  assert.ok(!requests[0].body.tools?.length)
  assert.equal(chat.title,'标题结果')
})

test('附件读取后下一轮超出窗口，保留第一轮用量且不计入未发送的请求',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-side-usage-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  let sent=0
  const file={path:'pi-attachment:/table.txt',body:'表'.repeat(8192)}
  const server=http.createServer((req,res)=>{
    sent++;req.resume()
    const tool_calls=[{index:0,id:'read',type:'function',function:{name:'read_attachment',arguments:JSON.stringify({path:file.path})}}]
    res.writeHead(200,{'content-type':'text/event-stream'})
    for(const [delta,finish_reason] of [[{role:'assistant',tool_calls},null],[{},'tool_calls']])
      res.write('data: '+JSON.stringify({id:'step',object:'chat.completion.chunk',model:'tiny',choices:[{index:0,delta,finish_reason}],
        usage:finish_reason?{prompt_tokens:111,completion_tokens:22,total_tokens:133}:undefined})+'\n\n')
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  t.after(()=>server.close())
  const providers=createProviders(dir,{}),steps=[]
  const id=await providers.save({protocol:'gpt',name:'local',url:'http://127.0.0.1:'+server.address().port,models:[{id:'tiny',supportedLevels:['off']}]})
  const [custom]=await providers.runtime('desktop-'+id)
  await assert.rejects(require('./side-request.cjs').run({
    kind:'plan',message:'参考 @'+file.path,attachments:[file],history:[],budget:{limit:4096,reserve:512},
    model:{...model,provider:custom.provider,baseUrl:custom.config.baseUrl},custom,env:{...process.env,PI_CODING_AGENT_DIR:dir},
    signal:AbortSignal.timeout(15000),record:m=>steps.push(m.usage.totalTokens)
  }),/窗口/)
  assert.equal(sent,1)
  assert.deepEqual(steps,[133])
})
test('多个新会话排队生成标题，等待期间取消的会话不会发起请求',async()=>{
  const library={chats:[]},calls=[],release=[]
  const service=createTitles({library,save(){},rename(c,title){c.title=title},locked:()=>false,
    generate:({text})=>new Promise(done=>{calls.push(text);release.push(()=>done({text}))})})
  service.configure(model)
  const work=Array.from({length:5},(_,i)=>{
    const chat={id:'chat'+i,title:'原名'},text='标题'+i
    library.chats.push(chat)
    return service.run(service.prepare(chat,model,text,layout(text,[])),async()=>({}))
  })
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(calls.length,3)
  service.cancel('chat3')
  release[0]()
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(calls,['标题0','标题1','标题2','标题4'])
  for(const end of release.slice(1))end()
  await Promise.all(work)
  assert.deepEqual(library.chats.map(c=>c.title),['标题0','标题1','标题2','原名','标题4'])
})
