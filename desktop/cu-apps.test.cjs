const {test}=require('node:test')
const assert=require('node:assert/strict')
const apps=require('./cu/apps.cjs')
const launch=require('./cu/launch.cjs')
const {createSession}=require('./cu/chat.cjs')
const item={name:'样例编辑器',exe:'D:\\Tools\\SampleEdit.exe'}
const pack={name:'样例绘图',exe:'D:\\Packages\\Art.exe',package:'Paint.Sample_123456789!App'}
const list=apps.entries([item,{...item,name:'Sample Editor'},pack])
test('合并安装项，限制当前用户原文、查询和本地来源',()=>{
  assert.equal(list.length,2)
  for(const [instruction,q] of [['打开样例编辑器','样例编辑器'],['打开 Sample Editor','sampleedit'],['打开样例编辑器','Sample Editor']])
    assert.deepEqual(apps.search(list,instruction,q),[list[0]])
  assert.deepEqual(apps.search(list,'查找样例','样例'),list)
  for(const q of ['样例绘图','Art.exe','D:\\Tools\\SampleEdit.exe','打开样例编辑器 /run'])
    assert.deepEqual(apps.search(list,'打开样例编辑器',q),[])
  assert.deepEqual(apps.search(list,'控制电脑','样例编辑器'),[])
  assert.equal(launch.permitted('读取已打开的记事本，随后启动样例编辑器','样例编辑器'),true)
  assert.ok(!launch.permitted('不要启动样例编辑器','样例编辑器'))
})
test('目录不接受命令、网络路径、卸载器、安装器或伪造的启动对象',async()=>{
  const paths=['setup.exe','cmd.exe','powershell.exe','unins000.exe','regedit.exe','installer.exe','wscript.exe','foo.exe /arg','bad.url','..\\tool.exe']
  assert.deepEqual(apps.entries([...paths.map(file=>({name:'工具',exe:'C:\\Apps\\'+file})),
    {name:'共享',exe:'\\\\server\\tools\\foo.exe'},{...item,name:'卸载应用'}, {...pack,package:'any.exe /run'}]),[])
  assert.equal(apps.eligible(list[0]),false)
  await assert.rejects(launch.start(list[0],new AbortController().signal),/应用不可用/)
})
function mock({instruction='查找并打开样例编辑器',level='full',windows=[],verified=windows,inventory=list,memory={}}={}){
  const calls=[]
  const session=createSession({level,instruction,memory,model:{id:'unit'},open:async()=>'',valid:()=>true,
    begin:()=>new AbortController(),end(){}},{
    start:async({signal})=>({signal,close:async()=>{},run:async input=>{
      calls.push(input.action)
      return input.action==='list'?windows:{items:[]}
    }}),
    registry:{discover:async()=>{calls.push('lookup');return inventory},search:apps.search,eligible:()=>true,verified:async()=>verified},
    locate:async item=>{calls.push('launch '+item.name);return {app:item.app,index:0,pid:1,title:item.name,handle:'1'}},
    show:async()=>()=>{},pick:async()=>{calls.push('pick')}
  })
  return {...session,calls}
}
const find={action:'find_apps',query:'样例编辑器'}
test('唯一模糊结果只供展示，不绑定运行中的 WordPad，也不接受模型补全的名称',async()=>{
  const inventory=apps.entries([{name:'WordPad',exe:'D:\\Tools\\WordPad.exe',startMenu:true}])
  const windows=[{app:'WordPad.exe',pid:24,handle:'41',title:'other.rtf - WordPad',index:0}]
  for(const query of ['Word','WordPad']){
    const s=mock({instruction:'查看已打开的 Word',windows,inventory})
    try{
      const result=JSON.parse(await s.run({action:'search_start',query:'Word'}))
      assert.deepEqual(result.apps,['WordPad'])
      await assert.rejects(s.run({action:'select',query}),/取消/)
      assert.deepEqual(s.calls,['lookup','list','pick'])
    }finally{s.stop()}
  }
})
test('模糊搜索不能授权启动程序或复用之前匹配的窗口',async()=>{
  const inventory=apps.entries([item])
  const previous={app:'SampleEdit.exe',pid:24,handle:'41',title:'SampleEdit',index:0}
  for(const windows of [[],[previous]]){
    const s=mock({instruction:'查找并打开 Sample',windows,inventory,memory:{window:previous}})
    try{
      await s.run({action:'find_apps',query:'Sample'})
      const selection=s.run({action:'select',query:'Sample'})
      if(windows.length)await assert.rejects(selection,/取消/)
      else assert.match(await selection,/部分名称/)
      assert.ok(!s.calls.some(a=>a==='bind'||a.startsWith('launch')))
    }finally{s.stop()}
  }
})
test('开始菜单搜索过滤仅在注册表出现的应用，搜索时不启动',async()=>{
  const s=mock({instruction:'查找样例'})
  try{
    list[0].startMenu=true
    const r=JSON.parse(await s.run({action:'search_start',query:'样例'}))
    assert.deepEqual(r.apps,['样例编辑器'])
    assert.deepEqual(s.calls,['lookup'])
  }finally{delete list[0].startMenu;s.stop()}
})
test('按需查询只返回应用名，直接选窗也可发现和启动，一轮只扫描一次',async()=>{
  for(const useSearch of [true,false]){
    const s=mock()
    try{
      if(useSearch){
        const result=await s.run(find)
        assert.deepEqual(JSON.parse(result).apps,['样例编辑器'])
        assert.doesNotMatch(result,/Tools|exe|样例绘图/)
        assert.deepEqual(s.calls,['lookup'])
      }
      assert.equal(JSON.parse(await s.run({...find,action:'select'})).launched,true)
      assert.equal(s.calls.filter(x=>x==='lookup').length,1)
      assert.deepEqual(s.calls.slice(-2),['launch 样例编辑器','bind'])
      await assert.rejects(s.run({...find,action:'switch'}),/已尝试/)
    }finally{s.stop()}
  }
})
test('仅完全访问允许查询。多个匹配项、仅由模型提出的名称都不启动',async()=>{
  for(const level of ['read','ask','turn']){
    const s=mock({level})
    assert.match(await s.run(find),/完全访问/)
    assert.deepEqual(s.calls,[])
    s.stop()
  }
  const s=mock({instruction:'查找并启动样例'})
  try{
    const result=JSON.parse(await s.run({action:'select',query:'样例'}))
    assert.equal(result.apps.length,2)
    assert.deepEqual(s.calls,['list','lookup'])
  }finally{s.stop()}
  const other=mock({instruction:'打开指定软件'})
  await assert.rejects(other.run({...find,action:'select'}),/没有可用窗口/)
  assert.deepEqual(other.calls,['list','lookup'])
})
test('按安装项关联的进程路径复用最小化窗口，错误路径不能自动绑定',async()=>{
  const windows=[{app:'SampleEdit.exe',title:'Untitled',index:0,minimized:true,pid:24,handle:'42'}]
  const s=mock({windows})
  try{
    assert.equal(JSON.parse(await s.run({...find,action:'select'})).restored,true)
    assert.deepEqual(s.calls,['list','lookup','restore'])
  }finally{s.stop()}
  const wrong=mock({windows,verified:[]})
  await assert.rejects(wrong.run({...find,action:'select'}),/取消/)
  assert.deepEqual(wrong.calls,['list','lookup','pick'])
})
