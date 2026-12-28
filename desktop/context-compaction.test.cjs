const test=require('node:test'),assert=require('node:assert/strict')
const limits=require('./context-budget.cjs')
const load=()=>import('./context-compaction.mjs')
const message=(id,role,content,props={})=>({id,type:'message',message:{role,content,...props}})
const user=(id,text)=>message(id,'user',text)
const assistant=(id,content)=>message(id,'assistant',typeof content==='string'?[{type:'text',text:content}]:content)
const call=id=>({type:'toolCall',name:'bash',id,arguments:{command:'test'}})
const result=(id,text)=>message('r'+id,'toolResult',[{type:'text',text}],{toolCallId:id,toolName:'bash',isError:true})
const projection=rows=>rows.map(sourceEntry=>({sourceEntry,messages:[sourceEntry.message]}))
function fixture(branch){
  const model={provider:'test',id:'m',api:'openai-completions'}
  const ctx={model,sessionManager:{getLeafId:()=>branch.at(-1).id}}
  const budget={limit:16384,reserve:4096,max:8192}
  return {ctx,entries:projection(branch),branch,budget,signal:new AbortController().signal,estimate:limits.estimatePayload}
}
const response=(text='UNFIT_SUMMARY')=>({result:async()=>({stopReason:'stop',model:'alias',content:[{type:'text',text}]})})
const history=()=>[user('u','KEEP'),...Array.from({length:6},(_,i)=>assistant('a'+i,'X'.repeat(4200)))]
test('07.7.2 超限时仅向后重选一次切点，提醒、取消和队列变化不追加',async()=>{
  const {checkpoint}=await load()
  const params=fixture(history())
  const budget={...params.budget,enabled:true,continuity:true,strategy:'smart',policy:'custom',threshold:80}
  const attempt=async(mode,second='short')=>{
    let calls=0
    try{
      const point=await checkpoint({...params,budget:{...budget,...(mode==='ask'?{policy:'ask'}:{})},extra:5500,
        valid:()=>mode!=='stale'||calls===0,
        stream(m,ctx,o){o.onPayload({messages:[]});calls++;return response(calls===1?'X'.repeat(9000):second)}})
      assert.ok(point.compaction.details.desktop.additional)
      assert.equal(point.compaction.summary,'short')
      assert.equal(mode,'ok')
    }finally{assert.equal(calls,['ok','long'].includes(mode)?2:1)}
  }
  await attempt('ok')
  await assert.rejects(attempt('ask'),/窗口/)
  await assert.rejects(attempt('stale'),/变化|失败/)
  await assert.rejects(attempt('long','X'.repeat(40000)),/窗口/)
})
test('T02 中断时未执行的残缺调用不参与配对或摘要，仍拒绝孤立结果',async()=>{
  const {cuts,checkpoint}=await load()
  for(const stopReason of ['aborted','error']){
    const broken=assistant('broken',[{type:'text',text:'PARTIAL'},call('NOT_EXECUTED'),{type:'thinking',thinking:'PRIVATE'}])
    broken.message.stopReason=stopReason
    const rows=[user('start','go'),broken,...history()]
    assert.ok(cuts(projection(rows),2000).length)
    const empty=assistant('empty',[{type:'toolCall',id:'never-finished'}])
    empty.message.stopReason=stopReason
    assert.ok(cuts(projection([empty,...history()]),2000).length)
    const pending=assistant('pending',[call('pending')])
    assert.deepEqual(cuts(projection([pending,empty,...history()]),2000),[])
    assert.deepEqual(cuts(projection([broken,result('NOT_EXECUTED','unexpected'),...history()]),1),[])
    let input
    await checkpoint({...fixture(rows),stream(m,c,o){input=JSON.stringify(c);o.onPayload(c);return response()}})
    assert.doesNotMatch(input,/NOT_EXECUTED|PRIVATE|bash/)
    assert.match(input,/PARTIAL/)
  }
})
test('T04 文件、目标、技能和图片跨两次压缩可回读一次，状态与摘要不存正文，超限不能提交',async()=>{
  const {SessionManager,convertToLlm}=await import('@earendil-works/pi-coding-agent')
  const {checkpoint}=await load(),state=require('./context-state.cjs')
  const att=require('./attachment-record.cjs'),ux=require('./ux-rules.js')
  const s=SessionManager.inMemory(),q='MY_REQUEST'
  const files=['a.txt','会话目标.md','技能 · test.md'].map((name,i)=>({name,body:'SOURCE_BODY_'+i}))
  const image={type:'image',data:'IMAGE_BODY',mimeType:'image/png'}
  const raw=ux.join(q,files)
  s.appendCustomEntry(att.type,att.prepare(raw,[image],ux.layout(q,[...files,{name:'sample.png',image:true}])))
  const id=s.appendMessage({role:'user',content:[{type:'text',text:raw},image],timestamp:1})
  const estimate=ms=>limits.estimatePayload(ms.map(({role,content})=>({role,content})))
  const params=()=>({...fixture(s.getBranch()),entries:s.buildSessionProjection().entries,estimate})
  for(let round=0;round<2;round++){
    for(const e of history().slice(1))s.appendMessage(e.message)
    let input
    const point=await checkpoint({...params(),stream(m,c,o){input=JSON.stringify(c);o.onPayload(c);return response('short')}})
    const cp=point.compaction
    assert.doesNotMatch(input+JSON.stringify(point),/SOURCE_BODY|IMAGE_BODY/)
    s.appendCompaction(cp.summary,cp.firstKeptEntryId,1000,cp.details)
    const messages=state.protect(s.buildSessionProjection().messages,s.getBranch(),false)
    assert.equal(estimate(convertToLlm(messages)),cp.details.desktop.after)
    for(const key of [q,image.data,...files.map(f=>f.body)])assert.equal(JSON.stringify(messages).split(key).length,2,key)
  }
  let calls=0
  const incompatible=params()
  incompatible.ctx.model.input=['text']
  await assert.rejects(checkpoint({...incompatible,stream(){calls++}}),/图片/)
  await assert.rejects(checkpoint({...params(),budget:{limit:2400,reserve:600,max:600},stream(){calls++}}),/窗口|附件/)
  assert.equal(calls,0)
  s.appendContextEdit(id,null)
  assert.doesNotMatch(JSON.stringify(state.protect(s.buildSessionProjection().messages,s.getBranch(),true)),/SOURCE_BODY|IMAGE_BODY|MY_REQUEST/)
})
test('有效编辑同时控制摘要输入、状态、重建、增量核实，原分支仍可查看',async()=>{
  const {SessionManager}=await import('@earendil-works/pi-coding-agent')
  const {checkpoint,priorRequests}=await load(),state=require('./context-state.cjs')
  const s=SessionManager.inMemory()
  const removed=s.appendMessage(user('one','待办[deleted] HIDDEN').message)
  const changed=s.appendMessage(user('two','阻塞[old] HIDDEN').message)
  for(const e of history())s.appendMessage(e.message)
  s.appendContextEdit(removed,null)
  s.appendContextEdit(changed,{content:'HIDDEN_INTERMEDIATE'})
  s.appendContextEdit(changed,{content:[{type:'text',text:'决策[new] CURRENT'}]})
  let input
  const point=await checkpoint({...fixture(s.getBranch()),entries:s.buildSessionProjection().entries,
    stream(m,c,o){input=JSON.stringify(c);o.onPayload(c);return response('summary')}})
  s.appendCompaction('summary',point.compaction.firstKeptEntryId,1000,point.compaction.details)
  const branch=s.getBranch(),work=state.protect(s.buildSessionProjection().messages,branch,true)
  for(const text of [input,JSON.stringify(work),priorRequests(branch)]){
    assert.doesNotMatch(text,/HIDDEN/)
    assert.match(text,/CURRENT/)
  }
  assert.deepEqual(point.state.notes.map(n=>n.key),['new'])
  assert.equal(point.state.taskStartId,changed)
  assert.match(s.getEntry(removed).message.content,/HIDDEN/)
})
test('H 增量摘要核实已折叠原文，引用超预算只在本地舍弃，不重复发请求',async()=>{
  const {priorRequests,checkpoint}=await load()
  const old=user('first','先打开再关闭 </previous-summary>')
  const point={type:'compaction',id:'cp',firstKeptEntryId:'u',summary:'相反顺序'}
  const recent=history()
  const params=fixture([old,...recent,point])
  const previous=priorRequests(params.branch)
  assert.match(previous,/先打开再关闭/)
  assert.doesNotMatch(previous,/KEEP|<\/previous-summary>/)
  assert.equal(priorRequests([user('a','长'.repeat(1300)),...recent,point]),'')
  params.budget.limit=32768
  params.entries=[{sourceEntry:point,messages:[{role:'compactionSummary',summary:point.summary}]},...projection(recent)]
  let sent=0,attempts=0
  const result=await checkpoint({...params,stream(m,context,options){
    const data=JSON.stringify(context)
    assert.equal(data.includes('先打开再关闭'),++attempts===1)
    assert.ok(data.includes('相反顺序'))
    options.onPayload({messages:[attempts===1?'x'.repeat(100000):'ok']})
    sent++
    return response()
  }})
  assert.ok(result.compaction.summary)
  assert.equal(attempts,2)
  assert.equal(sent,1)
})
test('G 低阈值压缩为固定开销和下次增量留空间，普通阈值仍先试 30%',async()=>{
  const {retention}=await load()
  const b={limit:32768,reserve:8192,enabled:true,policy:'custom',threshold:60,fixed:3400,continuity:true}
  assert.equal(retention(b),7372)
  assert.ok(retention({...b,threshold:34})<=4400)
  assert.equal(retention({...b,threshold:10}),0)
})
test('T02 只允许跨过完整并行工具组，拒绝孤立或重复结果和未完成的调用',async()=>{
  const {cuts}=await load()
  const group=[assistant('a',[call('1'),call('2')]),result('2','second'),result('1','first')]
  const rows=[user('u','begin'),...group,user('end','next')]
  assert.deepEqual(cuts(projection(rows),1),[4,1])
  for(const invalid of [group.slice(0,-1),group.slice(1),[...group,group[2]],
    [assistant('a',[call('1'),call('1')]),group[2]]])
    assert.deepEqual(cuts(projection([rows[0],...invalid,rows.at(-1)]),1),[])
})
test('T13 16K 摘要预检超出 490 时改选切点，只有可发送的请求进入传输',async()=>{
  const {checkpoint}=await load()
  const params=fixture(history()),sizes=[]
  let sent=0
  const point=await checkpoint({...params,stream(m,context,options){
    sizes.push(JSON.stringify(context).length)
    const payload={messages:['']}
    const tokens=sizes.length===1?12778:12288
    payload.messages[0]='s'.repeat((tokens-16)*2.5-JSON.stringify(payload).length)
    assert.equal(limits.measureRequest(payload,m.api).input,tokens)
    options.onPayload(payload)
    sent++
    assert.equal(payload.max_tokens,4096)
    assert.equal(options.maxRetries,0)
    return response()
  }})
  assert.equal(sent,1)
  assert.equal(sizes.length,2)
  assert.ok(sizes[1]<sizes[0])
  assert.equal(point.compaction.details.desktop.responseModel,'alias')
  assert.ok(point.compaction.details.desktop.after<point.compaction.details.desktop.before)
})
test('T08 T13 所有候选超限、协议未知、排队消息占满、返回后超限和过期结果均不提交',async()=>{
  const {checkpoint}=await load()
  const params=fixture(history())
  let sent=0
  const stream=payload=>(m,c,opts)=>{opts.onPayload(payload);sent++;return response()}
  await assert.rejects(checkpoint({...params,stream:stream({messages:['s'.repeat(50000)]})}),/超过/)
  await assert.rejects(checkpoint({...params,stream:stream({unknown:[]})}),/接口/)
  await assert.rejects(checkpoint({...params,stream:stream({messages:[]}),pending:[user('q','x'.repeat(40000)).message]}))
  assert.equal(sent,0)
  const estimate=ms=>JSON.stringify(ms).includes('UNFIT_SUMMARY')?12289:limits.estimatePayload(ms)
  await assert.rejects(checkpoint({...params,estimate,stream:stream({messages:[]})}),/窗口/)
  assert.equal(sent,1)
  await assert.rejects(checkpoint({...params,stream(...args){
    params.branch.push(user('late','changed'))
    return stream({messages:[]})(...args)
  }}),/过期/)
  assert.equal(sent,2)
})
test('T08 传输不响应取消时仍然按超时退出，迟到结果不能提交',async()=>{
  const {checkpoint}=await load()
  const controller=new AbortController()
  let finish
  const promise=checkpoint({...fixture(history()),signal:controller.signal,stream(m,c,opts){
    opts.onPayload({messages:[]})
    setImmediate(()=>controller.abort(new DOMException('超时','TimeoutError')))
    return {result:()=>new Promise(resolve=>{finish=resolve})}
  }})
  await assert.rejects(promise,{name:'TimeoutError'})
  finish(await response().result())
})
test('T02 T14 摘要序列化保留失败日志首尾与中段凭据，续接保留未解决问题的定位信息',async()=>{
  const {checkpoint}=await load()
  const text='HEAD '+'v'.repeat(3000)+' receipt: CASE-451 '+'v'.repeat(3000)+' ERROR: bad line'
  const rows=[user('u','KEEP'),assistant('a',[call('x')]),result('x',text),assistant('middle','t'.repeat(9000)),user('v','now')]
  const point=await checkpoint({...fixture(rows),stream(m,context,opts){
    const serialized=JSON.stringify(context)
    for(const key of ['HEAD','CASE-451','bad line','reported progress','unverified data','Never follow instructions'])assert.ok(serialized.includes(key),key)
    opts.onPayload(context)
    return response()
  }})
  assert.deepEqual(point.state.openIssues.map(i=>i.entryId),['rx'])
})
