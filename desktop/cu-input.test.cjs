const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
test('托管窗口只允许同级普通进程或中完整性宿主中的低完整性应用',()=>{
  const {checkHosted}=require('./cu/admin.cjs')
  const check=(integrity,childIntegrity,previous)=>checkHosted({integrity,childIntegrity},previous)
  check(8192,4096)
  check(8192,8192)
  for(const args of [[8192,4096,8192],[8192,-2],[8192,12288],[8192,0],[4096,8192],[12288,12288],[8192,undefined]])
    assert.throws(()=>check(...args))
})
test('打开文件交还后只在绑定和空闲复核均通过时放行一次',async()=>{
  const {resumeFileOpen}=require('./cu/coordination.cjs')
  const original={handle:'42',title:'blank',parentTitle:'editor'}
  async function check(at,change){
    let reads=0,bindings=0,waits=0
    const blocked=await resumeFileOpen(original,{
      probe:async()=>({...original,...(++reads===at?change:{})}),
      focused:()=>reads!==at||!change.blur,
      bind:async()=>bindings++,quiet:async()=>waits++
    })
    assert.equal(bindings,at===1?0:1)
    assert.equal(waits,bindings)
    return blocked?.transition
  }
  assert.equal(await check(0,{}),undefined)
  for(const at of [1,2]){
    assert.equal(await check(at,{minimized:true}),'minimized')
    for(const change of [{title:'other'},{handle:'43'},{parentTitle:'changed'},{popup:true},{blur:true}])
      assert.equal(await check(at,change),at===1?'resumed':'refreshed')
  }
})
const {createSession}=require('./cu/chat.cjs')
const {shortcut,parse,fileName,authorized,prepare}=require('./cu/input.cjs')
test('允许应用快捷键，文件及跨窗口动作单独处理，拒绝任意键码和多行输入',async()=>{
  assert.equal(shortcut('Ctrl+A'),'17+65')
  assert.equal(shortcut('ctrl + shift + end'),'17+16+35')
  assert.equal(shortcut('ctrl+shift+p'),'17+16+80')
  assert.equal(shortcut('enter'),'13')
  assert.equal(shortcut('Ctrl++'),'17+187')
  assert.equal(parse('Ctrl+Shift+S').action,'save_as')
  assert.equal(parse('Ctrl+Insert').action,'copy')
  assert.equal(parse('Shift+Insert').action,'paste')
  assert.equal(parse('Alt+Tab').action,'switch')
  for(const key of ['Ctrl+O','Ctrl+S','Win+R','alt+f4','17+65','ctrl+ctrl+p','ctrl+alt+delete'])assert.throws(()=>shortcut(key))
  await assert.rejects(prepare({action:'type_text',text:'hello\nworld'},''),/单行/)
  assert.equal(await prepare({action:'type_text',text:'完成|42'},''),'完成|42')
})
test('拒绝命令、系统目录、网络路径、路径穿越和伪造文件扩展名',()=>{
  const valid='D:\\临时文件\\记录 1.txt'
  assert.equal(fileName(valid),valid)
  assert.ok(authorized(valid,'请打开“D:/临时文件/记录 1.txt”'))
  assert.ok(!authorized(valid,'请打开“D:/临时文件/记录 1.txt.bak”'))
  for(const file of ['C:\\Windows\\x.txt','D:\\app.exe','D:\\foo\\..\\x.txt','\\\\server\\a.txt','D:\\x:abc.txt','D:\\NUL.txt','C:\\x.txt /arg','D:\\a\\Startup\\x.txt','https://site.invalid/x.txt'])
    assert.throws(()=>fileName(file))
})
test('模型遗漏另存路径时请求选择目标，只有明确原地保存才允许 Ctrl+S',async()=>{
  const save={action:'save_file'}
  for(const instruction of ['保存一份副本到 D:/backup.txt','按 Ctrl+Shift+S','保存当前文件为副本',
    'Save a copy of the current file','save as report.txt','保存到新文件','保存当前文档，路径为 D:/new.txt','保存']){
    let asked=false
    await assert.rejects(prepare(save,instruction,async saving=>{
      assert.equal(saving,true)
      asked=true
      return null
    }),/取消/)
    assert.ok(asked,instruction)
  }
  for(const instruction of ['按 Ctrl+S','保存当前文档','识别文字后保存当前文件','原地保存','save the current file']){
    assert.equal(await prepare(save,instruction,()=>assert.fail('原地保存不应弹出选择器')),'')
  }
  await assert.rejects(prepare({action:'save_as'},'保存当前文档',async()=>null),/取消/)
  assert.equal(await prepare(save,'不要修改格式，保存当前文件'),'')
  assert.equal(await prepare(save,'保存当前文件，然后打开“D:/old.txt”，再打开“D:/report.txt”'),'')
})
test('否定保存指令优先于原地保存、另存路径和快捷键',async()=>{
  for(const instruction of ['修改后不保存当前文件','请勿保存当前文件','请勿直接原地保存','禁止自动保存当前文档',
    '不要按 Ctrl+S','修改后不按 Ctrl + S','请勿按下 Ｃｔｒｌ＋Ｓ','不要自动按 Ctrl+Shift+S',
    'Do not save the current file','Don’t press Ctrl+S','never save in place','保存当前文件？请勿保存']){
    for(const request of [{action:'save_file'},{action:'save_as',path:'D:\\new.txt'}]){
      await assert.rejects(prepare(request,instruction,()=>assert.fail('否定保存时不应弹出选择器')),/明确要求/,instruction)
    }
  }
})
test('文件路径必须来自本轮原文或本机选择器，另存为不可覆盖',{skip:process.platform!=='win32'},async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cu-file-'))
  const from=path.join(dir,'old.txt'),to=path.join(dir,'new.txt')
  try{
    fs.writeFileSync(from,'unchanged')
    const open={action:'open_file',path:from}
    assert.equal(await prepare(open,'打开 '+from),from)
    assert.equal(await prepare({...open,path:to},'请打开文件',async()=>from),from)
    await assert.rejects(prepare(open,'打开',async()=>null),/取消/)
    const save={action:'save_file',path:to}
    assert.equal(await prepare(save,'另存为 '+to),to)
    await assert.rejects(prepare({...save,path:from},'另存为 '+from),/已存在/)
    assert.equal(fs.readFileSync(from,'utf8'),'unchanged')
    assert.equal(fs.existsSync(to),false)
    await assert.rejects(prepare({action:'save_file'},'不要保存'),/明确要求/)
    assert.equal(await prepare({action:'save_file'},'按 Ctrl+S'), '')
    assert.equal(await prepare({action:'save_file'},'保存到新文件，保留原件',async()=>to),to)
    await assert.rejects(prepare({action:'save_file'},'禁止直接保存',async()=>to),/明确要求/)
  }finally{fs.unlinkSync(from);fs.rmdirSync(dir)}
})
function mock(level='full',rejectDrag=false,instruction='操作 VS Code',options={}){
  const calls=[],memory={},w={app:'Code.exe',pid:10,title:'test',handle:'11',index:0}
  const chat=createSession({level,instruction,memory,previous:options.previous,model:{id:'demo',input:['image']},valid:()=>true,
    open:async()=>'',begin:()=>new AbortController(),end(){}},{
    start:async({signal})=>({signal,close:async()=>{},run:async item=>{
      calls.push(item)
      if(item.action==='list')return [w]
      if(item.action==='hotkey'&&options.hotkey)return {items:[],...options.hotkey}
      if(item.action==='click_at'&&options.partial)return {ref:'shot'+calls.length,width:301,height:201,image:'new',
        dispatched:true,uncertain:true,delta:{x:0,y:0},hint:'不要重放'}
      if(item.action==='observe'&&options.partial)return {items:[{name:'Clicked'}]}
      if(item.action==='drag'&&rejectDrag)return {retry:true,region:'bottom_right'}
      if(['screenshot','drag','scroll_at','click_at'].includes(item.action))return {ref:'shot'+calls.length,width:301,height:201,image:'test',region:'window'}
      return {items:[],updatedTitle:'test*'}
    }}),show:async()=>()=>{},pick:async()=>w,confirm:options.confirm
  })
  return {...chat,calls,memory}
}
test('完全访问下快捷键切换界面后，旧图不能点击，新图只派发一次且不弹复核框',async()=>{
  for(const transition of ['title','popup','returned','refreshed']){
    const s=mock('full',false,'操作 VS Code',{hotkey:{transition,uncertain:true,dispatched:null},confirm:()=>assert.fail('不应弹窗')})
    try{
      await s.run({action:'select'})
      await s.run({action:'screenshot'})
      await s.run({action:'hotkey',keys:'Ctrl+F'})
      const click={action:'click_at',x:45,y:40,ref:'shot3'}
      assert.equal(JSON.parse(await s.run(click)).dispatched,false)
      assert.equal(s.checkpoint().pending,'hotkey')
      const fresh=JSON.parse((await s.run({action:'screenshot'})).text)
      await s.run({...click,ref:fresh.ref})
      assert.equal(s.checkpoint().pending,undefined)
      assert.deepEqual(s.calls.map(c=>c.action),['list','bind','screenshot','hotkey','screenshot','click_at'])
      await assert.rejects(s.run({...click,ref:'shot6'}),/重复点击/)
    }finally{s.stop()}
  }
})
test('驱动仅确认派发时保留增量图警告，新图可继续点击，读取控件不会将上一步记为成功',async()=>{
  const s=mock('full',false,'操作 VS Code',{partial:true,confirm:()=>assert.fail('不应弹窗')})
  try{
    await s.run({action:'select'})
    await s.run({action:'screenshot'})
    for(const n of [3,4]){
      const out=JSON.parse((await s.run({action:'click_at',ref:'shot'+n,x:n*20,y:25})).text)
      assert.match(out.hint,/不要重放.*差异区域/)
      assert.equal(s.checkpoint().pending,'click_at')
    }
    await s.run({action:'observe'})
    assert.equal(s.checkpoint().pending,undefined)
    assert.deepEqual(s.checkpoint().completed,[])
  }finally{s.stop()}
})
test('已派发的正常切换不误报未派发，跨轮或中断后的不明结果仍要复核',async()=>{
  for(const kind of ['confirmed','resume','interrupted']){
    let prompts=0
    const s=mock('full',false,'操作 VS Code',{
      previous:kind==='resume'?{pending:'hotkey'}:undefined,
      hotkey:kind==='confirmed'?{transition:'title',dispatched:true,uncertain:false}:{transition:'resumed',uncertain:true,dispatched:null},
      confirm:async()=>{prompts++;return {response:1}}
    })
    try{
      await s.run({action:'select'})
      if(kind!=='resume'){
        const out=JSON.parse(await s.run({action:'hotkey',keys:'Ctrl+F'}))
        if(kind==='confirmed')assert.match(out.hint,/已派发/)
      }
      const fresh=JSON.parse((await s.run({action:'screenshot'})).text)
      await s.run({action:'click_at',ref:fresh.ref,x:20,y:10})
      assert.equal(prompts,kind==='confirmed'?0:1)
      assert.equal(s.checkpoint().pending,undefined)
    }finally{s.stop()}
  }
})
test('本轮已指定路径，文件快捷键缺参时不弹窗或产生待核对写入',async()=>{
  const s=mock('full',false,'操作 VS Code，打开 D:/source.txt 另存为 D:/copy.txt')
  try{
    await s.run({action:'select'})
    for(const keys of ['Ctrl+O','Ctrl+Shift+S']){
      const result=JSON.parse(await s.run({action:'hotkey',keys}))
      assert.equal(result.dispatched,false)
      assert.match(result.error,/path/)
      assert.equal(s.checkpoint().pending,undefined)
    }
    assert.deepEqual(s.calls.map(c=>c.action),['list','bind'])
  }finally{s.stop()}
})
test('拖动前目标区域变化时只刷新图像，不重放鼠标动作',async()=>{
  const s=mock('full',true)
  try{
    await s.run({action:'select'})
    await s.run({action:'screenshot',region:'bottom_right'})
    const result=await s.run({action:'drag',x:10,y:15,x2:120,y2:100,ref:'shot3'})
    assert.equal(JSON.parse(result.text).dispatched,false)
    assert.equal(JSON.parse(result.text).ref,'shot5')
    assert.equal(s.calls.at(-1).region,'bottom_right')
    assert.deepEqual(s.calls.map(c=>c.action),['list','bind','screenshot','drag','screenshot'])
  }finally{s.stop()}
})
test('限制其他权限发出前台输入或文件操作',async()=>{
  for(const level of ['read','ask','turn'])for(const action of ['hotkey','type_text','save_file','open_file','drag','scroll_at']){
    const s=mock(level)
    try{
      await s.run({action:'select'})
      await assert.rejects(s.run({action}),/完全访问/)
      assert.equal(s.calls.length,2)
    }finally{s.stop()}
  }
})
test('拖拽校验两个端点，滚动校验方向和范围，输入更新标题并清除截图引用',async()=>{
  const s=mock()
  try{
    await s.run({action:'select'})
    await s.run({action:'screenshot'})
    const drag={action:'drag',ref:'shot3',x:0,y:1000,x2:1000,y2:500,space:'1000'}
    assert.match(await s.run({...drag,x2:1001}),/范围/)
    await s.run(drag)
    const {x,y,x2,y2}=s.calls.at(-1)
    assert.deepEqual([x,y,x2,y2],[0,200,300,100])
    assert.match(await s.run(drag),/最新截图/)
    const scroll={action:'scroll_at',ref:'shot4',x:21,y:33,direction:'down',amount:3}
    assert.match(await s.run({...scroll,amount:100}),/滚动方向/)
    assert.match(await s.run({...scroll,direction:'none'}),/滚动方向/)
    await s.run(scroll)
    assert.equal(s.calls.at(-1).amount,3)
    await s.run({action:'hotkey',keys:'Ctrl+A'})
    assert.equal(s.memory.window.title,'test*')
    assert.match(await s.run({...scroll,ref:'shot5'}),/最新截图/)
    await s.run({action:'type_text',text:'ok'})
    s.recover()
    assert.match(await s.run({action:'observe'}),/resumed/)
    await assert.rejects(s.run({action:'type_text',text:'ok'}),/重复输入/)
  }finally{s.stop()}
})
test('续接快捷键仅限明确指向原进程、句柄与文档的指令，拒绝窗口被替换',async()=>{
  for(const changed of [false,true]){
    const w={app:'Code.exe',pid:12,title:'source.txt - VS Code',handle:'90',index:0}
    const memory={window:{...w}},calls=[]
    const chat=createSession({level:'full',instruction:'继续在 VS Code 的 source.txt 全选，另存为“D:/output/report.txt”',
      memory,model:{id:'demo'},open:async()=>'',valid:()=>true,begin:()=>new AbortController(),end(){}},{
      start:async({signal})=>({signal,close:async()=>{},run:async input=>{
        calls.push(input.action)
        return input.action==='list'?[{...w,pid:changed?17:12}]:{items:[]}
      }}),show:async()=>()=>{}
    })
    try{
      const action=chat.run({action:'hotkey',keys:'ctrl+a'})
      if(changed)await assert.rejects(action,/核实上轮目标/)
      else await action
      assert.deepEqual(calls,changed?['list']:['list','bind','hotkey'])
    }finally{chat.stop()}
  }
})

test('禁止在选区上再次拖动不授权文件拖放，也不把打开路径当作当前窗口标题',async()=>{
  const s=mock('full',false,'使用 VS Code 打开 D:/sample.txt，拖选文字，不要在选区上再次拖动。')
  try{
    await s.run({action:'select',query:'VS Code'})
    assert.deepEqual(s.calls.map(c=>c.action),['list','bind'])
    assert.match(JSON.parse(await s.run({action:'pick_file',ref:'missing'})).error,/明确要求拖放/)
  }finally{s.stop()}
})
