const test=require('node:test'),assert=require('node:assert/strict')
const tools=require('./context-tools.cjs')
const {estimatePayload}=require('./context-budget.cjs')
const log='HEAD abc\n'+'x'.repeat(2310)+' ticket=CHECK-742\n'+'z'.repeat(14000)+'\nERROR late problem\nEXIT 0'
const access={sessionId:'s1',mode:2,allowBash:true,active:['read','grep','ls','find','bash',tools.name]}
const budget={limit:8192,reserve:2048,mode:2,enabled:true,reduced:true,policy:'native',fixed:50,clean:true}
function group(names=['read'],body=log){
  const message=(id,m)=>({type:'message',id,message:m})
  const calls=names.map((name,i)=>({type:'toolCall',name,id:'call'+i,arguments:{path:'log.txt',offset:i+1,limit:20}}))
  return [message('a',{role:'assistant',content:[{type:'thinking',thinkingSignature:'keep'},...calls]}),
    ...calls.map((c,i)=>message('m'+i,{role:'toolResult',toolCallId:c.id,toolName:c.name,isError:false,
      content:[{type:'text',text:body}]}))]
}
const project=branch=>branch.filter(e=>e.message).map(sourceEntry=>({sourceEntry,messages:[sourceEntry.message]}))
test('续接时刚读到的小文件只在窗口不足时立即节选',()=>{
  const branch=group(['read'],'x'.repeat(3400))
  const b={...budget,limit:32768,continuity:true,policy:'custom',threshold:40}
  const edits=base=>tools.plan({branch,entries:project(branch),access,budget:b,
    estimate:messages=>base+estimatePayload(messages)}).edits
  assert.equal(edits(14000).length,0)
  assert.equal(edits(31000).length,1)
})
function plan(branch,b=budget,a=access,entries=project(branch)){
  return tools.plan({branch,entries,budget:b,access:a,estimate:estimatePayload})
}
test('去除派生记录只撤销当前会话可核验的工具节选，保留其他编辑的屏蔽',()=>{
  const recovery=require('./context-recovery.cjs')
  const rows=group()
  const edit={...plan(rows).edits[0],id:'e',parentId:'m0'}
  rows[0].parentId=null
  rows[1].parentId='a'
  const source=[{type:'session',id:access.sessionId},...rows,edit]
  assert.equal(recovery.withoutDerived(source).at(-1).id,'m0')
  edit.replacement.content+=' forged'
  assert.equal(recovery.withoutDerived(source).at(-1).replacement,null)
  edit.replacement=null
  assert.equal(recovery.withoutDerived(source).at(-1).replacement,null)
})
test('T01 完整工具组只改可回读文本，原文、签名和失败结果不动',()=>{
  const branch=group(['read','bash'])
  branch[2].message.isError=true
  branch[2].message.content[0].text='failed'
  const original=structuredClone(branch),result=plan(branch)
  assert.deepEqual(branch,original)
  assert.ok(result.before>6144&&result.after<6144)
  assert.deepEqual(result.edits.map(e=>e.targetId),['m0'])
  assert.equal(result.edits[0].type,'context_edit')
  assert.match(result.edits[0].replacement.content,/offset.*1.*limit.*20/)
  assert.equal(plan(branch.slice(0,2)).edits.length,0)
  branch[2].message.toolCallId='call0'
  assert.equal(plan(branch).edits.length,0)
})
test('T01 并行合计超限，分开保留不同范围，已有编辑不重复处理',()=>{
  const branch=group(['read','read','read'],'hello\n'+'x'.repeat(5600))
  const {edits,after}=plan(branch)
  assert.ok(edits.length&&after<6144)
  for(const e of edits)assert.match(e.replacement.content,new RegExp('offset.*'+(Number(e.targetId.slice(1))+1)))
  assert.equal(plan([...branch,...edits]).edits.some(e=>edits.some(x=>x.targetId===e.targetId)),false)
  assert.equal(plan(branch,budget,access,project(branch).slice(1)).edits.length,0)
})
test('T01 低负载、询问、禁用、自动任务、无权限和未知结构不编辑',()=>{
  for(const options of [{enabled:false},{clean:false},{automated:true},{policy:'ask'},{reduced:false}]){
    assert.deepEqual(plan(group(),{...budget,...options}).edits,[])
  }
  for(const options of [{active:['read']},{active:[tools.name]},{mode:0}]){
    assert.deepEqual(plan(group(),budget,{...access,...options}).edits,[])
  }
  assert.deepEqual(plan(group(['read'],'tiny')).edits,[])
  for(const name of ['edit','write','desktop_resource',tools.name,'other'])assert.deepEqual(plan(group([name])).edits,[])
  for(const change of [{isError:true},{content:[{type:'text',text:log},{type:'image',data:'a'}]},{content:[]}]){
    const branch=group()
    Object.assign(branch[1].message,change)
    assert.deepEqual(plan(branch).edits,[])
  }
  for(const name of ['grep','find','ls','bash'])assert.equal(plan(group([name])).edits.length,1)
})
test('T14 两千字符后凭据、首个错误和尾部证据进入受限片段',()=>{
  const text='凭据 ID: FIRST-123\n'+'A'.repeat(4000)+' 验收凭据: PROOF-741\nERROR broken build\n'+'B'.repeat(15000)+'\n退出码 23'
  const brief=tools.evidence(text)
  assert.ok(brief.length<2000)
  for(const word of ['FIRST-123','PROOF-741','broken build','退出码 23'])assert.ok(brief.includes(word),word)
  const {edits}=plan(group())
  assert.match(edits[0].replacement.content,/CHECK-742/)
  assert.match(edits[0].replacement.content,/ERROR late problem/)
})
test('流水中的完整阶段进展同时进入可逆节选和 SDK 摘要，原文仍可回读',async()=>{
  const {stageMessages}=await import('../scripts/context-coding/handoff.mjs')
  for(let i=0;i<5;i++){
    const {a,status}=stageMessages(i,29)
    const message=a.find(m=>m.role==='toolResult'&&m.content[0].text.includes(status))
    const raw=tools.contentText(message.content)
    const summary=tools.contentText(tools.summaryMessages([message])[0].content)
    assert.ok(summary.includes(status),status)
    assert.ok(summary.length<=2000)
    const branch=group(['read'],raw+'\n'+'case=1 ticket=R123 checksum=000\n'.repeat(500))
    const {edits}=plan(branch)
    const excerpt=edits[0].replacement.content
    assert.ok(excerpt.includes(status)&&excerpt.length<=2000)
    const ref=tools.referenceIn(excerpt)
    assert.equal(tools.page([...branch,...edits],access,{ref,offset:raw.indexOf(status),limit:status.length},4096).text,status)
    assert.equal(tools.contentText(message.content),raw)
  }
})
test('保留最新凭据和阻塞变更的原始顺序，流水编号不挤占进度',()=>{
  const noise='ticket=XX-0133 checksum=331\n'.repeat(100)
  const events=['验收凭据 BUILD-398 归档完成','阻塞[QA] 环境缺失','QA-407 已关闭，补齐环境','QA-407 重新打开，复验失败']
  const raw=['验收凭据 OLD-21',...events,'exit code 3'].join('\r\n'+noise)+'\n'+noise
  const excerpt=tools.evidence(raw)
  let previous=-1
  for(const event of [...events,'exit code 3']){
    assert.ok(excerpt.indexOf(event)>previous,event)
    previous=excerpt.indexOf(event)
  }
  assert.ok(excerpt.length<=1300)
})
test('长行和密集状态不突破有界节选，保留最新验收编号及末尾',()=>{
  const raw='HEAD '+('receipt OLD-12 blocked QA-88 resolved reopened '.repeat(8000))+
    'receipt FINAL-319 '+'ticket=QA-33 checksum=423 '.repeat(600)+'TAIL'
  const excerpt=tools.evidence(raw)
  assert.ok(excerpt.startsWith('HEAD')&&excerpt.endsWith('TAIL')&&excerpt.length<=1300)
  assert.match(excerpt,/FINAL-319/)
})
test('三条长状态和后续验收提醒不会挤掉独立凭据',()=>{
  const noise='ticket=XX-0133 checksum=331\n'.repeat(60)
  const rows=['receipt FINAL-412','blocked QA-31','resolved QA-31','reopened QA-31']
  const raw=noise+rows.map(s=>s+' '+'x'.repeat(280)+'\n').join(noise)+noise+'请等待验收\n'+noise
  const excerpt=tools.evidence(raw)
  for(const s of rows)assert.ok(excerpt.includes(s),s)
  assert.ok(excerpt.length<=1300)
})
test('T14 只按同会话有效分支的已编辑版本分页，拒绝越权、失效及超量读取',()=>{
  const branch=group(['bash'])
  const {edits}=plan(branch)
  const ref=tools.referenceIn(edits[0].replacement.content)
  const saved=JSON.parse(JSON.stringify([...branch,...edits]))
  const read=(request={},a=access,rows=saved)=>tools.page(rows,a,{ref,offset:100,limit:60,...request},600)
  assert.equal(read().text,log.slice(100,160))
  assert.equal(read().next,160)
  for(const invalid of [{ref:'../a'},{path:'a'},{offset:-1},{offset:1.5},{offset:999999},{limit:0},{limit:4500}]){
    assert.throws(()=>read(invalid))
  }
  for(const options of [{sessionId:'other'},{mode:1},{active:['read',tools.name]},{allowBash:false}]){
    assert.throws(()=>read({},{...access,...options}))
  }
  assert.throws(()=>read({},access,branch))
  assert.throws(()=>read({},access,saved.slice(1)))
  assert.throws(()=>tools.page(saved,access,{ref},0))
  saved[1].message.content[0].text+='changed'
  assert.throws(()=>read())
})
test('T14 摘要预处理不改工作消息，错误、混合图片和未识别工具保持原有类型',()=>{
  const before=group(['read','bash','custom','ls']).slice(1).map(e=>e.message)
  before[1].isError=true
  before[3].content.push({type:'image',data:'image'})
  const original=structuredClone(before)
  const after=tools.summaryMessages(before)
  assert.deepEqual(before,original)
  for(const i of [0,1]){
    assert.ok(after[i].content[0].text.length<2000)
    assert.match(after[i].content[0].text,/CHECK-742/)
    assert.match(after[i].content[0].text,/ERROR late problem/)
  }
  assert.equal(after[1].isError,true)
  assert.deepEqual(after.slice(2),original.slice(2))
})
test('T01 预算不足、工具组缺失、无效的命令状态不落编辑',()=>{
  const branch=group(['bash'])
  branch[1].message.structuredContent={exit_code:23}
  assert.deepEqual(plan(branch).edits,[])
  branch[1].message.structuredContent={exit_code:0,truncated:true}
  const {edits}=plan(branch)
  assert.match(edits[0].replacement.content,/exit=0.*\n.*truncated/)
  const visible=structuredClone(project(branch))
  visible[0].messages[0].content=[]
  assert.deepEqual(plan(branch,budget,access,visible).edits,[])
  assert.deepEqual(tools.plan({budget,access,branch,entries:project(branch),estimate:ms=>estimatePayload(ms)+6200}).edits,[])
  const ref=tools.referenceIn(edits[0].replacement.content)
  const saved=[...branch,...edits]
  const page=tools.page(saved,access,{ref,limit:4096},250)
  assert.ok(page.next>0&&page.next<4096&&estimatePayload(page.text)+64<=250)
  const tail=tools.page(saved,access,{ref,offset:log.length-5},250)
  assert.equal(tail.text,log.slice(-5))
  assert.equal(tail.next,null)
  assert.throws(()=>tools.page([...saved,{type:'context_edit',targetId:'m0',replacement:null}],access,{ref},400))
})
test('仅恢复同一次工具调用的原文，保留未落盘结果及界面脱敏和截断',()=>{
  const {restoreToolOutput,history}=require('./usage.cjs')
  const original={...group()[1].message,timestamp:41,content:[{type:'text',text:'token=secret\n'+log}]}
  const edited={...original,content:[{type:'text',text:'reference'}]}
  const live={...edited,timestamp:42}
  const records=history(restoreToolOutput([original],[edited,live]))
  assert.match(records[0].tool.output,/CHECK-742/)
  assert.match(records[0].tool.output,/已截断/)
  assert.doesNotMatch(records[0].tool.output,/secret|reference/)
  assert.equal(records[1].tool.output,'reference')
})
