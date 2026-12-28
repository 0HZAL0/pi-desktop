const test=require('node:test'),assert=require('node:assert/strict')
const {memory,recall}=require('./memory.cjs')
function setup(){
  const library={notes:[]},chat={id:'chat',mode:0,folder:'root'}
  let content='第一版'
  const api=memory({library,root:'root',owner:()=>chat,persist:(k,v)=>{library[k]=v},
    documents:async()=>[{name:'text.md',bytes:Buffer.from(content)}]})
  const run=(op,arg={})=>api({op,id:chat.id,scope:'global',...arg})
  return {run,library,chat,replace:async(key,value)=>{content=value;await run('replace',{key})}}
}
test('管理目录搜索全范围，调用仍按原范围；批量操作拒绝陈旧选择，删除与恢复不丢标签',async()=>{
  const {run,library,chat}=setup()
  await run('add',{title:'通用',body:'总是简洁'})
  library.notes.push({id:'study',scope:'mode:1',body:'外部记忆',title:'查阅',on:true,recall:'always'})
  await run('attachment',{title:'文件',body:'文档'})
  const rows=await run('catalog')
  assert.equal(rows.length,2)
  assert.equal((await run('get')).items.length,2)
  assert.ok(!recall(library,chat,'root','外部记忆').includes('外部记忆'))
  await run('batch',{rows,action:'tag',values:['工作','工作','格式']})
  await assert.rejects(run('batch',{rows,action:'trash'}),/变化/)
  await run('batch',{rows:await run('catalog'),action:'trash'})
  assert.equal((await run('get')).items.length,1)
  await run('batch',{rows:await run('catalog'),action:'restore'})
  assert.deepEqual(library.notes.find(t=>t.id==='study').tags,['工作','格式'])
  const current=await run('catalog')
  await run('manageEdit',{key:'study',stamp:current[1].version,title:'标题',body:'新版'})
  await assert.rejects(run('batch',{rows:current,action:'disable'}),/变化/)
  assert.ok(library.notes.every(t=>t.on))
  assert.equal(await run('view',{key:'study'}),undefined)
  await run('batch',{rows:await run('catalog'),action:'trash'})
  await run('batch',{rows:await run('catalog'),action:'purge'})
  assert.equal(library.notes.length,1)
  assert.equal(library.notes[0].doc,true)
})
test('文档更新保留中间版本和分段，恢复新增版本，预览过期时拒绝覆盖',async()=>{
  const {library,run,replace}=setup()
  await run('file')
  const key=library.notes[0].id
  await replace(key,'第二版')
  await replace(key,'第三版')
  const op=(action,args)=>run('documentVersions',{action,key,...args})
  const {stamp,rows}=await op('list')
  assert.equal(rows.length,3)
  const diff=await op('diff',{stamp,left:2,right:1})
  assert.equal(diff.find(t=>t.added).value,'第二版')
  await op('restore',{stamp,left:2})
  assert.equal(library.notes[0].sections[0][1],'第一版')
  const now=await op('list')
  assert.equal(now.rows.length,4)
  assert.equal(await op('view',{stamp:now.stamp,left:1}),'第三版')
  await assert.rejects(op('restore',{stamp,left:1}),/已更新/)
  await assert.rejects(replace(key,'第一版'),/相同内容/)
  assert.equal((await op('list')).rows.length,4)
})

test('记忆合并与替换保留原消息回执，后来的版本不能从旧回执撤销',async()=>{
  const {run}=setup()
  const note={title:'对话偏好',body:'用简体中文回答',source:'first'}
  const key=await run('add',note)
  assert.equal((await run('inspect',{...note,body:'请使用简体中文回复。'})).duplicate,true)
  const next={...note,source:'second',body:'用英文回答'}
  const {stamp}=await run('inspect',next)
  await run('reconcile',{...next,key,stamp,action:'replace'})
  const [now,old]=await run('receipts')
  assert.equal(old.latest,false)
  assert.equal(old.body,note.body)
  assert.equal(now.change,'replace')
  await assert.rejects(run('undo',{key,body:next.body,source:note.source,stamp:now.stamp}),/更改/)
  await run('undo',now)
  assert.equal(await run('view',{key}),note.body)
  assert.equal((await run('receipts')).length,1)
  await run('manageEdit',{key,stamp:(await run('catalog'))[0].version,title:'新名称',body:'请简略'})
  await assert.rejects(run('undo',{key,body:'请简略'}),/更改/)
})
test('过期文档不能删除或关闭，旧记录缺日期时返回未知',async()=>{
  const {run,replace,library}=setup()
  await run('file')
  const {id:key,stamp}= (await run('get')).items[0]
  assert.ok(library.notes[0].updatedAt)
  await replace(key,'更新')
  for(const op of ['remove','toggle'])await assert.rejects(run(op,{key,stamp}),/变化/)
  delete library.notes[0].updatedAt
  assert.equal((await run('documentVersions',{action:'list',key})).rows[0].at,0)
})
test('当前助手的明确偏好优先于模式和全局，其他范围原记录保持完整',()=>{
  const {library,chat}=setup()
  library.notes=['global','mode:0','assistant:'].map((scope,i)=>({scope,on:true,recall:'always',body:['回复简短','回复详细','回答简洁'][i]}))
  const value=recall(library,chat,'root','你好')
  assert.match(value,/回答简洁/)
  assert.doesNotMatch(value,/回复简短|回复详细/)
  assert.equal(library.notes.length,3)
})

test('低层智能偏好覆盖高层必带偏好后不会双双消失',()=>{
  const {library,chat}=setup()
  library.notes=[{scope:'global',on:true,recall:'always',body:'请用英文回答'},{scope:'assistant:',on:true,recall:'smart',body:'请用简体中文回答'}]
  const result=recall(library,chat,'root','明天北京天气')
  assert.match(result,/简体中文/)
  assert.doesNotMatch(result,/英文回答/)
})
test('会话记忆仅列出当前作用域已启用项，引用前重查版本和开关',async()=>{
  const {run,library,chat}=setup()
  const item={title:'偏好',body:'靠窗',on:true,scope:'mode:0'}
  library.notes=[{...item,id:'a'},{...item,id:'b',on:false},{...item,id:'c',doc:true},{...item,id:'d',scope:'mode:2'}]
  const rows=await run('applicable')
  assert.deepEqual(rows.map(t=>t.key),['a'])
  const args={key:rows[0].key,stamp:rows[0].stamp}
  assert.equal(await run('quoteNote',args),'靠窗')
  chat.mode=1;await assert.rejects(run('quoteNote',args))
  chat.mode=0;library.notes[0].body='过道';await assert.rejects(run('quoteNote',args))
  library.notes[0].on=false;assert.deepEqual(await run('applicable'),[])
})
test('智能调用对简短追问使用最近用户问题，忽略附件、工具和助手回复',()=>{
  const {library,chat}=setup()
  const {join,layout}=require('./ux-rules.js')
  library.notes=['咖啡','蜂蜜'].map(title=>({title,body:title+'偏好',on:true,scope:'global',recall:'smart'}))
  const parts=[{name:'food.txt',body:'蜂蜜'}]
  const branch=()=>[{role:'user',content:join('咖啡',parts),attachmentLayout:layout('咖啡',parts)},
    {role:'assistant',content:'蜂蜜'},{role:'toolResult',content:'蜂蜜'}]
  const result=recall(library,chat,'root','继续',branch)
  assert.match(result,/咖啡偏好/)
  assert.doesNotMatch(result,/蜂蜜/)
  assert.equal(recall(library,chat,'root','天气',branch),'')
})
test('网页快照只允许确认后入库，拒绝路径和空选区，重复正文跳过',async()=>{
  const {run,library}=setup()
  const options={preview:true,title:'示例',source:'https://example.org',body:'正文'.repeat(400)}
  for(const patch of [{preview:false},{body:' '},{source:'https://example.org/?secret=1'},{body:'a'.repeat(24001)}])
    await assert.rejects(run('webSnapshot',{...options,...patch}))
  const draft=await run('webSnapshot',options)
  assert.equal(library.notes.length,0)
  assert.equal(draft.items[0].body,options.body)
  await run('applyImport',{token:draft.token,rows:draft.items})
  assert.equal(library.notes[0].title,'示例 · https://example.org')
  assert.equal((await run('webSnapshot',options)).items[0].duplicate,true)
})
test('导入前不写入，同名可替换，重复自动跳过，过期预览不能写入',async()=>{
  const {run,library,replace}=setup()
  const draft=await run('file',{preview:true})
  assert.equal(library.notes.length,0)
  await run('applyImport',{token:draft.token,rows:draft.items})
  assert.equal((await run('file',{preview:true})).items[0].duplicate,true)
  const key=library.notes[0].id
  await replace(key,'第二版')
  const newRun=memory({library,owner:()=>({id:'chat',mode:0,folder:'root'}),root:'root',persist:(k,v)=>{library[k]=v},documents:async()=>[{name:'text.md',bytes:Buffer.from('第三版')}]})
  const arg={id:'chat',scope:'global'}
  const preview=await newRun({...arg,op:'file',preview:true})
  const next={...arg,op:'applyImport',rows:[{id:preview.items[0].id,replace:key}],token:preview.token}
  await run('toggle',{key})
  await assert.rejects(newRun(next),/预览已变化/)
  const retry=await newRun({...arg,op:'file',preview:true})
  await newRun({...next,token:retry.token,rows:[{id:retry.items[0].id,replace:key}]})
  assert.equal(library.notes[0].body,'第三版')
  assert.equal(library.notes[0].revisions.length,2)
  assert.equal(library.notes[0].on,false)
})

test('批量预览跳过空白项，同批重复正文不消耗剩余额度',async()=>{
  const row={name:'项目.md',bytes:Buffer.from('内容'.repeat(100000))}
  const run=memory({library:{},owner:()=>({id:'chat',mode:0}),root:'root',documents:async()=>[
    ...Array(21).fill(row),{name:'空白.txt',bytes:Buffer.from('  ')},{name:'另一份.md',bytes:Buffer.from('正文')}]})
  const data=await run({id:'chat',op:'file',scope:'global',preview:true})
  assert.equal(data.skipped.length,1)
  assert.equal(data.items.filter(t=>t.duplicate).length,20)
  assert.equal(data.items.at(-1).duplicate,false)
  assert.equal(data.items.at(-1).title,'另一份.md')
})
