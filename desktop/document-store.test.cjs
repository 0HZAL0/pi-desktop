const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {create,hydrate,size}=require('./document-store.cjs')
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-store-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const index=path.join(dir,'index.json')
  const body='重复内容'.repeat(2000),sections=[['段落',body]]
  const db={notes:['A','B'].map(id=>({id,scope:'kb:'+id,doc:true,body,sections,revisions:[{body,sections}]}))}
  let fail=false
  const store=create(db,index,text=>{if(fail)throw Error('disk');fs.writeFileSync(index,text)})
  const load=()=>JSON.parse(fs.readFileSync(index))
  return {dir,index,db,store,load,fail:value=>fail=value}
}
test('deduplicate across independent documents, restore nested versions and migrate both ways',t=>{
  const {dir,db,store,load}=fixture(t)
  assert.ok(size(db.notes)<Buffer.byteLength(JSON.stringify(db.notes))/2)
  store.migrate('')
  assert.equal(Object.keys(load().documentStore.pool).length,1)
  const folder=store.migrate(dir)
  assert.ok(store.report().fileBytes)
  assert.ok(!JSON.stringify(load()).includes('重复内容'))
  const copy=load()
  hydrate(copy)
  assert.deepEqual(copy.notes,db.notes)
  copy.notes[0].sections[0][1]='edit'
  assert.notEqual(copy.notes[1].sections[0][1],'edit')
  db.notes[0].body='新版'
  store.save()
  assert.equal(fs.readdirSync(folder).length,1)
  store.migrate('')
  const inline=load()
  hydrate(inline)
  assert.deepEqual(inline.notes,db.notes)
  store.restoreInline()
  assert.equal(load().documentStore,undefined)
  assert.deepEqual(load().notes,db.notes)
  assert.equal(fs.readdirSync(folder).length,1)
})
test('failed migration leaves index and in-memory settings intact, damage fails closed',t=>{
  const {dir,db,store,load,fail}=fixture(t)
  store.save();const old=load()
  fail(true)
  assert.throws(()=>store.migrate(dir),/disk/)
  assert.deepEqual(load(),old)
  assert.equal(db.documentStore,undefined)
  assert.deepEqual(fs.readdirSync(dir),['index.json'])
  fail(false)
  const folder=store.migrate(dir),saved=load()
  fs.writeFileSync(path.join(folder,saved.documentStore.name),'damaged')
  assert.throws(()=>hydrate(load()),/完整性检查失败/)
  assert.throws(()=>store.save(),/完整性检查失败/)
  assert.deepEqual(load(),saved)
})

test('知识库临时离线不阻止非文档保存，不把正文写回主索引',t=>{
  const {dir,db,store,load}=fixture(t)
  const folder=store.migrate(dir),other=path.join(dir,'offline')
  fs.renameSync(folder,other)
  db.retention=7
  store.save(true)
  const saved=load()
  assert.equal(saved.retention,7)
  assert.equal(saved.notes[0].body,undefined)
  db.notes[0].body='新版本'
  assert.throws(()=>store.save(true))
  fs.renameSync(other,folder)
  hydrate(saved)
  assert.equal(saved.notes[0].body,'重复内容'.repeat(2000))
})
