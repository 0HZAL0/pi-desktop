const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createSession}=require('./cu/chat.cjs')

const normal={app:'chrome.exe',title:'Normal - Google Chrome',index:0,pid:120,handle:'41'}
const incognito={...normal,title:'新的无痕式标签页 - Google Chrome',index:1,handle:'42',foreground:true,incognito:true}
const select={action:'select',query:'chrome'}
const enter={action:'hotkey',keys:'Enter'}
const open={action:'hotkey',keys:'Ctrl+Shift+N'}
const uncertain={transition:'refreshed',uncertain:true,dispatched:null}
function fixture(t,{initial=[normal],added=[incognito],key=()=>({dispatched:true}),pick=()=>assert.fail('picker')}={}){
  let windows=initial,target,serial=0
  const calls=[],memory={}
  const session=createSession({memory,level:'full',model:{id:'local',input:['image']},instruction:'打开chrome，使用隐身模式，打开哔哩哔哩，搜索AnthropicAI',
    valid:()=>true,open:async()=>'',begin:()=>new AbortController(),end(){}},{
    show:async()=>()=>{},pick,confirm:()=>assert.fail('unexpected confirmation'),
    registry:{discover:async()=>[],search:()=>[],eligible:()=>false},
    start:async({signal})=>({signal,close:async()=>{},run:async input=>{
      calls.push(input)
      if(input.action==='list')return windows.map(w=>({...w}))
      if(input.action==='siblings')return windows.filter(w=>w.pid===target.pid)
      if(input.action==='bind')target=windows.find(w=>w.index===input.index)
      if(input.action==='screenshot')return {image:'test',ref:'frame',region:'window'}
      const items=[{name:target.title,role:'Edit',ref:String(++serial),actions:['fill']}]
      if(input.action==='hotkey'){
        if(input.text==='17+16+78'){
          windows=[...windows,...added]
          return {items,...uncertain}
        }
        return {items,...key(input)}
      }
      return {items,dispatched:input.action==='fill',addressFocused:input.text==='https://www.bilibili.com/'}
    }})
  })
  t.after(()=>session.stop())
  return {calls,memory,async run(input){
    const result=await session.run(input)
    return JSON.parse(result.text||result)
  }}
}
test('新无痕窗口同进程、唯一且在前台，自动绑定并允许重新选窗和两次 Enter',async t=>{
  const s=fixture(t)
  await s.run(select)
  const opened=await s.run(open)
  assert.equal(opened.transition,'new_window')
  assert.equal(opened.incognito,true)
  assert.equal(s.memory.window.handle,'42')
  assert.equal((await s.run(select)).window,incognito.title)
  for(const text of ['https://www.bilibili.com/','AnthropicAI']){
    const {items}=await s.run({action:'observe'})
    await s.run({action:'fill',ref:items[0].ref,text})
    assert.equal((await s.run(enter)).dispatched,true)
  }
  assert.deepEqual(s.calls.filter(i=>i.action==='hotkey').map(i=>i.text),['17+16+78','13','13'])
})
test('已存在的无痕窗口只接受唯一浏览器级标记，不信任网页标题',async t=>{
  const s=fixture(t,{initial:[{...normal,title:incognito.title},incognito]})
  assert.equal((await s.run(select)).incognito,true)
  assert.equal(s.memory.window.handle,'42')
})
test('同时出现多个窗口不猜测目标，结果不明的快捷键不能重放，仍然能观察和发送其他输入',async t=>{
  const s=fixture(t,{added:[incognito,{...incognito,index:2,handle:'43'}]})
  await s.run(select)
  assert.equal((await s.run(open)).uncertain,true)
  assert.equal(s.memory.window.handle,'41')
  await s.run({action:'observe'})
  await assert.rejects(s.run(open),/重复输入/)
  assert.equal((await s.run({action:'screenshot'})).ref,'frame')
  await s.run(enter)
  await s.run(enter)
  assert.equal(s.calls.filter(i=>i.text==='17+16+78').length,1)
})
test('未确认的 Enter 不随截图和观察解除保护，误重试不结束会话',async t=>{
  const s=fixture(t,{key:()=>uncertain})
  await s.run(select)
  await s.run(enter)
  await s.run({action:'observe'})
  await assert.rejects(s.run(enter),/重复输入/)
  await s.run({action:'screenshot'})
  await assert.rejects(s.run(enter),/重复输入/)
  assert.equal(s.calls.filter(i=>i.text==='13').length,1)
  assert.ok((await s.run({action:'observe'})).items.length)
})
test('仅在地址栏跳转后页面已改变且新字段已填好时解除上次回车保护',async t=>{
  for(const change of [true,false]){
    let count=0
    const s=fixture(t,{key:()=>++count===1?{...uncertain,rootTitle:change?'New page':normal.title}:{dispatched:true}})
    const first=await s.run(select)
    await s.run({action:'fill',ref:first.items[0].ref,text:'https://www.bilibili.com/'})
    assert.equal((await s.run(enter)).uncertain,true)
    const page=await s.run({action:'observe'})
    await s.run({action:'fill',ref:page.items[0].ref,text:'AnthropicAI'})
    if(change)assert.equal((await s.run(enter)).dispatched,true)
    else await assert.rejects(s.run(enter),/重复输入/)
  }
})
test('同名网页和多个无痕窗口仍交给用户选择',async t=>{
  for(const incognitoFlag of [true,false]){
    let count=0
    const initial=[{...normal,title:incognito.title,incognito:incognitoFlag},{...incognito,incognito:incognitoFlag}]
    const s=fixture(t,{initial,pick:async()=>{count++;return initial[1]}})
    await s.run(select)
    assert.equal(count,1)
  }
})
