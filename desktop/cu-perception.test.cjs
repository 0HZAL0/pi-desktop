const {test}=require('node:test')
const assert=require('node:assert/strict')
const perception=require('./cu/perception.cjs')
const {createSession}=require('./cu/chat.cjs')
const web=require('./cu/web.cjs')
const {resolveWindow}=require('./cu/window-match.cjs')

const win={app:'msedge.exe',title:'示例 - Edge',pid:123,index:0,handle:'10'}
const select={action:'select',query:'Edge'}
const url='https://example.org/guide'
function make({vision,level='full',describeImage,instruction='查看 Edge '+url}={}){
  const calls=[]
  const s=createSession({level,instruction,vision,describeImage,model:{id:'test',input:['text','image']},
    begin:()=>new AbortController(),end(){},valid:()=>true,open:async()=>''},{
    pick:async()=>win,show:async()=>()=>{},
    recognize:async()=>[{text:'确认',x:4,y:5,width:10,height:10},{text:'越界',x:-1,y:10,width:10,height:6}],
    start:async({signal})=>({signal,close:async()=>{},async run(input){
      calls.push(input)
      if(input.action==='list')return [{...win}]
      if(input.action==='tabs')return {items:[{name:'页面',ref:'t',actions:['tab_switch']}]}
      if(input.action==='tab_switch')return {items:[],dispatched:true,updatedTitle:'页面 - Edge'}
      if(input.action==='screenshot'||input.action==='web_screenshot')return {width:110,height:100,image:'local-png',ref:'shot'}
      if(input.action==='web_open')return {tab:'one',origin:'https://example.org',items:[{ref:'link',name:'继续',actions:['web_click']}]}
      return {items:[]}
    }})
  })
  return {...s,calls}
}
test('本机 OCR 和辅助模式都不把截图发给主模型，显式 OCR 不调用辅助模型',async()=>{
  let requests=0
  const s=make({vision:{mode:'helper',helper:'chosen'},describeImage:async input=>{
    requests++
    assert.equal(input.image,'local-png')
    assert.equal(input.question,'查找工具栏')
    return {observation:'工具栏在上方'}
  }})
  try{
    await s.run(select)
    const answer=await s.run({action:'screenshot',query:'查找工具栏'})
    assert.equal(JSON.parse(answer).observation,'工具栏在上方')
    assert.ok(!answer.includes('local-png'))
    const local=JSON.parse(await s.run({action:'ocr'}))
    assert.equal(local.image,undefined)
    assert.equal(local.words.length,1)
    assert.equal(local.words[0].cy,10)
    assert.equal(requests,1)
    assert.equal((JSON.parse(await s.run({action:'task_status'}))).imagesRemaining,6)
  }finally{s.stop()}
})
test('仅控件模式禁图，辅助模型失败时不改发主模型',async()=>{
  for(const mode of ['controls','helper']){
    const s=make({vision:{mode},describeImage:async()=>{throw Error('sensitive failure')}})
    try{
      await s.run(select)
      const result=await s.run({action:'screenshot'})
      assert.ok(JSON.parse(result).error)
      assert.doesNotMatch(result,/local-png|sensitive failure/)
      if(mode==='controls')assert.equal(s.calls.length,2)
    }finally{s.stop()}
  }
})
test('辅助请求只使用已选端点、单张截图与定位问题，记录缓存和输出用量',async()=>{
  const provider='desktop-test',model='helper',baseUrl='https://example.org/v1'
  const choice=perception.key(provider,model,baseUrl)
  const providers={visionModels:()=>[{provider,model,key:choice}],runtime:async()=>[{provider,anonymous:true,
    config:{baseUrl,models:[{id:model,input:['image'],api:'openai-completions'}]}}]}
  let usage
  const args={choice,providers,primary:{id:'main'},valid:()=>true,signal:new AbortController().signal,
    image:'pic',shot:{width:90,height:20},question:'按钮',usage:(_,value)=>{usage=value},
    request:async(endpoint,options)=>{
      assert.equal(endpoint,baseUrl+'/chat/completions')
      assert.equal(options.redirect,'error')
      assert.ok(!options.headers.Authorization)
      const body=JSON.parse(options.body)
      assert.equal(body.model,model)
      assert.equal(body.tools,undefined)
      assert.equal(body.messages.length,2)
      assert.equal(body.messages[1].content[1].image_url.url,'data:image/png;base64,pic')
      return Response.json({choices:[{message:{content:'按钮位置'}}],usage:{prompt_tokens:60,completion_tokens:10,prompt_tokens_details:{cached_tokens:5}}})
    }}
  assert.equal((await perception.describe(args)).observation,'按钮位置')
  assert.deepEqual(usage,{input:55,output:10,cacheRead:5,cacheWrite:0,totalTokens:70})
  await assert.rejects(perception.describe({...args,choice:'old'}),/可用视觉模型/)
  await assert.rejects(perception.describe({...args,primary:{id:model,provider}}),/另一个/)
  await assert.rejects(perception.describe({...args,valid:()=>false}),/授权/)
})
test('已有浏览器仅在唯一匹配时自动选择，切换必须使用当前标签引用',async()=>{
  assert.equal(resolveWindow([win],'查看浏览器','浏览器').window,win)
  assert.ok(resolveWindow([win,{...win,app:'chrome.exe'}],'查看浏览器','浏览器').choose)
  assert.equal(resolveWindow([win],'查看 Chrome 浏览器','浏览器').window,undefined)
  const s=make()
  try{
    await s.run(select)
    assert.ok(JSON.parse(await s.run({action:'tab_switch',ref:'old'})).error)
    await s.run({action:'tabs'})
    assert.equal(JSON.parse(await s.run({action:'tab_switch',ref:'t'})).window,'页面 - Edge')
    assert.equal(JSON.parse(await s.run({action:'page'})).window,'页面 - Edge')
    assert.deepEqual(s.calls.map(c=>c.action),['list','bind','tabs','tab_switch','page'])
  }finally{s.stop()}
})
test('临时浏览器严格核对原始网址和元素引用，不接受模型指定的文件路径',async()=>{
  assert.equal(web.requested(url,'打开 '+url+'，读取网页'),url)
  for(const u of ['http://example.org/','https://me@example.org/','https://example.org:8443/',url+'?token=x',url+'#part','file:///a']){
    assert.throws(()=>web.requested(u,'打开 '+u))
  }
  assert.throws(()=>web.requested(url,'打开 '+url+'-other'))
  const s=make()
  try{
    assert.ok(JSON.parse(await s.run({action:'web_open',url:'https://other.example.org/'})).error)
    assert.equal(s.calls.length,0)
    await s.run({action:'web_open',url})
    assert.ok(JSON.parse(await s.run({action:'web_click',ref:'bad'})).error)
    await s.run({action:'web_click',ref:'link',path:'D:\\private.txt'})
    assert.equal(s.calls.at(-1).file,undefined)
    assert.equal(s.calls.at(-1).path,undefined)
    assert.ok(JSON.parse(await s.run({action:'web_click',ref:'link'})).error)
    assert.deepEqual(s.calls.map(c=>c.action),['web_open','web_click'])
  }finally{s.stop()}
  for(const level of ['read','ask','turn']){
    const s=make({level})
    try{
      assert.ok(JSON.parse(await s.run({action:'web_open',url})).error)
      assert.equal(s.calls.length,0)
    }finally{s.stop()}
  }
})
test('DOM 操作绑定原元素、网址和当前观察，改名、跳转或接管后拒绝旧引用',async()=>{
  let current=url,name='继续',clicks=0,closed=false,password=false
  const node={
    asElement(){return this},dispose:async()=>{},isVisible:async()=>true,isEnabled:async()=>true,
    evaluate:async()=>({tag:'button',role:'button',id:'next',name,actions:['web_click']}),
    click:async()=>{clicks++}
  }
  const page={
    setDefaultTimeout(){},setDefaultNavigationTimeout(){},on(){},isClosed:()=>false,
    url:()=>current,mainFrame:()=>({}),title:async()=>'示例',goto:async()=>{},
    locator:()=>({count:async()=>Number(password)}),
    evaluateHandle:async()=>({getProperties:async()=>new Map([['0',node]]),dispose:async()=>{}}),
    evaluate:async()=>({text:'可见文字',incomplete:false})
  }
  const chromium={launch:async()=>({close:async()=>{closed=true},newContext:async()=>({
    newPage:async()=>page,on(){},route:async()=>{},close:async()=>{}
  })})}
  const session=web.session(chromium,()=>{})
  const click=ref=>session.run({action:'web_click',ref})
  const read=()=>session.run({action:'web_observe'})
  try{
    const first=await session.run({action:'web_open',url})
    const ref=first.items[0].ref
    name='其它操作'
    assert.equal((await click(ref)).dispatched,false)
    const second=await read()
    current=url+'/changed'
    assert.equal((await click(second.items[0].ref)).dispatched,false)
    const third=await read()
    session.invalidate()
    assert.equal((await click(third.items[0].ref)).dispatched,false)
    assert.equal(clicks,0)
    const live=(await read()).items[0].ref
    assert.equal((await click(live)).dispatched,true)
    assert.equal((await click(live)).dispatched,false)
    assert.equal(clicks,1)
    password=true
    assert.ok((await read()).error)
    password=false
    current='https://other.example.org/'
    assert.ok((await read()).error)
  }finally{await session.close()}
  assert.equal(closed,true)
})
