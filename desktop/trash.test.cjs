const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {randomUUID}=require('node:crypto')
const createTrash=require('./trash.cjs')
const day=86400000

function fixture(t){
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'pi-trash-test-'))
  t.after(()=>fs.rmSync(data,{recursive:true,force:true}))
  const root=path.join(data,'default'),folder=path.join(data,'project')
  fs.mkdirSync(folder)
  const source=path.join(folder,'project.txt')
  fs.writeFileSync(source,'original')
  const chats=[folder,folder,root].map(folder=>({folder,id:randomUUID()}))
  const files=chats.map(c=>{
    const dir=path.join(data,'sessions',c.id)
    fs.mkdirSync(dir,{recursive:true})
    const file=path.join(dir,'history.jsonl')
    fs.writeFileSync(file,'{}')
    return file
  })
  const library={folders:[root,folder],chats,lastWorkspace:{folder,mode:2}}
  const index=path.join(data,'library.json')
  const store=lib=>createTrash({data,root,library:lib,save:()=>fs.writeFileSync(index,JSON.stringify(lib))})
  return {library,folder,source,files,chats,trash:store(library),restart:()=>store(JSON.parse(fs.readFileSync(index)))}
}
for(const days of [1,7,30]){
  test('project expiration after '+days+' days across restart',t=>{
    const {trash,library,folder,source,files,restart}=fixture(t)
    trash.retention(days)
    trash.remove({kind:'project',key:folder})
    assert.equal(library.chats.length,1)
    const cutoff=library.trash[0].deletedAt+days*day
    const next=restart()
    assert.equal(next.expire(cutoff-1),false)
    assert.ok(files.every(f=>fs.existsSync(f)))
    assert.equal(next.expire(cutoff),true)
    assert.deepEqual(files.map(f=>fs.existsSync(f)),[false,false,true])
    assert.equal(fs.readFileSync(source,'utf8'),'original')
    assert.equal(restart().expire(cutoff),false)
  })
}
test('scheduled cleanup only expires the configured mode in a shared project',t=>{
  const {trash,library,chats,files,folder,restart}=fixture(t)
  chats[0].mode=1
  chats[1].mode=2
  trash.remove({kind:'project',key:folder},1)
  trash.retention(1,1)
  const next=restart()
  assert.equal(next.period(2),0)
  assert.ok(next.expire(library.trash[0].deletedAt+day))
  assert.equal(next.list(2)[0].chats[0].id,chats[1].id)
  assert.deepEqual(files.map(f=>fs.existsSync(f)),[false,true,true])
})
test('mixed project trash keeps other modes intact on restore and purge',t=>{
  const {trash,library,chats,files,folder}=fixture(t)
  chats[0].mode=1
  chats[1].mode=2
  trash.remove({kind:'project',key:folder})
  const id=library.trash[0].id
  assert.deepEqual(trash.list(0),[])
  assert.deepEqual(trash.list(1)[0].chats,[chats[0]])
  assert.equal(trash.purge([id],0),false)
  trash.restore(id,1)
  assert.deepEqual(trash.list(2)[0].chats,[chats[1]])
  trash.purge([id],2)
  assert.deepEqual(files.map(f=>fs.existsSync(f)),[true,false,true])
})
test('disabled retention, independent restore and permanent deletion',t=>{
  const {trash,library,chats,files,folder,source}=fixture(t)
  assert.throws(()=>trash.retention(2))
  trash.remove({kind:'chat',key:chats[0].id})
  const single=library.trash[0].id
  trash.remove({kind:'project',key:folder})
  assert.equal(trash.expire(Date.now()+365*day),false)
  trash.restore(library.trash[0].id)
  assert.deepEqual(library.chats,chats.slice(1))
  assert.ok(library.folders.includes(folder))
  trash.purge([single])
  assert.deepEqual(files.map(f=>fs.existsSync(f)),[false,true,true])
  assert.equal(fs.readFileSync(source,'utf8'),'original')
})
