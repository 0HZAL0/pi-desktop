const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {manager,tick,summary}=require('./document-sources.cjs')
const {checked}=require('./memory.cjs')
const admin=require('./memory-admin.cjs')
test('公开网页限制目标，过滤页面脚本与表单，只允许有效的文本',()=>{
  const {normalize,pin,extract}=require('./public-document.cjs')
  for(const raw of ['http://example.com','https://example.com/?token=1','https://127.1','https://user@example.com','https://a.local','https://[::1]/','https://example.com:444'])
    assert.throws(()=>normalize(raw))
  for(const address of ['127.0.0.1','10.0.0.1','169.254.169.254','192.168.1.2','100.64.1.2','::1','224.0.0.1'])
    assert.throws(()=>pin(['8.8.8.8',address]))
  assert.equal(pin(['8.8.8.8']),'8.8.8.8')
  assert.equal(extract('text/html',Buffer.from('<head><title>私有</title></head><p>公开内容</p><script>alert(1)</script><form>隐私</form>')),'公开内容')
  assert.throws(()=>extract('image/png',Buffer.from('x')))
})
test('读取网页固定已验证地址，授权失效时不打开连接，拒绝重定向和超大响应',async t=>{
  const web=require('./public-document.cjs')
  const {PassThrough}=require('node:stream')
  const {EventEmitter}=require('node:events')
  let status=200,body='示例'
  t.mock.method(require('node:dns/promises').Resolver.prototype,'resolve4',async()=>['8.8.8.8'])
  const get=t.mock.method(require('node:https'),'get',(url,opts,callback)=>{
    assert.equal(url.hostname,'example.org')
    assert.equal(opts.agent,false)
    opts.lookup(url.hostname,{},(err,ip,family)=>assert.deepEqual([err,ip,family],[null,'8.8.8.8',4]))
    const req=new EventEmitter()
    queueMicrotask(()=>{
      const res=new PassThrough()
      res.statusCode=status;res.headers={'content-type':'text/plain'}
      callback(res)
      res.end(body)
      req.emit('close')
    })
    return req
  })
  const url='https://example.org/'
  await assert.rejects(web.read(url,()=>false),/授权/)
  assert.equal(get.mock.calls.length,0)
  assert.equal(await web.read(url),body)
  status=302;await assert.rejects(web.read(url),/重定向/)
  status=200;body='x'.repeat(2097153)
  await assert.rejects(web.read(url),/2 MB/)
})
test('公开网页默认一次性，可另行关联及停止检查，读取失败保留原文',async t=>{
  const web=require('./public-document.cjs')
  let text='甲',calls=0
  t.mock.method(web,'read',async()=>{calls++;if(!text)throw Error('失败');return text})
  const {db,execute,tick}=setup(t)
  const preview=()=>execute('sourcePreview',{action:'web',url:'https://example.org/article'})
  const apply=(p,link,on)=>execute('sourceApply',{token:p.token,rows:p.changes.map(c=>c.id),link,on})
  await apply(await preview())
  assert.equal(summary(db).length,0)
  assert.equal(db.notes.length,1)
  await apply(await preview(),true,false)
  assert.equal(db.notes.length,1)
  text='乙'
  await tick()
  assert.equal(calls,2)
  const current=summary(db)[0]
  await apply(await execute('sourcePreview',{key:current.id,stamp:current.stamp}),true,true)
  assert.equal(db.notes[0].body,'乙')
  text='丙';await tick()
  assert.equal(db.notes[0].body,'丙')
  text='';await tick()
  assert.equal(db.notes[0].body,'丙')
  const after=summary(db)[0]
  await execute('sourceStop',{key:after.id,stamp:after.stamp})
  text='丁';await tick()
  assert.equal(calls,5)
  assert.equal(db.notes[0].body,'丙')
})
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
