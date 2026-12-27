const test=require('node:test')
const assert=require('node:assert/strict')
const notes=require('./context-notes.cjs')
const branch=[
  {entryId:'a',role:'assistant',content:[{type:'thinking',text:'不公开'},{type:'text',text:'保留原句'}]},
  {entryId:'b',role:'compaction',content:'摘要'}
]
test('引用只接受分支中可见的原文，换分支或替换消息不会泄露旧引用',()=>{
  const add=text=>notes.update({},branch,{revision:0,op:'quote',entry:'a',text})
  assert.throws(()=>add('不公开'),/原文/)
  assert.throws(()=>add('其他'),/原文/)
  const chat=add('原句')
  assert.match(notes.reference(chat,branch),/原句/)
  assert.ok(notes.inspect(chat,branch).tokens>0)
  assert.equal(notes.reference(chat,branch.slice(1)),'')
  assert.equal(notes.reference(chat,[{...branch[0],content:'新版本'}]),'')
  assert.throws(()=>notes.update(chat,branch,{revision:1,op:'quote',entry:'a',text:'原句'}),/已经保留/)
})
test('纠正遵守分支、版本和容量约束，撤销后不再拼入参考内容',()=>{
  const chat=notes.update({},branch,{revision:0,op:'correction',entry:'b',text:'用户纠正'})
  const key=chat.contextNotes[0].key
  const edit={revision:1,op:'edit',key,text:'更新纠正'}
  assert.throws(()=>notes.update(chat,[],edit),/已变化/)
  assert.throws(()=>notes.update(chat,branch,{...edit,text:'长'.repeat(100001)}),/100000/)
  const updated=notes.update(chat,branch,edit)
  assert.match(notes.reference(updated,branch),/更新纠正/)
  assert.throws(()=>notes.update(updated,branch,edit),/已变化/)
  const removed=notes.update(updated,branch,{revision:2,op:'remove',key})
  assert.equal(notes.reference(removed,branch),'')
  assert.equal(branch[1].content,'摘要')
})

test('多版本备份保留各版本匹配的原文，运行时只使用当前可见版本',()=>{
  const entries=[{type:'message',id:'one',message:{role:'assistant',content:'原始回复'}},
    ...['甲版本','乙版本'].map(text=>({type:'context_edit',desktopEdit:'pi-desktop.message-version.v1',
      targetId:'one',replacement:{content:[{type:'text',text}]}}))]
  const contextNotes=['甲版本','乙版本','无此版本'].map(text=>({entry:'one',text,key:text,kind:'quote'}))
  const out=notes.portable({contextNotes},entries)
  assert.equal(out.contextNotes.length,2)
  const ref=notes.reference(out,[{entryId:'one',role:'assistant',content:'甲版本'}])
  assert.match(ref,/甲版本/);assert.doesNotMatch(ref,/乙版本/)
})
