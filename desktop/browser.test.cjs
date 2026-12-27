const test=require('node:test')
const assert=require('node:assert/strict')
const {address,perform}=require('./browser/actions.cjs')
const {clean}=require('./browser/page.cjs')
const {enabled,actions}=require('./browser/tool.cjs')

test('browser_use only participates in interactive chat and coding runs',()=>{
  for(const mode of [0,2]){
    assert.equal(enabled({mode,runId:'run'}),true)
    assert.equal(enabled({mode,runId:'run',browserStopped:true}),false)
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
    records:[{action:'click',snapshot:{controls:4}}],epoch:0,documentVersion:0,prefix:'new',sent}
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

test('disabled controls and rejected input do not leave uncertain writes',async()=>{
  for(const action of ['click','fill','select']){
    const t=fake()
    t.checkpoint={changed:false}
    t.eval=()=>{throw Error('控件已禁用')}
    await assert.rejects(perform(t,{action,ref:'new-1',text:'x'}),e=>e.beforeDispatch===true)
    assert.ok(!t.uncertain)
    assert.equal(t.checkpoint.changed,false)
    assert.deepEqual(t.sent,[])
  }
})
test('value verification runs after dispatch and catches form rollback',async()=>{
  const t=fake(),steps=[]
  t.view.webContents.isLoadingMainFrame=()=>false
  t.eval=(op,a)=>{
    steps.push(a?.validate?'validate':op)
    if(op==='verifyValue')return {matched:false}
    if(op==='observe')return {elements:[]}
    return {}
  }
  const result=await perform(t,{action:'fill',ref:'new-1',text:'hello'})
  assert.equal(result.verification.matched,false)
  assert.deepEqual(steps.slice(0,2),['validate','fill'])
  assert.deepEqual(steps.slice(-2),['verifyValue','observe'])
})
test('post-dispatch failure remains uncertain until observation',async()=>{
  const t=fake()
  t.eval=(_,a)=>{if(a.validate)return {};throw Error('页面已更新')}
  await assert.rejects(perform(t,{action:'fill',ref:'new-1',text:'x'}),e=>!e.beforeDispatch)
  assert.equal(t.uncertain,true)
})
test('planner keeps whole element refs, viewport and outcomes in a bounded snapshot',()=>{
  const {packState}=require('./browser/scheduler.cjs')
  const elements=Array.from({length:210},(_,i)=>({ref:'item-'+i,label:'商品'.repeat(70)}))
  const state={text:'x'.repeat(6000),elements,scrollY:1200,remainingY:25,verification:{matched:false},tab:'id'}
  const packed=packState(state),r=JSON.parse(packed)
  assert.ok(packed.length<=16000&&r.truncated)
  assert.ok(r.elements.length>0&&r.elements.length<210)
  assert.deepEqual(r.elements,elements.slice(0,r.elements.length))
  assert.deepEqual(r.verification,state.verification)
  assert.equal(r.remainingY,25)
  assert.equal(r.tab,'id')
  assert.equal(packState({text:'ready'}),'{"text":"ready"}')
})

function buttonPage(count){
  const vm=require('node:vm')
  const {attach}=require('./browser/page.cjs')
  const t=fake()
  t.context=1
  t.view.webContents.debugger=new (require('node:events').EventEmitter)()
  attach(t)
  t.connect=async()=>{}
  const world=vm.createContext({location:{pathname:'/'},scrollY:0,innerWidth:800,innerHeight:400,
    NodeFilter:{SHOW_TEXT:4},getComputedStyle:()=>({visibility:'visible'})})
  const buttons=Array.from({length:count},(_,i)=>({
    localName:'button',innerText:'商品 '+i,matches:q=>q.startsWith('button'),getClientRects:()=>[1],
    getAttribute:()=>null,closest:()=>null,querySelector:()=>null,getBoundingClientRect(){
      const top=i*40-world.scrollY
      return {x:0,y:top,left:0,right:120,top,bottom:top+30,width:120,height:30}
    }
  }))
  world.document={title:'商品',body:{},defaultView:world,documentElement:{scrollHeight:8400},
    querySelectorAll:q=>q.startsWith('a[href]')?buttons:[],
    createTreeWalker(){
      let i=0
      return {nextNode:()=>i<buttons.length?{data:buttons[i].innerText,parentElement:buttons[i++]}:null}
    },
    createRange(){return {selectNodeContents(n){this.node=n},getBoundingClientRect(){return this.node.parentElement.getBoundingClientRect()}}}
  }
  t.command=async(_,params)=>({result:{value:vm.runInContext(params.expression,world)}})
  return {t,world,buttons}
}
test('观察和正文提取均隐藏跨文本节点的短凭据，并保留后续正常正文',async()=>{
  const {t,world,buttons}=buttonPage(7)
  const parts=['Bearer ','demo42','Authorization:','Bearer','other43','token：','value44']
  buttons.forEach((b,i)=>{b.innerText=parts[i]})
  world.document.querySelectorAll=()=>[]
  for(const action of ['observe','extract']){
    const page=await perform(t,{action})
    assert.doesNotMatch(page.text,/demo42|other43|value44/,action)
    assert.equal(page.text.match(/已隐藏/g)?.length,3)
  }
  assert.equal(clean('Bearer\r\n\tabc123\n公开内容'),'[已隐藏]\n公开内容')
  assert.equal(clean('tokenizer 正文'),'tokenizer 正文')
})
test('控件名称只引用公开标签，过滤私密祖先、子节点和原生标签',async()=>{
  const {t,world,buttons}=buttonPage(2)
  const labels={
    nested:{...buttons[0],innerText:'私密祖先',closest:()=>({})},
    mixed:{...buttons[0],innerText:'私密子节点',querySelector:()=>({})},
    safe:{...buttons[0],innerText:'公开名称'}
  }
  world.document.getElementById=id=>labels[id]
  buttons[0].getRootNode=()=>world.document
  buttons[0].getAttribute=k=>k==='aria-labelledby'?'nested mixed safe':null
  buttons[1].innerText=''
  buttons[1].labels=[labels.nested]
  const page=await perform(t,{action:'observe',text:'私密'})
  assert.equal(page.elements[0].label,'公开名称')
  assert.equal(page.elements[1].label,'')
  assert.ok(!page.elements.some(e=>e.match))
})
test('a long page prioritizes visible controls and named out-of-view matches',async()=>{
  const {t,world}=buttonPage(210)
  const top=await perform(t,{action:'observe'})
  assert.equal(top.elements.length,150)
  assert.doesNotMatch(top.text,/商品 209/)
  const match=await perform(t,{action:'observe',text:'商品 209'})
  assert.equal(match.elements[0].label,'商品 209')
  assert.equal(match.elements[0].inView,false)
  world.scrollY=8000
  const bottom=await perform(t,{action:'observe'})
  assert.equal(bottom.remainingY,0)
  assert.match(bottom.text,/商品 209/)
  assert.doesNotMatch(bottom.text,/商品 0/)
  assert.ok(bottom.elements.find(e=>e.ref===match.elements[0].ref)?.inView)
})

function clickFixture(){
  const t=fake()
  t.id='tab';t.owner='chat';t.cancelled=()=>false
  t.eval=op=>op==='view'?{width:800,height:400}:op==='locate'?{x:10,y:15}:
    op==='clickReceipt'?{kind:'click',received:t.received!==false}:op==='condition'?{text:true}:{elements:[]}
  t.network=[]
  const downloads=[]
  t.files=require('./browser/files.cjs').registry(null,downloads,new Map())
  t.command=async(_,p)=>{
    if(p.type==='mouseMoved'){
      t.seq=7;t.downloadSeq=1
      t.network=[{seq:7,path:'/prefetch',origin:'',status:200}]
      downloads.unshift({seq:1,id:'old',owner:t.owner,tab:t.id,time:Date.now(),status:'已保存'})
    }
    if(p.type==='mousePressed')t.press?.(downloads)
  }
  return t
}
test('独立任务不重放刚确认的点击，允许翻到下一页、操作同名控件和反向切换',async()=>{
  const t=clickFixture(),evaluate=t.eval
  let pressed=0
  t.press=()=>pressed++
  t.job={}
  let target={token:'n1',path:[['button',0]],label:'下一页',paging:true,state:[null]}
  t.eval=(op,args)=>op==='armClick'?target:evaluate(op,args)
  const click=async()=>{
    t.job.pending={}
    const result=await perform(t,{action:'click',ref:'new-1',until:'text',text:'就绪'},()=>{})
    assert.ok(result.verification.received)
    t.job.last=t.job.pending
    assert.doesNotMatch(JSON.stringify(t.job.last),/下一页|按钮|example\.org/)
  }
  t.lastText='第 1 页'
  await click()
  await assert.rejects(click(),e=>e.beforeDispatch&&/已点击/.test(e.message))
  t.lastText='第 2 页'
  await click()
  target={...target,token:'n2',path:[['button',1]]}
  await click()
  target={...target,label:'按钮',paging:false,state:[true]}
  await click()
  target={...target,state:[false]}
  await click()
  target={...target,token:'after-reload'}
  await assert.rejects(click(),/已点击/)
  assert.equal(pressed,5)
})
test('已有文字不能代替点击回执，跨文档导航可单独确认',async()=>{
  for(const navigation of ['none','same','document']){
    const t=clickFixture()
    t.received=false
    t.press=()=>{
      if(navigation!=='none')t.epoch++
      if(navigation==='document')t.documentVersion++
    }
    const r=await perform(t,{action:'click',ref:'new-1',until:'text',text:'已有文字'},()=>{})
    assert.equal(r.verification.matched,navigation==='document',navigation)
    assert.equal(t.uncertain,navigation!=='document')
    if(navigation==='document')assert.equal(r.verification.documentChanged,true)
    else{
      assert.equal(r.dispatched,true)
      assert.equal(r.uncertain,true)
      assert.equal(r.verification.received,false)
    }
  }
})
test('跨文档切换使条件读取失效时只重读，不重放点击，也不忽略接管',async()=>{
  const t=clickFixture(),evaluate=t.eval
  let clicks=0,reads=0
  t.press=()=>clicks++
  t.eval=(op,args)=>{
    if(op==='condition'&&++reads===1){
      t.epoch++;t.documentVersion++
      throw Error('页面已更新，请重新观察')
    }
    return evaluate(op,args)
  }
  const r=await perform(t,{action:'click',ref:'new-1',until:'text',text:'目标页面',timeout:1000},()=>{})
  assert.equal(r.verification.documentChanged,true)
  assert.equal(reads,2)
  assert.equal(clicks,1)
  t.eval=()=>{t.epoch++;throw Error('需要用户接管')}
  await assert.rejects(perform(t,{action:'wait',until:'text',text:'目标页面'}),/接管/)
})
test('双击被对话框打断时只报告已派发的点击次数',async()=>{
  for(const clicks of [0,1,2]){
    const t=clickFixture()
    t.command=async(_,p)=>{
      if(clicks===0?p.type==='mousePressed':p.type==='mouseReleased'&&p.clickCount===clicks)t.dialog={id:'test'}
    }
    const result=await perform(t,{action:'double_click',ref:'new-1'},()=>{})
    assert.equal(result.dispatched,true)
    assert.equal(result.clicks,clicks)
  }
})
test('双击第二次按下后跳转不能用第一次单击冒充双击成功',async()=>{
  for(const navigation of ['same','document','none']){
    const t=clickFixture(),events=[]
    t.view.webContents.isLoadingMainFrame=()=>false
    const evaluate=t.eval
    t.eval=(op,args)=>{
      if(op==='armClick')events.push(args.event)
      if(op==='clickReceipt')return {kind:'double_click',received:navigation==='none'&&events[0]==='dblclick'}
      return evaluate(op,args)
    }
    t.command=async(_,p)=>{
      if(p.type==='mouseReleased')events.push('up')
      if(p.type==='mousePressed'&&p.clickCount===2){
        if(navigation!=='none')t.epoch++
        if(navigation==='document')t.documentVersion++
      }
    }
    const r=await perform(t,{action:'double_click',ref:'new-1'},()=>{})
    assert.equal(events[0],'dblclick')
    assert.equal(events.filter(x=>x==='up').length,navigation==='none'?2:1)
    if(navigation==='document')assert.equal(r.verification.documentChanged,true)
    else assert.equal(r.verification.received,navigation==='none')
    assert.equal(!!r.uncertain,navigation==='same')
    assert.equal(t.uncertain,navigation==='same')
  }
})
test('只读正文按脱敏后的偏移分页，不拆分代理对或跨页泄露凭据',async()=>{
  const t=fake()
  t.eval=()=>({text:'文'.repeat(2999)+'😄'+'行'.repeat(2991)+' token=私密跨页内容 结束',title:'示例',truncated:false})
  const read=index=>perform(t,{action:'extract',index})
  const first=await read()
  assert.equal(first.next,2999)
  const second=await read(first.next)
  assert.equal(second.next,5999)
  assert.equal(second.text[0]+second.text[1],'😄')
  const last=await read(second.next)
  assert.equal(last.next,undefined)
  assert.equal(first.text+second.text+last.text,clean(t.eval().text))
  assert.doesNotMatch(JSON.stringify([first,second,last]),/私密跨页内容/)
  for(const index of [-1,0.5,3000,1000000])await assert.rejects(read(index),/偏移/)
})
test('点击前的网络空闲时间不计入点击后的等待',async()=>{
  const t=clickFixture()
  t.activity=Date.now()-2000
  await assert.rejects(perform(t,{action:'click',ref:'new-1',until:'idle',timeout:100},()=>{}),/等待条件超时/)
  assert.equal(t.uncertain,true)
  const result=await perform(t,{action:'wait',until:'idle',timeout:100})
  assert.equal(result.verification.matched,true)
})
test('点击等待响应排除悬停预取，即使调用方提供旧序号',async()=>{
  const t=clickFixture()
  await assert.rejects(perform(t,{action:'click',ref:'new-1',until:'response',after:0,timeout:100},()=>{}),/等待条件超时/)
  assert.equal(t.beforeSeq,7)
  assert.equal(t.uncertain,true)
})
test('点击等待下载只使用新记录，保留文件引用或失败状态',async()=>{
  for(const status of ['已保存','已取消或失败','已阻止']){
    const t=clickFixture(),ok=status==='已保存'
    t.press=rows=>rows.push({id:'new',seq:2,owner:t.owner,tab:t.id,status,ref:ok?'file':undefined,error:ok?undefined:'取消'})
    const r=await perform(t,{action:'click',ref:'new-1',until:'download',timeout:500},()=>{})
    assert.equal(r.download.id,'new')
    assert.equal(r.verification.matched,ok)
    if(ok)assert.equal(r.download.ref,'file')
    else assert.equal(r.download.error,'取消')
  }
})
test('下载等待期间弹出确认框时保留未确认状态',async()=>{
  const t=clickFixture()
  t.press=()=>setTimeout(()=>{t.dialog={type:'confirm'}},150)
  const r=await perform(t,{action:'click',ref:'new-1',until:'download',timeout:1500},()=>{})
  assert.equal(r.dialog.type,'confirm')
  assert.equal(r.waiting,true)
  assert.equal(r.dispatched,true)
  assert.equal(t.uncertain,true)
})
test('仅派发后的弹窗可作为人工复核点击的依据',async()=>{
  const t=clickFixture()
  t.dialog={type:'confirm'}
  t.surface=async()=>t.dialog&&{dialog:t.dialog}
  const click=()=>perform(t,{action:'click',ref:'new-1'},()=>{})
  assert.ok(!(await click()).dispatched)
  t.dialog=null
  t.press=()=>{t.dialog={type:'confirm'}}
  const sent=await click()
  assert.ok(sent.dispatched&&sent.waiting&&t.uncertain)
})
test('download pagination reserves the document before attachment lists and counts escaped characters',()=>{
  const {packState}=require('./browser/scheduler.cjs')
  const files=Array.from({length:32},(_,i)=>({ref:require('node:crypto').randomUUID(),name:'report'+i+'.txt',size:1234,kind:'聊天附件'}))
  const input={untrusted:'line1\n'.repeat(2000),total:24000,next:12000,files}
  const first=JSON.parse(packState(input))
  assert.equal(first.untrusted,input.untrusted)
  assert.equal(first.next,12000)
  const source='\n'.repeat(12000)+'尾页'
  let offset=0,read=''
  do{
    const packed=packState({untrusted:source.slice(offset,offset+12000),offset,total:source.length,next:offset+12000<source.length?offset+12000:null,files})
    assert.ok(packed.length<=16000)
    const page=JSON.parse(packed)
    assert.ok(page.untrusted.length)
    read+=page.untrusted
    if(page.next!==null)assert.equal(page.next,read.length)
    offset=page.next
  }while(offset!==null)
  assert.equal(read,source)
})
