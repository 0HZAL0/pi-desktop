const test=require('node:test'),assert=require('node:assert/strict')
const {organize}=require('./chat-organizer.cjs')
function setup(){
  const db={chats:[{id:'x'},{id:'y',mode:0},{id:'x',mode:1}],trash:[]}
  const run=(action,options={},save=()=>{},blocked=()=>false)=>organize(db,0,{
    action,expected:JSON.stringify(db.chatGroups?.[0]||[]),ids:['x','y'],archived:false,...options
  },save,blocked)
  return {db,run}
}
test('批量归档拒绝忙碌会话，保存失败回滚，旧会话按聊天模式处理',()=>{
  const {db,run}=setup(),before=structuredClone(db)
  assert.throws(()=>run('archive',{},()=>{},id=>id==='y'))
  assert.throws(()=>run('archive',{},()=>{throw Error('disk')}))
  assert.deepEqual(db,before)
  run('tag',{values:['规划','规划']})
  assert.deepEqual(db.chats.map(c=>c.tags),[['规划'],['规划'],undefined])
  run('trash')
  assert.deepEqual(db.chats,[before.chats[2]])
  assert.equal(db.trash.length,2)
})
test('解散分组保留标签，清除回收站关联，拒绝陈旧排序和重复标识',()=>{
  const {db,run}=setup()
  run('create',{name:'工作'})
  const group=db.chatGroups[0][0].id
  assert.throws(()=>run('fold',{group,expected:'[]'}))
  run('group',{group})
  run('tag',{values:['周报']})
  run('trash',{ids:['x']})
  run('dissolve',{group})
  assert.equal(db.trash[0].chats[0].chatGroup,undefined)
  assert.equal(db.chats[0].chatGroup,undefined)
  assert.deepEqual(db.chats[0].tags,['周报'])
  db.chats.push({id:'y',mode:0})
  assert.throws(()=>run('trash'))
})
