const {test}=require('node:test')
const assert=require('node:assert/strict')
const {tracker,compactFrames}=require('./cu/progress.cjs')
const {ruleFor,preferences}=require('./cu/access.cjs')

test('同名程序不继承允许，拒绝规则优先',()=>{
  const exe='C:\\Apps\\Editor.exe',other='D:\\Apps\\Editor.exe'
  const {apps}=preferences({apps:[{exe,rule:'allow'},{exe:'bad',rule:'allow'}]})
  assert.equal(apps.length,1)
  assert.equal(ruleFor(apps,'Editor',exe.toLowerCase()),'allow')
  assert.equal(ruleFor(apps,'Editor',other),'inherit')
  assert.equal(ruleFor(apps,'Editor'),'inherit')
  apps.push({exe:other,rule:'deny'})
  assert.equal(ruleFor(apps,'Editor.exe',exe),'deny')
  assert.equal(preferences().defaultOn,false)
})
test('进展持续时不耗尽额度，刷新引用不能掩盖重复观察',()=>{
  const task=tracker()
  for(let i=0;i<300;i++){
    assert.equal(task.record({action:'observe'},JSON.stringify({text:String(i)})),undefined)
  }
  assert.equal(task.summary().steps,300)
  const loop=()=>Array.from({length:5},(_,i)=>task.record({action:'observe'},JSON.stringify({ref:String(i),text:'同一界面'})))
  assert.deepEqual(loop(),[undefined,undefined,'adjust','adjust','pause'])
  assert.equal(loop().at(-1),'stop')
})
test('未确认写入通过检查点传递，保留操作名，丢弃原文与引用',()=>{
  const task=tracker()
  task.start('fill')
  task.record({action:'fill',text:'private'},JSON.stringify({uncertain:true,ref:'old'}))
  const saved=task.checkpoint()
  assert.doesNotMatch(JSON.stringify(saved),/private|old/)
  assert.equal(tracker(saved).summary().pending,'fill')
})
test('大窗口历史精简旧控件树，保留最近两次观察、写入结果及原始记录',()=>{
  const view={window:'report.txt',savedBytes:15,dispatched:true,items:Array.from({length:100},(_,i)=>
    ({name:'field '+i,ref:'old'+i,value:'a'.repeat(100)}))}
  const entry={role:'toolResult',toolName:'computer_use',content:[{type:'text',text:JSON.stringify(view)}]}
  const history=Array(8).fill(entry)
  const projected=compactFrames(history)
  const old=JSON.parse(projected[0].content[0].text)
  assert.equal(old.items,undefined)
  assert.equal(old.savedBytes,15)
  assert.equal(old.dispatched,true)
  assert.equal(old.omittedControls,100)
  assert.match(old.preview,/field 0/)
  assert.deepEqual(projected.slice(-2),history.slice(-2))
  assert.equal(JSON.parse(history[0].content[0].text).items.length,100)
  assert.ok(JSON.stringify(projected).length<JSON.stringify(history).length/2)
})
test('历史截图只压缩模型上下文，保留最近增量的底图及其他工具图片',()=>{
  const frame=(delta=false,toolName='computer_use')=>({role:'toolResult',toolName,content:[
    {type:'text',text:JSON.stringify(delta?{delta:{x:2}}:{})},{type:'image',data:'png'}]})
  const original=[frame(),frame(false,'browser_use'),frame(),frame(true),frame(),frame(true)]
  const next=compactFrames(original)
  assert.equal(next[0].content[1].type,'text')
  assert.equal(original[0].content[1].type,'image')
  assert.deepEqual(next.slice(1),original.slice(1))
})
