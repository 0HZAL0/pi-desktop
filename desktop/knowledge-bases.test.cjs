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
