const {test}=require('node:test'),assert=require('node:assert/strict')
const {sameContext,searchModels,undo,split,join,loss,layout,effortLevels,canTurnOff}=require('./ux-rules.js')
const branch=require('./message-branch.cjs')
test('项目、模式和助手都参与草稿归属判定',()=>{
  const a={mode:1,folder:'A'}
  assert.ok(sameContext(a,{...a}))
  for(const different of [{mode:2},{folder:'B'},{assistantId:'new'}])assert.ok(!sameContext(a,{...a,...different}))
})
test('模型混合查询、显示名和精确 ID 排序',()=>{
  const id='deepseek-ai/DeepSeek-V4.1-Flash'
  const model={name:'DeepSeek V4.1 Flash',id,group:'测试服务',provider:'local'}
  const items=[{id:id+'-backup'},model,{id:'other'}]
  for(const q of ['deepseek flash','DeepSeek V4.1 Flash',id.toLowerCase(),'测试服务  FLASH','Local v4.1'])assert.ok(searchModels(items,q).includes(model))
  assert.equal(searchModels(items,id)[0],model)
  assert.deepEqual(searchModels(items,'unknown flash'),[])
  assert.equal(searchModels(items,'  '),items)
})
test('撤销一轮按新增、修改和删除列出全部路径',()=>{
  const items=['删除','修改','新增'].map((status,i)=>({name:i+'.md',status}))
  assert.deepEqual(undo(items),{kind:'mixedUndo',summary:'将删除 1 个文件、还原 1 个文件、重建 1 个文件',danger:true,detail:'删除　2.md\n还原　1.md\n重建　0.md'})
  assert.equal(undo(items,true).kind,'mixedRestore')
  assert.equal(undo(items.slice(0,2)).danger,false)
  assert.equal(undo([items[2]]).kind,'undoDelete')
  assert.equal(undo([items[0]]).kind,'undoRecreate')
  assert.equal(undo([items[1]]).kind,'revertFiles')
})
test('关闭时逐份对照实际保存的草稿，附件始终提示',()=>{
  const drafts=new Map([['A',{text:'A',files:[{}]}],['B',{text:'B',files:[]}]])
  assert.equal(loss(drafts,k=>k),'1 个待发附件')
  assert.equal(loss(drafts,()=>null),'2 份未保存的文字草稿、1 个待发附件')
  drafts.get('A').files=[]
  assert.equal(loss(drafts,k=>k),'')
  assert.equal(loss(drafts,()=> 'B'),'1 份未保存的文字草稿')
})
test('历史附件组装保持原文和空行，不改变旧消息',()=>{
  for(const text of ['纯文字','问题\n\n附件 测试.csv\n名称,金额\r\n门店,123\n\n\n附件 a.txt\n第一行\n第二行\n','原文\n\n附件 无正文']){
    const {question,items}=split(text)
    assert.equal(join(question,items),text)
  }
  const {question,items}=split('问题\n\n附件 a.js\nlet x=1',layout('问题',[{name:'a.js',body:'let x=1'}]))
  assert.equal(question,'问题')
  assert.equal(join('新问题',items),'新问题\n\n附件 a.js\nlet x=1')
})
test('正文、代码块和附件中的同名段落都按本地边界还原',()=>{
  const raw='原问题\n\n附件 这只是正文\n下一行\n~~~\n\n附件 demo.txt\n示例\n~~~'
  const files=[{name:'一.txt',body:raw},{name:'二.csv',body:'🍎\n\n附件 图.png\n1,2\n'}]
  const text=join(raw,files),map=layout(raw,files)
  assert.deepEqual(split(raw,layout(raw,[])),{question:raw,items:[]})
  assert.deepEqual(split(text),{question:text,items:[]})
  assert.deepEqual(split(text,map),{question:raw,items:files})
  for(const bad of [{v:2},{question:-1},{files:[{name:'一.txt',length:Infinity}]},{images:[1]}])
    assert.deepEqual(split(text,{...map,...bad}),{question:text,items:[]})
})
test('只有模型和设置均允许的思考档位可用，保留关闭后重开的选项',()=>{
  const levels=['off','minimal','low','high','unknown']
  assert.deepEqual(effortLevels(null),[])
  assert.deepEqual(effortLevels({reasoning:false,levels}),[])
  assert.deepEqual(effortLevels({reasoning:true,levels,thinkingLevelMap:{low:null,high:null}}),['off'])
  assert.deepEqual(effortLevels({reasoning:true,levels,thinkingLevel:'off'}),['off','low','high'])
})
test('不可关闭思考时不提供关闭项，普通可切换模型保留关闭项',()=>{
  for(const data of [{thinkingLevelMap:{off:null}},{supportedLevels:['high']},{review:{mode:'fixed'}},
    {thinkingControl:'fixed'},{levels:['low','high']}]){
    assert.equal(canTurnOff(data),false)
    assert.deepEqual(effortLevels({...data,reasoning:true},['off','high']),['high'])
  }
  assert.equal(canTurnOff({supportedLevels:['off','high']}),true)
  assert.equal(canTurnOff({thinkingLevelMap:{off:'none'}}),true)
  assert.equal(canTurnOff({}),true)
})
test('附件记录绑定直接父条目和消息内容，重试保留记录，分支不残留孤立标记',()=>{
  const records=require('./attachment-record.cjs')
  const files=[{name:'内容.txt',body:'第一行\n\n附件 x\n尾行'}]
  const text=join('问题',files),map=layout('问题',files)
  const parent={type:'custom',customType:records.type,id:'m',data:records.prepare(text,[],map)}
  const entry={type:'message',id:'a',parentId:'m',message:{role:'user',timestamp:2,content:text}}
  assert.deepEqual(records.read(entry,parent),map)
  assert.equal(records.read(entry,{...parent,id:'fake'}),undefined)
  assert.equal(records.read({...entry,message:{...entry.message,content:text+'x'}},parent),undefined)
  const result=branch([{},parent,entry],{timestamp:2,role:'user',action:'retry'})
  assert.deepEqual(result.entries,[{}])
  assert.deepEqual(result.replay,{message:text,images:[],attachmentLayout:map})
  assert.throws(()=>records.prepare(text,[],{...map,question:12}))
})
test('回复重生成、图片移除和替换只在新分支生效',()=>{
  const image={type:'image',mimeType:'image/png',data:'YWJj'}
  const rows=[{}, {id:'a',type:'message',message:{role:'user',timestamp:1,content:[{type:'text',text:'问题\n\n附件 a.txt\n全文'},image]}},
    {id:'b',parentId:'a',type:'message',message:{role:'assistant',timestamp:2,content:[]}}]
  const op={action:'edit',timestamp:1,role:'user',text:'新问题'}
  assert.deepEqual(branch(rows,{...op,images:[]}).replay,{message:'新问题',images:[]})
  const other={...image,data:'ZGVm'}
  assert.deepEqual(branch(rows,{...op,images:[other]}).replay.images,[other])
  assert.deepEqual(branch(rows,{action:'retry',timestamp:2,role:'assistant'}).replay,{message:'问题\n\n附件 a.txt\n全文',images:[image]})
  assert.throws(()=>branch(rows,{...op,images:[{...image,mimeType:'text/html'}]}))
})
