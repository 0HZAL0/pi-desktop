const test=require('node:test')
const assert=require('node:assert/strict')
const {perform}=require('./browser/actions.cjs')
const {keyboard}=require('./browser/interactions.cjs')
const {actions}=require('./browser/tool.cjs')

test('browser tools expose bounded actions without raw execution or clipboard access',()=>{
  for(const op of ['hover','check','key','tasks','agent','webmcp','assets','attach_files','drop_files'])assert.ok(actions.includes(op))
  for(const op of ['cdp','script','eval','clipboard','read_file','shell'])assert.ok(!actions.includes(op))
})

test('editing shortcuts cannot access the OS clipboard or close a window',async()=>{
  for(const text of ['Ctrl+C','Ctrl+V','Ctrl+X','Ctrl+W','Alt+F4','Meta+A'])
    await assert.rejects(keyboard({},{action:'key',text}),/快捷键/)
})

test('typing checks the focused control before each character',async()=>{
  const typed=[]
  const t={epoch:1,guard(){},eval(op){
    if(op==='focused'&&typed.length)throw Error('focus')
  },command(_,p){typed.push(p.text)}}
  await assert.rejects(keyboard(t,{action:'type',text:'中文',ref:'r'}),/focus/)
  assert.deepEqual(typed,['中'])
})

test('incremental observation retains references and reports removed controls',async()=>{
  let controls=['a','b']
  const t={epoch:1,guard(){},connect(){},view:{webContents:{getURL:()=> 'https://example.org/'}},
    eval(_,a){return {text:'相同内容',elements:controls.map(label=>({ref:a.prefix+'-'+label,label}))}}}
  const first=await perform(t,{action:'observe'})
  controls=['a','c']
  const delta=await perform(t,{action:'observe',delta:true})
  assert.deepEqual(delta.removed,[first.elements[1].ref])
  assert.deepEqual(delta.elements.map(x=>x.label),['c'])
  assert.equal(delta.text,undefined)
})

test('an interrupted mutation cannot be repeated before observation',async()=>{
  let sent=0
  const t={epoch:1,guard(){},connect(){},view:{webContents:{}},prefix:'r',
    eval(op,a){if(op==='fill'&&a.validate)return {valid:true};sent++;throw Error('interrupted')}}
  const input={action:'fill',ref:'r-1',text:'test'}
  await assert.rejects(perform(t,input),/interrupted/)
  await assert.rejects(perform(t,input),/禁止重复/)
  assert.equal(sent,1)
})
