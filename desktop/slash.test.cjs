const test=require('node:test'),assert=require('node:assert/strict')
const {commands,rank,token,skill,normalize}=require('./slash-rules.js')
const {snapshot}=require('./side-request.cjs')
test('独立请求复核适配器载荷，保留最新历史和当前附件，传输失败不重发',async()=>{
  const {completeSide}=require('./side-request.cjs'),limits=require('./context-budget.cjs')
  const history=Array.from({length:220},(_,i)=>JSON.stringify({line:i,s:'"\\\n'})).join('\n')
  const side={context:history,maxTokens:1024,limit:4096,images:[]}
  const api='openai-completions',message='KEEP\n\n附件 a.md\nCURRENT'
  let sent=0,prepared=0
  const result=await completeSide(side,message,api,async(text,onPayload)=>{
    prepared++
    const payload={messages:[{role:'user',content:text}],extra:'x'.repeat(410)}
    try{onPayload(payload)}catch{return {stopReason:'error'}}
    sent++
    assert.ok(limits.measureRequest(payload,api).input<=3072)
    assert.ok(text.endsWith(message)&&text.includes('"line":219')&&!text.includes('"line":0,'))
    return 'OK'
  })
  assert.equal(result,'OK')
  assert.ok(prepared>1)
  assert.equal(sent,1)
  await assert.rejects(completeSide(side,'x'.repeat(10000),api,async(text,check)=>{
    check({messages:[text]});sent++
  }),/窗口/)
  await assert.rejects(completeSide(side,message,api,async(text,check)=>{
    check({messages:[text]});sent++;throw Error('offline')
  }),/offline/)
  assert.equal(sent,2)
})
test('独立请求按 Pi 投影保留摘要与近期对话，遵守替换、移除和内部标记',async()=>{
  const {SessionManager}=await import('@earendil-works/pi-coding-agent')
  const s=SessionManager.inMemory()
  const user=content=>s.appendMessage({role:'user',content,timestamp:1})
  user('BEFORE')
  const id=user('RAW')
  const removed=user('REMOVED')
  s.appendMessage({role:'assistant',content:[{type:'text',text:'RECENT'}],timestamp:2})
  s.appendCompaction('SUMMARY',id,1000)
  s.appendContextEdit(id,{content:'REPLACED'})
  s.appendContextEdit(removed,null)
  user('[Pi Desktop · 备用重试 '+'a'.repeat(36)+']')
  user('AFTER')
  const text=snapshot(s.buildSessionProjection().messages,2048)
  assert.match(text,/SUMMARY[\s\S]*REPLACED[\s\S]*RECENT[\s\S]*AFTER/)
  assert.doesNotMatch(text,/RAW|REMOVED|BEFORE|备用重试/)
})
test('29 个独立指令，中文、英文、全拼、首字母、模糊匹配和精确优先',()=>{
  assert.equal(new Set(commands.map(t=>t.id)).size,29)
  const rows=[...commands,skill({id:'s',title:'Playwright',description:'浏览器测试'}),
    skill({id:'n',title:'整理笔记',description:'将笔记分类'})]
  for(const [name,id] of Object.entries({模型:'model',MOdel:'model',mx:'model',moxing:'model',mdl:'model',
    'q’x':'permission','y‘s':'compact','pʼl':'plan','m\u200bx':'model',shangxiawen:'context',zlbj:'整理笔记',浏览器:'playwright'}))
    assert.equal(rank(rows,normalize(name))[0].id,id)
  assert.deepEqual(rank(rows,'pl').map(x=>x.id),['plan','playwright'])
  assert.equal(rank(rows,'上下文')[0].id,'context')
  assert.deepEqual(rank(rows,'unknown-command'),[])
})
test('光标触发只定位对应片段，保留原始索引，排除路径和网址',()=>{
  for(const text of ['https://example.com','/tmp/foo','C:/src','//host','./abc','abc/def','/pi\\file','/file.txt'])assert.equal(token(text),null)
  assert.deepEqual(token("正文 ／p'l"),{q:'pl',start:3,end:7})
  assert.deepEqual(token('😊（/权\u200b限'),{q:'权限',start:3,end:7})
})
test('旁问仅使用当前分支文字与最近压缩摘要，并按照可用空间截取',()=>{
  const messages=[{role:'user',content:'旧记录'},{role:'compaction',content:'保留摘要'},
    {role:'assistant',content:[{type:'thinking',text:'内部思考'},{type:'toolCall',name:'write'},{type:'text',text:'回复正文'}]},
    {role:'user',content:[{type:'text',text:'近期问题'},{type:'image',data:'不复制图片'}]}]
  const result=snapshot(messages,2048)
  assert.match(result,/保留摘要[\s\S]*回复正文[\s\S]*近期问题/)
  assert.doesNotMatch(result,/旧记录|内部思考|write|不复制图片/)
  assert.equal(snapshot(messages,20),'user · 近期问题')
})
