const test=require('node:test')
const assert=require('node:assert/strict')
const {version}=require('../package.json')
const {applySessionHeaders}=require('./provider-headers.cjs')
const baseUrl='https://api.91vip.cloud/v1'

test('浏览器、旁问、计划和审查通过真实工作线程向 SDK 传递各自的会话 ID',async t=>{
  const threads=require('node:worker_threads')
  const {Worker}=threads
  const fs=require('node:fs'),path=require('node:path')
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pi-session-test-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const store=require('./providers.cjs').createProviders(dir,{})
  const id=await store.save({protocol:'gpt',name:'test',url:baseUrl,models:[{id:'tiny',supportedLevels:['off']}]})
  const [custom]=await store.runtime('desktop-'+id)
  assert.equal(custom.config.baseUrl,baseUrl)
  const model={provider:custom.provider,id:'tiny',api:'openai-completions',baseUrl}
  // Intercept fetch inside the worker, after the SDK has merged all headers.
  const intercept=()=>{
    globalThis.fetch=async(url,init)=>{
      const headers=new Headers(init.headers)
      const content=[headers.get('x-opencode-session'),headers.get('user-agent')].join('|')
      const chunk={id:'test',object:'chat.completion.chunk',model:'tiny',
        choices:[{index:0,delta:{role:'assistant',content},finish_reason:'stop'}]}
      return new Response('data: '+JSON.stringify(chunk)+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
    }
  }
  threads.Worker=class extends Worker{
    constructor(file,options){
      super(file,{...options,execArgv:['--import','data:text/javascript,'+encodeURIComponent('('+intercept+')()')]})
    }
  }
  t.after(()=>{threads.Worker=Worker})
  const {run}=require('./side-request.cjs')
  for(const kind of ['browser','btw','plan','review']){
    const sessionId='pi-'+kind
    const text=await run({kind,sessionId,custom,model,history:[],message:'test',budget:{limit:8192,reserve:512},
      env:{PI_CODING_AGENT_DIR:dir},signal:AbortSignal.timeout(15000)})
    assert.equal(text,sessionId+'|Pi-Desktop/'+version)
  }
})

test('仅目标 HTTPS 来源使用当前会话，忽略大小写重复头，不复用旧 ID',()=>{
  const headers={'X-OpenCode-Session':'fixed','User-Agent':'custom','X-Label':'keep'}
  for(const url of ['http://api.91vip.cloud','https://api.91vip.cloud:8443',baseUrl.replace('.cloud','.cloud.invalid'),'invalid',undefined]){
    const copy={...headers}
    applySessionHeaders(copy,{baseUrl:url},'abc')
    assert.deepEqual(copy,headers)
  }
  for(const id of ['one','one','two']){
    applySessionHeaders(headers,{baseUrl},id)
    assert.deepEqual(headers,{'X-Label':'keep','user-agent':'Pi-Desktop/'+version,'x-opencode-session':id})
  }
  for(const id of [undefined,'','bad\r\nvalue']){
    applySessionHeaders(headers,{baseUrl},id)
    assert.equal(headers['x-opencode-session'],undefined)
  }
})

async function setupExtension(t){
  const {default:register}=await import('./provider-extension.mjs')
  const hooks={}
  const send=process.send
  const before=new Set(process.listeners('message'))
  const disconnect=new Set(process.listeners('disconnect'))
  t.after(()=>{
    if(send)process.send=send
    else delete process.send
    for(const [event,list] of [['message',before],['disconnect',disconnect]])
      for(const listener of process.listeners(event))if(!list.has(listener))process.off(event,listener)
  })
  process.send=()=>queueMicrotask(()=>process.emit('message',[]))
  let active=['read']
  await register({registerTool(){},getActiveTools:()=>active,setActiveTools:tools=>{active=tools},
    on:(name,fn)=>{hooks[name]=fn}})
  const dispatch=msg=>process.emit('message',msg)
  dispatch({type:'set',prompt:null})
  return {hooks,configure:budget=>dispatch({type:'generation',prompt:{budget}})}
}

test('主请求按当前 Pi 会话注入，切换会话和模型后不串用',async t=>{
  const {hooks}=await setupExtension(t)
  for(const [url,id] of [[baseUrl,'A'],[baseUrl,'B'],['https://other.invalid','C']]){
    const headers={}
    hooks.before_provider_headers({headers},{model:{baseUrl:url},sessionManager:{getSessionId:()=>id}})
    assert.equal(headers['x-opencode-session'],url===baseUrl?id:undefined)
  }
})

test('仅讨论不提供工具参数且拒绝工具调用，切回兼容模型后重新提供工具',async t=>{
  const {hooks,configure}=await setupExtension(t)
  const model={api:'openai-completions',provider:'demo',id:'chat',contextWindow:32000,maxTokens:4096}
  const base={...require('./context-budget.cjs').budget({},2,model),mode:2}
  const ctx={model,abort(){throw Error('Unexpected request abort')}}
  const make=()=>({messages:[{role:'user',content:'hello'}],tools:[{type:'function',function:{name:'read'}}],
    tool_choice:'auto',parallel_tool_calls:true})
  configure({...base,discussionOnly:true})
  const sent=hooks.before_provider_request({payload:make()},ctx)
  for(const name of ['tools','tool_choice','parallel_tool_calls'])assert.ok(!Object.hasOwn(sent,name),name)
  assert.equal((await hooks.tool_call({toolName:'read'})).block,true)
  assert.match(hooks.before_agent_start({systemPrompt:'原生提示'}).systemPrompt,/原生提示[\s\S]*仅讨论/)
  configure(base)
  assert.equal(hooks.before_provider_request({payload:make()},ctx).tools[0].function.name,'read')
})
