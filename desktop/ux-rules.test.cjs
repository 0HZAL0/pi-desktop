const {test}=require('node:test'),assert=require('node:assert/strict')
const {sameContext,searchModels,undo,split,join,loss,layout,compose,orderedParts,effortLevels,canTurnOff}=require('./ux-rules.js')
const branch=require('./message-branch.cjs')
test('项目、模式和助手都参与草稿归属判定',()=>{
  const a={mode:1,folder:'A'}
  assert.ok(sameContext(a,{...a}))
  for(const different of [{mode:2},{folder:'B'},{assistantId:'new'}])assert.ok(!sameContext(a,{...a,...different}))
})
test('新增和批量获取模型按名称自然排序，同名按 ID，手动顺序和思考档位保留',()=>{
  const {orderedModels}=require('./ux-rules.js')
  const items=[{id:'m10',name:'Model 10'},{id:'model 3'}]
  items.push({id:'b',name:'model 2',defaultLevel:'high'},{id:'a',name:'Model 2'})
  const ordered=orderedModels(items)
  assert.deepEqual(ordered.map(m=>m.id),['a','b','model 3','m10'])
  assert.equal(ordered[1].defaultLevel,'high')
  assert.deepEqual(orderedModels(items,true).map(m=>m.id),['m10','model 3','b','a'])
  assert.equal(searchModels(ordered,'model 2')[0].id,'a')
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
test('关闭时只警告未恢复的文字和非重复附件，逐会话校验',()=>{
  const drafts=new Map([['A',{text:'A',files:[{}]}],['B',{text:'B',files:[{duplicate:true}]}]])
  const saved=new Map([['A','A'],['B','B']])
  const risk=()=>loss(drafts,(id,text)=>saved.get(id)===text)
  assert.equal(risk(),'1 个待发附件')
  saved.delete('B')
  assert.equal(risk(),'1 份未保存的文字草稿、1 个待发附件')
  drafts.get('A').files=[];saved.set('A','旧版本')
  assert.equal(risk(),'2 份未保存的文字草稿')
  drafts.get('B').text='';saved.set('A','A')
  assert.equal(risk(),'')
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
test('正文中引用按 UTF-16 记位，去除首尾空白后保留位置，异常位置回退到开头',()=>{
  const draft='  🍎和橙子  ',q=draft.trim()
  const items=[0,4,5,9].map((offset,i)=>({name:i+'.txt',body:'文件内容',offset}))
  const map=layout(q,items,draft),text=join(q,items)
  assert.deepEqual(split(text,map).items.map(t=>t.offset),[0,2,3,5])
  assert.deepEqual(split('正文'+text,layout('正文'+q,items,draft)).items.map(t=>t.offset),[0,4,5,7])
  map.files[0].offset=-1;map.files[1].offset=3000
  assert.deepEqual(split(text,map).items.map(t=>t.offset),[undefined,undefined,3,5])
})
test('混合附件只在本地保存顺序和文件大小，旧记录和无效顺序不丢附件',()=>{
  const file={name:'例子.txt',body:'原文',size:128}
  const images=[{name:'A.png',image:{}},{name:'B.png',image:{}}]
  const parts=[images[0],file,images[1]],map=layout('问题',parts)
  const text=join('问题',[file]),{items}=split(text,map)
  assert.equal(text,'问题\n\n附件 例子.txt\n原文')
  assert.deepEqual(orderedParts(items,images,map.order),parts)
  for(const order of [undefined,1,'','ifiX','fff','iif!','ffi','i7i'])
    assert.deepEqual(orderedParts(items,images,order),[file,...images])
})
test('模型只收到光标位置的文件路径，快照保留到当前分支并支持按需分页',()=>{
  const records=require('./attachment-record.cjs')
  const files=[
    {name:'A.txt',path:'C:\\项目 a\\A.txt',body:'甲🍎乙',size:12,offset:2},
    {name:'B.txt',path:'D:\\B.txt',body:'本地内容',offset:3}
  ]
  const extra={name:'会话目标.md',body:'继续任务'}
  const {message,attachmentLayout:map}=compose('比较和。',[...files,extra])
  assert.equal(message,'比较 @"C:\\项目 a\\A.txt" 和 @D:\\B.txt 。\n\n附件 会话目标.md\n继续任务')
  assert.deepEqual(split(message,map),{question:'比较和。',items:[...files,extra]})
  const parent={type:'custom',id:'a',customType:records.type,data:records.prepare(message,[],map)}
  const entry={type:'message',parentId:'a',id:'b',message:{role:'user',content:message}}
  const read=args=>records.lookup([parent,entry],args)
  const first=read({path:files[0].path,limit:2})
  assert.equal(first.details.nextOffset,1)
  assert.ok(first.content[0].text.endsWith('\n甲'))
  assert.ok(read({path:files[0].path,offset:1}).content[0].text.endsWith('\n🍎乙'))
  assert.throws(()=>read({path:'C:\\未选择.txt'}))
  assert.throws(()=>read({path:files[0].path,offset:-1}))
  assert.throws(()=>read({path:files[0].path,limit:17000}))
  assert.throws(()=>records.prepare(message.replace('B.txt','C.txt'),[],map))
  assert.equal(require('./titles.cjs').question(message,map),'比较和。')
  map.files[0].body='已篡改!'
  assert.throws(()=>read({path:files[0].path}))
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
test('纯路径引用保留光标位置和历史标记，混发时只有普通附件可按需读取',()=>{
  const records=require('./attachment-record.cjs')
  const link={name:'Pi Desktop.lnk',path:'D:\\桌面\\Pi Desktop.lnk',pathOnly:true,body:'',offset:2}
  const doc={name:'说明.txt',path:'D:\\说明.txt',body:'说明正文',offset:3}
  const turn=parts=>{
    const {message,attachmentLayout}=compose('检查和。',parts)
    const data=records.prepare(message,[],attachmentLayout)
    const parent={type:'custom',id:'p',customType:records.type,data}
    const entry={type:'message',id:'m',parentId:'p',message:{role:'user',content:message}}
    assert.deepEqual(split(message,records.read(entry,parent)).items,parts)
    return {message,data,entries:[parent,entry]}
  }
  assert.equal(records.hasPaths(turn([link]).data),false)
  const {message,data,entries}=turn([link,doc])
  assert.equal(message,'检查 @"D:\\桌面\\Pi Desktop.lnk" 和 @D:\\说明.txt 。')
  assert.equal(records.hasPaths(data),true)
  assert.throws(()=>records.lookup(entries,{path:link.path}),/仅提供了路径/)
  assert.match(records.lookup(entries,{path:doc.path}).content[0].text,/说明正文/)
  assert.throws(()=>turn([{...link,body:'不应保存'}]),/附件记录/)
  assert.throws(()=>turn([{...link,path:'pi-attachment:/fake'}]),/附件记录/)
})
test('缩图说明只能绑定原消息，混发文件仍可读取，重试和历史校验保留快照',()=>{
  const records=require('./attachment-record.cjs')
  const file={name:'表.txt',path:'D:\\表.txt',body:'本次内容',offset:1}
  const extra={name:'目标.md',body:'摘要'}
  const image={type:'image',mimeType:'image/png',data:'YQ=='}
  const {message,attachmentLayout:map}=compose('请阅读',[file,{name:'大图.png',image},extra])
  const pending=records.prepare(message,[image],map)
  const note='\n\n[Image: original 3000x1500, displayed at 2000x1000. Multiply coordinates by 1.50 to map to original image.]'
  const user=(text,images=[image])=>({role:'user',timestamp:1,content:[{type:'text',text},...images]})
  const normalized=user(message+note)
  const data=records.bind(normalized,pending)
  assert.notEqual(data.hash,pending.hash)
  const parent={type:'custom',id:'p',customType:records.type,data}
  const entry={type:'message',parentId:'p',id:'m',message:normalized}
  assert.deepEqual(split(message+note,records.read(entry,parent)),{question:'请阅读',items:[file,extra]})
  assert.match(records.lookup([parent,entry],{path:file.path}).content[0].text,/本次内容/)
  assert.deepEqual(branch([{},parent,entry],{role:'user',timestamp:1,action:'retry'}).replay.attachmentLayout,map)
  assert.equal(records.read({...entry,message:user(message)},parent),undefined)
  for(const m of [user(message+note+'x'),user('x'+message+note),user(message+note,[]),user(message+'\n\n其他内容')])
    assert.equal(records.hasPaths(records.bind(m,pending)),false)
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

test('引用来源只保留在校验过的本地附件记录，正文不包含会话标识、标题或版本',()=>{
  const record=require('./attachment-record.cjs')
  const source={id:require('node:crypto').randomUUID(),mode:1,title:'不应发送的标题'}
  const key='assistant:123:abc|v:2-234'
  const selected={name:'引用消息.txt',body:'原文',quote:{source,key},offset:0,private:true,file:{}}
  const {message,attachmentLayout}=compose('核对',[selected])
  for(const value of [source.title,source.id,key])assert.ok(!message.includes(value))
  assert.deepEqual(attachmentLayout.reuse,[false])
  const parent={type:'custom',id:'p',customType:record.type,data:record.prepare(message,[],attachmentLayout)}
  const entry={parentId:'p',message:{role:'user',content:message}}
  const saved=record.read(entry,JSON.parse(JSON.stringify(parent)))
  const item=split(message,saved).items[0]
  assert.deepEqual(item.quoteRef,{id:source.id,mode:1,key})
  assert.equal(item.body,'原文')
  assert.deepEqual(compose('后续',[item]).attachmentLayout.files[0].quoteRef,item.quoteRef)
  parent.data.map.files[0].quoteRef.mode=0
  assert.equal(record.read(entry,parent),undefined)
  assert.equal(split(message,attachmentLayout).items[0].quoteRef.mode,0)
  parent.data.map.files[0].quoteRef.key='invalid'
  assert.equal(split(message,attachmentLayout).items[0].quoteRef,undefined)
})
