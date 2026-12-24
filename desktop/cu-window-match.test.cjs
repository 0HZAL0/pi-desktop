const {test}=require('node:test')
const assert=require('node:assert/strict')
const {resolveWindow,withoutSource}=require('./cu/window-match.cjs')
const {createSession}=require('./cu/chat.cjs')
const note={app:'Notepad.exe',title:'alpha.txt - 记事本',handle:'11',pid:1,index:0}
const second={...note,title:'beta.txt - 记事本',handle:'12',index:1}
const word={app:'WORDPAD.EXE',title:'文档 - 写字板',handle:'13',pid:2,index:2}
const fake={app:'msedge.exe',title:'记事本',handle:'15',pid:4,index:3}
const list=[note,second,word,fake]
test('匹配中文名称、英文别名和普通软件进程，拒绝仅由模型指定的窗口',()=>{
  assert.equal(resolveWindow(list,'把编号写到写字板','WordPad').window,word)
  assert.equal(resolveWindow(list,'把编号写到 WordPad').window,word)
  assert.equal(resolveWindow([{app:'Blender.exe',title:'Scene'}],'请操作 Blender','blender').window.title,'Scene')
  assert.equal(resolveWindow(list,'控制我的电脑','写字板').window,undefined)
  assert.equal(resolveWindow([fake],'打开记事本','记事本').window,undefined)
  assert.equal(resolveWindow([note],'使用 Notepad++','Notepad').window,undefined)
  assert.equal(resolveWindow([word],'在 Word 里写字','Word').window,undefined)
})
test('多窗口不按顺序猜测，不对错误文件降级匹配',()=>{
  assert.equal(resolveWindow(list,'查看记事本','记事本').choose,true)
  assert.equal(resolveWindow(list,'查看记事本里的beta.txt','记事本').window,second)
  assert.equal(resolveWindow([note],'打开记事本 beta.txt','notepad').choose,true)
  assert.equal(resolveWindow(list,'从记事本复制到写字板').choose,true)
  assert.equal(resolveWindow(list,'从记事本复制到写字板','写字板').window,word)
  assert.equal(resolveWindow([note,word],'请读取记事本','写字板').choose,true)
})
test('拖放只排除选中的源文件，目标文档必须匹配，包括路径和同名后缀',async()=>{
  const targetOnly='把已选文件拖到 Word 的 beta.docx'
  assert.equal(withoutSource(targetOnly,'beta.docx'),targetOnly)
  assert.equal(withoutSource('往 beta.docx 中拖入 a.docx','a.docx').trim(),'往 beta.docx 中拖入')
  const explorer={app:'explorer.exe',title:'Downloads',handle:'21',pid:4,index:0}
  const alpha={app:'WINWORD.EXE',title:'alpha.docx - Word',handle:'22',pid:5,index:1}
  const beta={...alpha,title:'beta.docx - Word',handle:'23',index:2}
  for(const file of ['a.png','a.docx','alpha.docx'])for(const found of [false,true]){
    const windows=found?[explorer,alpha,beta]:[explorer,alpha]
    const binds=[]
    const session=createSession({level:'full',instruction:'将资源管理器中的 '+file+' 拖到 Word 已打开的 D:/Reports/beta.docx 中',
      model:{id:'unit'},valid:()=>true,open:async()=>'',begin:()=>new AbortController(),end(){}},{
      start:async({signal})=>({signal,close:async()=>{},async run(input){
        if(input.action==='list')return windows
        if(input.action==='pick_file')return {file,sourceRef:'source'}
        binds.push(input.index)
        return {items:[{ref:'file',actions:['pick_file']}]}
      }}),
      registry:{discover:async()=>[],search:()=>[],eligible:()=>true},
      show:async()=>()=>{},pick:async()=>undefined,locate:async()=>assert.fail('不能打开空白文档')
    })
    try{
      await session.run({action:'select',query:'资源管理器'})
      await session.run({action:'pick_file',ref:'file'})
      const target=session.run({action:'switch',query:'Word'})
      if(found)assert.equal(JSON.parse(await target).window,beta.title)
      else await assert.rejects(target,/取消/)
      assert.deepEqual(binds,found?[0,2]:[0])
    }finally{session.stop()}
  }
})
test('完整会话只在完全访问模式自动绑定，切换应用时不沿用旧窗口',async()=>{
  for(const level of ['read','ask','turn','full']){
    const memory={},picks=[],binds=[]
    const env={level,memory,model:{id:'demo'},valid:()=>true,open:async()=>'',begin:()=>new AbortController(),end(){}}
    const deps={start:async({signal})=>({signal,close:async()=>{},async run(input){
      if(input.action==='list')return [note,word,fake]
      binds.push(input.index)
      return {items:[]}
    }}),show:async()=>()=>{},pick:async(_,__,data)=>{picks.push(data.query);return data.query==='写字板'?word:note}}
    for(const app of ['记事本','写字板']){
      const session=createSession({...env,instruction:'请查看'+app},deps)
      try{
        const result=await session.run({action:'select',query:app})
        assert.equal(result.includes('msedge'),false)
      }finally{session.stop(true)}
    }
    assert.deepEqual(binds,[0,2])
    assert.equal(picks.length,level==='full'?0:2)
  }
})
