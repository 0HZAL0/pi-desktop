const {test}=require('node:test')
const assert=require('node:assert/strict')
const {resolveWindow,withoutSource,documentScope}=require('./cu/window-match.cjs')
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
  assert.equal(resolveWindow(list,'继续在记事本 刚才的 beta.txt 内写入','记事本').window,second)
  assert.equal(resolveWindow([note],'打开记事本 beta.txt','notepad').choose,true)
  assert.equal(resolveWindow(list,'从记事本复制到写字板').choose,true)
  assert.equal(resolveWindow(list,'从记事本复制到写字板','写字板').window,word)
  assert.equal(resolveWindow([note,word],'请读取记事本','写字板').choose,true)
})
test('自动选窗严格匹配完整文件名，单个窗口和模型提示都不能放宽限制',()=>{
  const short={...note,title:'report.txt - 记事本'}
  for(const file of ['2026-report.txt','final.report.txt','x+report.txt','年度report.txt','report.txt.bak','“yearly report.txt”']){
    const instruction='请在记事本的 '+file+' 里填写日期'
    assert.equal(resolveWindow([short],instruction,'记事本').choose,true,file)
  }
  for(const file of ['2026-report.txt','final.report.txt','yearly report.txt','年度report.txt','中国.txt']){
    const exact={...second,title:'*'+file+' - 记事本'}
    for(const name of ['“'+file+'”','D:/Reports/'+file,file.toUpperCase()]){
      assert.equal(resolveWindow([short,exact],'请在记事本的 '+name+' 里填写日期','记事本').window,exact,name)
    }
    assert.equal(resolveWindow([exact,{...exact,handle:'15'}],'记事本 '+file).choose,true)
  }
})
test('显式文件名不匹配时，完全访问也不能复用记忆窗口或启动新窗口',async()=>{
  const previous={...note,title:'report.txt - 记事本'}
  const calls=[]
  const session=createSession({level:'full',instruction:'请在记事本的 2026-report.txt 里填写日期',
    memory:{window:previous},model:{id:'unit'},valid:()=>true,open:async()=>'',begin:()=>new AbortController(),end(){}},{
    start:async({signal})=>({signal,close:async()=>{},async run(input){
      calls.push(input.action)
      return [previous]
    }}),
    show:async()=>()=>{},pick:async()=>{calls.push('pick')},
    registry:{discover:async()=>assert.fail('不应回退到应用搜索')},
    locate:async()=>assert.fail('不应启动空白窗口')
  })
  try{
    await assert.rejects(session.run({action:'select',query:'记事本'}),/取消选窗/)
    assert.deepEqual(calls,['list','pick'])
  }finally{session.stop()}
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

test('明确切换应用后，目标文件只约束目标窗口',()=>{
  const text='查看 7-Zip File Manager。切到已经打开的 VS Code，读取当前 source.txt 编辑器'
  assert.equal(documentScope(text,'7-Zip File Manager'),'查看 7-Zip File Manager')
  assert.equal(documentScope(text,'VS Code'),text)
  assert.equal(documentScope(text,'无关软件'),text)
  assert.equal(documentScope('查看 7-Zip File Manager。切到某处 source.txt','7-Zip File Manager'),'查看 7-Zip File Manager。切到某处 source.txt')
  const code={app:'Code.exe',title:'source.txt - CU-test-'}
  assert.equal(resolveWindow([code],text,'VS Code').window,code)
  assert.ok(resolveWindow([{...code,title:'other.txt - CU-test-'}],text,'VS Code').choose)
})

test('引号和路径内的操作词属于完整文件名',()=>{
  const code={app:'Code.exe',title:'source.txt - VS Code'}
  for(const name of ['“读取当前 source.txt”','C:/work/读取当前 source.txt'])
    assert.ok(resolveWindow([code],'在 VS Code 查看 '+name,'VS Code').choose)
})
