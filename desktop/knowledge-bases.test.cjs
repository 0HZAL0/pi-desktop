const test=require('node:test'),assert=require('node:assert/strict')
const {studio}=require('./studio.cjs')
const {retrieve}=require('./knowledge-bases.cjs')
test('共享知识库多模式关联、会话例外、独立副本与记忆隔离',async()=>{
  const library={},a={id:'a',mode:0},b={id:'b',mode:1,folder:'project'}
  let owner=a
  const api=studio({library,owner:()=>owner,root:'root',save(){},test:true})
  const run=(op,arg)=>api.memory({id:owner.id,op,...arg})
  await run('baseCreate',{title:'路线'})
  const [base]=(await run('get')).bases,key=base.id
  await run('attachment',{scope:base.scope,title:'记录',body:'海拔变化 35 米'})
  await assert.rejects(run('add',{scope:base.scope,title:'记忆',body:'我的偏好'}))
  owner=b
  assert.equal(retrieve(library,b,'root','海拔'),'')
  await run('baseLink',{key,scope:'mode:1',on:true})
  assert.match(retrieve(library,b,'root','海拔'),/海拔变化/)
  await run('baseUse',{key,on:false})
  assert.equal(retrieve(library,b,'root','海拔'),'')
  assert.match(retrieve(library,{...b,id:'c',knowledgeOverride:undefined},'root','海拔'),/海拔变化/)
  assert.match(retrieve(library,a,'root','海拔'),/海拔变化/)
  await run('baseReset')
  await run('baseCopy',{key,title:'路线副本'})
  const copy=(await run('get')).bases.find(x=>x.id!==key)
  assert.equal(copy.count,1)
  await run('baseDelete',{key})
  assert.equal(retrieve(library,a,'root','海拔'),'')
  assert.match(retrieve(library,b,'root','海拔'),/路线副本/)
  assert.throws(()=>retrieve(library,b,'root','海拔',[key]),/停用/)
})

test('文档限定同时约束预览和发送，选中资料失效时禁止扩大检索',async()=>{
  const library={},chat={id:'a',mode:0}
  const api=studio({library,owner:()=>chat,root:'root',save(){},test:true})
  const run=(op,arg)=>api.memory({id:chat.id,op,...arg})
  await run('baseCreate',{title:'地理'})
  const [base]=(await run('get')).bases
  for(const title of ['甲峰','乙峰'])await run('attachment',{scope:base.scope,title,body:title+' 海拔高度'})
  const docs=(await run('get')).items.filter(t=>t.doc)
  const ids=[docs.find(t=>t.title==='甲峰').id]
  const hits=await run('rank',{q:'海拔',baseIds:[base.id],documentIds:ids})
  assert.match(JSON.stringify(hits),/甲峰/)
  assert.doesNotMatch(JSON.stringify(hits),/乙峰/)
  const query=()=>retrieve(library,chat,'root','海拔',[base.id],[],ids)
  assert.match(query(),/甲峰/)
  assert.doesNotMatch(query(),/乙峰/)
  ids.push('missing')
  assert.throws(query,/文档已变更/)
})
