const {test}=require('node:test')
const assert=require('node:assert/strict')
const api=require('./continuation.cjs')
const {plan}=require('./chat-turns.js')
const user={role:'user',content:'检查文件',entryId:'u1',timestamp:1000}
const abort={role:'assistant',entryId:'a1',timestamp:1100,content:[],stopReason:'aborted'}
const success={role:'assistant',entryId:'a3',timestamp:10000,content:'已完成',durationMs:100,stopReason:'stop'}
test('备用预检只移除已单独计费的触发消息，续接保留原始输入、工具和中断正文',()=>{
  const budget=require('./context-budget.cjs')
  const trigger={role:'custom',...api.prepare({},[user,abort],'a1',4000)}
  const first={...user,content:'X'.repeat(20000)}
  const failed={...abort,stopReason:'error'}
  const tool={role:'toolResult',content:'read result'}
  const partial={...abort,content:[{type:'text',text:'visible'},{type:'toolCall',id:'bad'}]}
  assert.deepEqual(api.fallbackHistory([user,success,first,failed]),[user,success])
  const history=api.fallbackHistory([first,tool,partial,trigger,failed],'a1')
  assert.deepEqual(history.slice(0,2),[first,tool])
  assert.deepEqual(history[2].content,[{type:'text',text:'visible'}])
  assert.equal(history.length,3)
  assert.throws(()=>budget.checkTurn({limit:8192,reserve:2048},budget.estimatePayload(history),trigger.content),/窗口/)
  assert.equal(api.fallbackHistory([user,failed],'a1'),null)
  assert.equal(api.fallbackHistory([trigger,failed],'a2'),null)
  const picture={...user,content:[{type:'image',mimeType:'image/png',data:'raw'}]}
  assert.equal(api.fallbackHistory([picture,trigger,failed],'a1',false),null)
  assert.deepEqual(api.fallbackHistory([picture,trigger,failed],'a1',true),[picture])
})
test('暂停只绑定已接收的任务，自动中止与过期断点不显示主动暂停',()=>{
  const chat={}
  assert.equal(api.record(chat,[abort],true),undefined)
  assert.equal(api.record(chat,[user,success],true),undefined)
  assert.equal(api.decorate(chat,[user,{...abort}]).at(-1).resumePoint.paused,false)
  api.record(chat,[user,abort],true)
  assert.equal(chat.paused,true)
  const trigger=api.prepare(chat,[user,abort],'a1',4000)
  assert.equal(trigger.display,false)
  assert.equal(trigger.customType,api.type)
  assert.throws(()=>api.prepare(chat,[user,abort,success],'a1',5000),/位置/)
  assert.throws(()=>api.prepare(chat,[user,abort],'u1',5000),/位置/)
})
test('工具记录末尾和只持久化了提问时也能续接，后续任务不继承旧暂停',()=>{
  for(const rows of [[user],[user,{role:'toolResult',entryId:'t1'}]]){
    const chat={}
    const id=api.record(chat,rows,true)
    const issue=api.decorate(chat,rows).at(-1)
    assert.equal(issue.role,'interruption')
    assert.equal(issue.resumePoint.id,id)
    assert.equal(api.prepare(chat,rows,id,9000).details.anchor,id)
    delete chat.paused
    const next=api.decorate(chat,[...rows,{...user,entryId:'u2'},success])
    assert.equal(next.find(m=>m.role==='interruption').resumePoint.latest,false)
    assert.equal(next.at(-1).resumePoint,undefined)
  }
})
test('连续中断与失败不创建新轮次，计时只扣除非重叠等待区间',()=>{
  const marker=(end,resumed)=>({role:'custom',customType:api.type,details:{end,resumed}})
  const rows=[user,{...abort},marker(1500,5000),{...abort,entryId:'a2',stopReason:'error'},
    marker(6000,9000),marker(5500,9500),success]
  const turns=plan(api.decorate({},rows))
  assert.equal(turns.length,1)
  assert.deepEqual(turns[0].time,{end:10100,elapsed:2600})
  assert.equal(turns[0].steps.length,4)
})
test('发送时只保留最近的内部指令和可见片段，不回放推理或残缺调用',()=>{
  const marker={role:'custom',customType:api.type,content:'续接'}
  const partial={...abort,errorMessage:'Request aborted',content:[{type:'thinking',thinking:'私有'},
    {type:'text',text:'可见',textSignature:'签名'},{type:'toolCall',id:'不完整'}]}
  const out=api.project([user,partial,marker,abort,marker])
  assert.deepEqual(out[1].content,[{type:'text',text:'可见'}])
  assert.equal(out[1].errorMessage,undefined)
  assert.equal(partial.stopReason,'aborted')
  assert.equal(out.filter(m=>m.customType).length,1)
  assert.ok(!api.project([user,partial,marker,success,user]).some(m=>m.customType))
})

test('连续切换备用模型应计入系统记录，且不越过工具输出重放',()=>{
  const sys={role:'system',content:'model changed'}
  const failed={...abort,stopReason:'error'}
  assert.deepEqual(api.fallbackHistory([user,failed,sys,failed]),[sys])
  assert.equal(api.fallbackHistory([user,{role:'toolResult'},sys,failed]),null)
  assert.equal(api.fallbackHistory([user,success,sys,failed]),null)
  assert.equal(api.fallbackHistory([sys,failed]),null)
})

test('限定资料提问不能以普通权限续接，后续普通提问正常恢复',()=>{
  const scoped={...user,attachmentLayout:{selectedOnly:true}}
  const rows=[scoped,{...abort}]
  assert.ok(!api.decorate({},rows).some(m=>m.resumePoint))
  assert.throws(()=>api.prepare({},rows,'a1',4000),/重新选择资料/)
  assert.ok(api.decorate({},[...rows,user,{...abort,entryId:'a2'}]).at(-1).resumePoint)
})

test('仅对明确临时故障续接一次，有队列、未确认结果或敏感错误时暂停',()=>{
  const reply={stopReason:'error',errorMessage:'503 service unavailable'}
  const state={accepted:true}
  assert.equal(api.recoverable(state,reply),true)
  for(const key of ['resume','uncertain','queued','switched','automated','readTab','selectedOnly','computer','pdfCost'])
    assert.equal(api.recoverable({...state,[key]:true},reply),false,key)
  assert.equal(api.recoverable({...state,pendingCalls:new Set(['id'])},reply),false)
  for(const errorMessage of ['503 auth','503 quota','503 取消','network error','服务暂时不可用，余额不足'])
    assert.equal(api.recoverable(state,{...reply,errorMessage}),false)
})

test('仅当前待续接轮中的工具请求影响切换',()=>{
  const tool={role:'assistant',entryId:'a',stopReason:'toolUse',content:[{type:'toolCall'}]}
  assert.equal(api.needsTools([user,tool]),true)
  assert.equal(api.needsTools([{...user,attachmentLayout:{files:[{path:'pi-attachment:/a'}]}}]),true)
  assert.equal(api.needsTools([{...user,attachmentLayout:{files:[{path:'a',pathOnly:true}]}}]),false)
  const done={role:'assistant',stopReason:'stop',content:'完成'}
  const attached={...user,attachmentLayout:{files:[{path:'pi-attachment:/a'}]}}
  assert.equal(api.needsTools([attached,user]),true)
  assert.equal(api.needsTools([attached,done,user]),false)
  assert.equal(api.needsTools([user,tool,{role:'toolResult'},user]),true)
  assert.equal(api.needsTools([user,tool,{role:'toolResult'},done,user]),false)
  assert.equal(api.decorate({paused:true},[user,tool]).at(-1).resumePoint.needsTools,true)
})

test('本机超限中止展示已保存的窗口原因，保留原始消息、断点和手动暂停语义',()=>{
  const describe=require('./chat-errors.js'),chat={}
  const last={...abort,errorMessage:'Request aborted'},rows=[{...user},last]
  const reason='含提示词、工具和附件的上下文预计需要 7100 Token，另需预留 1024 输出，超过可用窗口 4096'
  api.record(chat,rows,false,reason)
  const shown=api.decorate(JSON.parse(JSON.stringify(chat)),rows).at(-1)
  assert.equal(describe(shown).codes,'PI_CONTEXT_LIMIT')
  assert.equal(shown.errorMessage,reason)
  assert.equal(shown.resumePoint.id,last.entryId)
  assert.equal(last.stopReason,'aborted')
  assert.equal(last.errorMessage,'Request aborted')
  api.record(chat,rows,true,reason)
  const paused=api.decorate(chat,rows).at(-1)
  assert.equal(describe(paused,{paused:paused.resumePoint.paused}).codes,'PI_PAUSED')
})
