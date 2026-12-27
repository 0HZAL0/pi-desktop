const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {manager,tick,summary}=require('./document-sources.cjs')
const {checked}=require('./memory.cjs')
const admin=require('./memory-admin.cjs')
function setup(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-local-docs-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const library={notes:[],knowledgeBases:[{id:'a'}]}
  const file=(name,text)=>fs.writeFileSync(path.join(dir,name+'.md'),text)
  file('a','第一版')
  let fail=false
  function save(){if(fail)throw Error('disk')}
  const run=manager({library,documents:async kind=>kind==='folder'?dir:[{path:path.join(dir,'a.md')}],save,checked,owner:()=>({id:'c'})})
  const execute=(op,args)=>run({id:'c',op,scope:'kb:a',...args})
  const preview=(action='folder')=>execute('sourcePreview',{action})
  const apply=(p,rows=p.changes.map(c=>c.id),includeNew=true)=>execute('sourceApply',{token:p.token,on:true,includeNew,rows})
  return {db:library,file,dir,execute,preview,apply,tick:()=>tick(library,save,checked),fail:()=>{fail=true}}
}
test('自动更新保存中间版本，来源缺失不删资料，恢复旧版后不自动覆盖',async t=>{
  const {db,file,dir,preview,apply,tick}=setup(t)
  await apply(await preview('file'))
  file('a','第二版');await tick()
  file('a','第三版');await tick()
  assert.deepEqual(db.notes[0].revisions.map(r=>r.body),['第二版','第一版'])
  db.notes[0]=admin.replace(db.notes[0],db.notes[0].revisions[1])
  await tick()
  assert.equal(db.notes[0].body,'第一版')
  assert.equal(summary(db)[0].pending,1)
  fs.unlinkSync(path.join(dir,'a.md'))
  await tick()
  assert.equal(db.notes[0].body,'第一版')
  assert.ok(summary(db)[0].issues)
})
test('目录仅自动纳入新文件，跳过未勾选项、重复正文及本地删除项',async t=>{
  const {db,file,preview,apply,tick}=setup(t)
  file('b','不勾选')
  const p=await preview()
  await apply(p,[p.changes.find(c=>c.preview==='第一版').id])
  file('c','新增');file('d','第一版');await tick()
  assert.deepEqual(db.notes.map(t=>t.body),['新增','第一版'])
  db.notes=db.notes.slice(1)
  await tick()
  assert.equal(db.notes.length,1)
})
test('先预览再解除授权禁止旧计划写回，保存失败回滚资料和授权',async t=>{
  const {db,file,preview,apply,execute,fail}=setup(t)
  await apply(await preview())
  const {id:key,stamp}=summary(db)[0]
  file('a','第二版')
  const p=await execute('sourcePreview',{key,stamp})
  await execute('sourceRemove',{key,stamp})
  await assert.rejects(apply(p),/变化/)
  fail()
  await assert.rejects(apply(await preview()),/disk/)
  assert.equal(db.notes[0].body,'第一版')
  assert.equal(summary(db).length,0)
})
test('引用仅定位实际送出的片段，编辑提问后来源不丢失',()=>{
  const doc={id:'a',title:'a',doc:true,on:true,body:'海'.repeat(900)}
  const rank=require('./knowledge.cjs').rank
  const ref=rank([doc],'海',100)[0].citation
  assert.equal(require('./document-links.cjs').open([doc],ref).length,96)
  assert.equal(rank([doc],'海',3)[0].citation,undefined)
  const rules=require('./ux-rules.js')
  const {message,attachmentLayout}=rules.compose('旧问题',[{name:'引用.txt',body:'海',citations:[ref]}])
  const result=rules.compose('新问题',rules.split(message,attachmentLayout).items)
  assert.deepEqual(result.attachmentLayout.files[0].citations,[ref])
})

test('无变化时保持预览，取消勾选后同版不自动覆盖，重新勾选后生效',async t=>{
  const {db,file,apply,preview,execute,tick}=setup(t)
  await apply(await preview())
  const before=[db.notes,db.documentSources]
  await tick()
  assert.equal(db.notes,before[0])
  assert.equal(db.documentSources,before[1])
  file('a','第二版')
  const check=()=>{
    const {id:key,stamp}=summary(db)[0]
    return execute('sourcePreview',{key,stamp})
  }
  await apply(await check(),[])
  await tick()
  assert.equal(db.notes[0].body,'第一版')
  await apply(await check())
  assert.equal(db.notes[0].body,'第二版')
  require('./document-sources.cjs').removeDocument(db,()=>{},db.notes[0].id)
  await tick()
  assert.equal(summary(db)[0].count,0)
  assert.equal(db.notes.length,0)
  assert.equal((await check()).changes.length,1)
})
test('备份锁在扫描期间启用，不写回自动更新',async t=>{
  const {db,file,apply,preview}=setup(t)
  await apply(await preview())
  file('a','第二版')
  let n=0
  await tick(db,()=>assert.fail('locked'),checked,()=>++n>=3)
  assert.equal(db.notes[0].body,'第一版')
})

test('统一引用先按文档去重，不让长文档和其他库的同正文占满结果',()=>{
  const docs=['a','b','c'].map((id,i)=>({id,title:id,on:true,doc:true,body:i?'相同正文':Array.from({length:80},(_,j)=>String(j).padStart(900,'海')).join('')}))
  assert.deepEqual(require('./knowledge.cjs').rank(docs,'',50000,true).map(t=>t.citation.key),['a','b','c'])
})
