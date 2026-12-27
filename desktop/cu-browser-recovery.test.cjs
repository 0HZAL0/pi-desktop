const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createSession}=require('./cu/chat.cjs')

const normal={incognito:false,app:'chrome.exe',title:'Normal - Google Chrome',index:0,pid:120,handle:'41'}
const incognito={...normal,title:'新的无痕式标签页 - Google Chrome',index:1,handle:'42',foreground:true,incognito:true}
const select={action:'select',query:'chrome'}
const enter={action:'hotkey',keys:'Enter'}
const open={action:'hotkey',keys:'Ctrl+Shift+N'}
const uncertain={transition:'refreshed',uncertain:true,dispatched:null}
function fixture(t,{instruction='打开chrome，使用隐身模式，打开哔哩哔哩，搜索AnthropicAI',initial=[normal],added=[incognito],confirm=()=>assert.fail('unexpected confirmation'),key=()=>({dispatched:true}),pick=()=>assert.fail('picker')}={}){
  let windows=initial,target,serial=0
  const calls=[],memory={}
  const session=createSession({memory,level:'full',model:{id:'local',input:['image']},instruction,
    valid:()=>true,open:async()=>'',begin:()=>new AbortController(),end(){}},{
    show:async()=>()=>{},pick,confirm,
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
  assert.deepEqual(s.calls.find(i=>i.privateTarget)?.privateTarget,{pid:120,handle:'42'})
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
test('普通窗口标题命中网站时优先绑定唯一无痕窗口，模式不明确时必须选窗',async t=>{
  const page={...normal,title:'哔哩哔哩 - Google Chrome'}
  const s=fixture(t,{initial:[page,incognito]})
  assert.equal((await s.run(select)).incognito,true)
  assert.equal(s.calls.find(i=>i.action==='bind').index,1)
  let titlePicks=0
  const byTitle=fixture(t,{initial:[page,incognito],pick:async()=>{titlePicks++;return incognito}})
  await byTitle.run({action:'select',query:'哔哩哔哩'})
  assert.equal(titlePicks,1)
  assert.equal(byTitle.memory.window.handle,'42')
  for(const flag of [true,undefined]){
    let picks=0
    const ambiguous=fixture(t,{initial:[{...page,incognito:flag},incognito],pick:async()=>{picks++;return incognito}})
    await ambiguous.run(select)
    assert.equal(picks,1)
    assert.equal(ambiguous.memory.window.handle,'42')
  }
})
test('否定、冲突和仅提及无痕的指令不探测私密窗口，单窗口也交给用户选择',async t=>{
  for(const instruction of ['请用 Chrome 普通窗口搜索天气，请勿使用无痕模式','Chrome 请勿使用隐身模式',
    'Chrome 无痕模式查一下天气，算了','Chrome 无痕模式搜天气安全吗','Chrome 无痕模式',
    'Chrome 无痕模式查一下','Chrome 无痕模式搜天气，换用默认窗口','Chrome 无痕模式搜天气是否安全',
    'Chrome 无痕模式搜索','Chrome 无痕模式搜一下','Chrome 无痕模式查一下……',
    'Chrome 无痕模式查一下天气可以吗','Chrome 无痕模式会保留下载文件','搜索 Chrome 无痕模式搜天气',
    'Chrome 无痕模式搜天气，反悔了','Chrome 无痕模式搜天气或者使用访客窗口',
    '在 Chrome 无痕窗口里查','通过 Chrome 无痕模式搜索','通过 Chrome 无痕模式搜索天气，取消',
    '请用 Chrome 无痕模式帮我搜一下','在 Chrome 无痕窗口查一下天气安全吗',
    '以 Chrome 无痕模式查天气为例','以 Chrome 无痕模式查一下','以 Chrome 无痕窗口 搜索 一下……',
    '以 Chrome 无痕模式查天气，算了','以 Chrome 无痕模式查天气的方法','以 Chrome 无痕模式查天气是否安全',
    '请勿以 Chrome 无痕模式查天气','以 Chrome 无痕模式','请解释以 Chrome 无痕模式查天气',
    '用 Chrome 无痕浏览查天气安全吗','用 Chrome 无痕浏览查一下','用 Chrome 无痕浏览查天气，算了',
    '用 Chrome 无痕浏览查天气会留下记录','请介绍 Chrome 无痕浏览查天气的方法',
    '禁止用 Chrome 无痕浏览搜索天气','用 Chrome 无痕浏览查天气还是普通模式好',
    '使用 Chrome 无痕模式浏览安全吗','打开 Chrome，使用无痕模式，取消，改用默认窗口',
    '打开 Chrome 无痕窗口，算了','使用 Chrome 隐身模式，撤回刚才的请求','打开 Chrome 无痕模式，改为当前窗口',
    '使用 Chrome 无痕模式浏览有什么风险','Open Chrome in incognito mode, cancel that',
    '使用 Chrome 无痕模式，能保护隐私吗','打开 Chrome，使用无痕模式，关闭它',
    '打开 Chrome 搜索天气，严禁使用无痕模式','Chrome 停用无痕模式','Chrome 使用无痕模式或访客模式',
    '请在 Chrome 中关闭无痕窗口','Chrome 搜索“打开无痕模式”','打开 Chrome，使用无痕模式还是访客模式',
    'Chrome 避免使用无痕模式','Chrome 打开无痕模式的教程','Stop using Chrome in incognito mode',
    '打开 Chrome 无痕模式或普通窗口','用 Chrome 搜索无痕模式的说明','Chrome 搜索如何使用无痕模式','Chrome 禁用隐身模式',"Don't open Chrome in incognito mode"]){
    for(const initial of [[normal,incognito],[incognito]]){
      let picked=false
      const s=fixture(t,{instruction,initial,pick:async()=>{picked=true;return initial[0]}})
      await s.run(select)
      assert.ok(picked,instruction)
      assert.ok(!s.calls.some(i=>i.privateChrome),instruction)
    }
  }
  for(const instruction of ['使用 Chrome 隐身模式打开新窗口','请用 Chrome 的无痕窗口搜索天气','打开 Chrome，使用无痕模式',
    'Chrome 无痕模式查一下天气','Chrome 无痕模式搜天气','Chrome无痕窗口搜索明天天气','谷歌浏览器 隐身模式 查询天气',
    '在 Chrome 无痕窗口里查天气','通过 Chrome 无痕模式搜索今天天气',
    '在 Chrome 无痕窗口查一下天气','请用 Chrome 无痕模式帮我搜天气',
    '以 Chrome 无痕模式查天气','请以 Google Chrome 的无痕窗口查一查天气','请帮我以 Chrome 隐身模式 搜一下 明天的天气',
    '用 Chrome 无痕浏览查天气','通过 Chrome 无痕浏览模式搜一下航班','在 Chrome 隐身浏览窗口中查询天气',
    'Chrome 无痕标签页搜天气',
    'Open Chrome in incognito mode','Open an incognito window in Chrome']){
    const s=fixture(t,{instruction,initial:[normal,incognito]})
    assert.equal((await s.run(select)).incognito,true)
  }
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

test('超过八个 Chrome 窗口只复核已知的同进程目标，不从部分结果猜测',()=>{
  const {privateCandidates}=require('./cu/coordination.cjs')
  const rows=Array.from({length:10},(_,i)=>({...normal,handle:String(i)}))
  assert.deepEqual(privateCandidates(rows,rows[9]),[rows[9]])
  assert.deepEqual(privateCandidates(rows,{...rows[9],pid:123}),[])
  assert.deepEqual(privateCandidates(rows),[])
})
test('其他操作成功后，重复未确认的快捷键仍须用户明确核准',async t=>{
  let count=0,asked=0
  const s=fixture(t,{key:()=>++count===1?uncertain:{dispatched:true},confirm:async()=>({response:++asked===2?1:0})})
  await s.run(select)
  await s.run(enter)
  await s.run({action:'observe'})
  await s.run({action:'hotkey',keys:'Ctrl+F'})
  await assert.rejects(s.run(enter),/重复输入/)
  assert.equal(count,2)
  await s.run({action:'observe'})
  assert.equal((await s.run(enter)).dispatched,true)
  assert.equal(asked,2)
})
