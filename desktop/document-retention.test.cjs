const test=require('node:test'),assert=require('node:assert/strict')
const path=require('node:path'),os=require('node:os'),fs=require('node:fs')
const {service,withinQuota}=require('./document-retention.cjs')
const {identity}=require('./document-links.cjs')
function fixture(t){
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'pi-retention-'))
  t.after(()=>fs.rmSync(data,{recursive:true,force:true}))
  const dir=path.join(data,'sessions','old')
  fs.mkdirSync(dir,{recursive:true})
  const file=path.join(dir,'branch.jsonl')
  const scope='kb:demo'
  const revisions=Array.from({length:8},(_,i)=>({title:'doc',body:String(8-i),at:i+1}))
  const doc={doc:true,id:'source',scope,title:'doc',body:'9',revisions}
  const db={knowledgeBases:[{id:'demo'}],notes:[doc]}
  const cite=()=>fs.writeFileSync(file,JSON.stringify({type:'custom',customType:require('./attachment-record.cjs').type,data:{map:{files:[{citations:[{key:doc.id,stamp:identity(revisions.at(-1))}]}]}}}))
  const api=service({db,data,locked:()=>false,save(){}})
  const run=(action,args)=>api.run({scope,action,...args})
  return {db,file,cite,api,run,scope,data}
}
test('默认全部保留，按数量清理保护被引用及保留版本，独立副本互不影响',async t=>{
  const {db,api,run,cite}=fixture(t)
  db.notes[0].revisions[6].keep=true
  db.notes.push({...structuredClone(db.notes[0]),id:'copy'})
  cite()
  await api.tick()
  assert.equal(db.notes[0].revisions.length,8)
  await run('policy',{expected:(await run('list')).expected,rule:'last5'})
  await api.tick()
  assert.deepEqual(db.notes[0].revisions.map(r=>r.body),['8','7','6','5','2','1'])
  assert.deepEqual(db.notes[1].revisions.map(r=>r.body),['8','7','6','5','2'])
  assert.equal(db.notes[0].number,9)
})
test('确认时重新核对引用，不能清理新增引用或无法检查的会话',async t=>{
  const {run,file,cite,db}=fixture(t)
  const {rows,expected}=await run('list')
  cite()
  await assert.rejects(run('clean',{expected,selected:[rows.at(-1).tag]}),/引用/)
  fs.writeFileSync(file,'{')
  await assert.rejects(run('clean',{expected,selected:[rows[1].tag]}),/暂停/)
  assert.equal(db.notes[0].revisions.length,8)
})
test('容量限制允许缩减，保存失败回滚，重复标识拒绝清理',async t=>{
  const {db,scope,data,run}=fixture(t)
  db.documentQuota=1
  assert.throws(()=>withinQuota(db,[...db.notes,{doc:true,body:'新资料'}]),/容量/)
  assert.deepEqual(withinQuota(db,[]),[])
  const api=service({db,data,locked:()=>false,save(){throw Error('disk')}})
  const {rows,expected}=await run('list')
  await assert.rejects(api.run({scope,action:'clean',expected,selected:[rows[0].tag]}),/disk/)
  assert.equal(db.notes[0].revisions.length,8)
  db.notes.push(db.notes[0])
  await assert.rejects(run('list'),/标识重复/)
})

test('超限先模拟授权清理，无法容纳时不删除任何版本',async t=>{
  const {db,api,run}=fixture(t)
  db.notes[0].revisions.forEach(r=>r.body+='文'.repeat(100))
  await run('policy',{expected:(await run('list')).expected,rule:'last5'})
  db.documentQuota=require('./document-retention.cjs').usage(db)
  const commit=notes=>{db.notes=notes}
  const before=db.notes
  await assert.rejects(api.admit([...before,{doc:true,id:'huge',body:'x'.repeat(10000)}],commit),/仍超出/)
  assert.equal(db.notes,before)
  await api.admit([...before,{doc:true,id:'small',body:'x'}],commit)
  assert.equal(db.notes.length,2)
  assert.equal(db.notes[0].revisions.length,4)
})

test('未超限也不能在会话切换后或备份事务内写入',t=>{
  const {db,data,api}=fixture(t)
  const commit=()=>assert.fail('unexpected commit')
  assert.throws(()=>api.admit(db.notes,commit,()=>false),/状态已变化/)
  const locked=service({db,data,save:commit,locked:()=>true})
  assert.throws(()=>locked.admit(db.notes,commit),/状态已变化/)
})
