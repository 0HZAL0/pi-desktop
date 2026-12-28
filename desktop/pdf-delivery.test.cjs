const test=require('node:test'),assert=require('node:assert/strict')
const pdf=require('./pdf-delivery.cjs'),ux=require('./ux-rules.js'),limits=require('./context-budget.cjs')
const model={id:'a',baseUrl:'https://example.invalid/v1',provider:'one',api:'openai-responses',input:['text','image']}
const path='pi-attachment:/uuid/报告.pdf',name='报告.pdf',data=Buffer.from('%PDF-1.7\nprivate')
const source={name,path,target:JSON.stringify([model.provider,model.id,model.baseUrl]),cost:2070,data}
const draft={name,path,size:data.length,body:'原件仅本轮可用',originalTarget:source.target}
const {message,attachmentLayout:layout}=ux.compose('查看',[draft])
const prepare=()=>pdf.prepare([source],layout,model,data.length)
test('原件隔离于历史记录，追加消息不会抢占原件，重放前拒绝缺失原件',()=>{
  const delivery=prepare()
  const payload={model:'a',input:[{role:'user',content:message},{role:'user',content:'另一个请求'}]}
  pdf.apply(delivery,model,payload)
  assert.equal(payload.input[0].content.at(-1).file_data,'data:application/pdf;base64,'+data.toString('base64'))
  assert.equal(payload.input[1].content,'另一个请求')
  assert.ok(!JSON.stringify(layout).includes('private'))
  const parts=ux.split(message,layout).items
  assert.ok(parts[0].pdfOriginal)
  assert.throws(()=>pdf.prepare(undefined,ux.compose('编辑后',parts).attachmentLayout),/原件/)
  assert.equal(pdf.prepare(undefined,ux.compose('删除附件',[]).attachmentLayout),undefined)
})
test('原件只接受确认过的模型、服务、文件和唯一引用',()=>{
  for(const change of [{id:'b'},{baseUrl:'https://another.invalid'},{provider:'two'},{input:['text']},{api:'openai-completions'}]){
    assert.throws(()=>pdf.prepare([source],layout,{...model,...change},data.length))
    assert.throws(()=>pdf.apply(prepare(),{...model,...change},{model:'a',input:[{role:'user',content:message}]}))
  }
  for(const input of [[],[{role:'assistant',content:message}],[{role:'user',content:message},{role:'user',content:message}]]){
    assert.throws(()=>pdf.apply(prepare(),model,{model:'a',input}))
  }
  assert.throws(()=>pdf.prepare([source],layout,model,data.length-1))
  assert.throws(()=>pdf.prepare([{...source,data:Buffer.alloc(data.length)}],layout,model,data.length))
})
test('原件成本计入上下文，预估下限已覆盖时不重复计算',()=>{
  const payload={input:[{role:'user',content:message}]}
  assert.equal(limits.measureRequest(payload,model.api,{floor:3000},2070).input,3000)
  assert.equal(limits.measureRequest(payload,model.api,{},2070).input,limits.estimatePayload(payload)+2070)
})
