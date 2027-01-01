const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {scan,scanAsync}=require('./checkpoint-scan.cjs')
const {changes}=require('./changes.cjs')

function fixture(t,scanProject){
  const data=fs.mkdtempSync(path.join(os.tmpdir(),'pi-scan-'))
  t.after(()=>fs.rmSync(data,{recursive:true,force:true}))
  const folder=path.join(data,'project')
  fs.mkdirSync(folder)
  const c={folder,mode:2,id:'scan'},events=[],m=changes({data,library:{},save(){},send:e=>events.push(e),scanProject,
    storage:{isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()}})
  m.setPolicy(c,'full',true)
  m.begin(c)
  const run=id=>m.authorize(c,{id,name:'bash',input:{command:'fixture'}})
  return {m,c,folder,events,run}
}

test('线程扫描保持二进制、敏感文件和硬链接排除规则，传回部分覆盖标志',async t=>{
  const {folder}=fixture(t)
  const write=(name,body)=>fs.writeFileSync(path.join(folder,name),body)
  write('valid.md','正文🥝')
  write('.env.local','never')
  write('binary.bin',Buffer.from([0xff,0xfe]))
  write('has-null.txt','a\0b')
  fs.mkdirSync(path.join(folder,'node_modules'))
  write('node_modules/vendor','excluded')
  write('link-source','ignored')
  fs.linkSync(path.join(folder,'link-source'),path.join(folder,'link'))
  const expected=scan(folder)
  let tick=false
  setImmediate(()=>{tick=true})
  const actual=await scanAsync(folder)
  assert.ok(tick)
  assert.deepEqual(actual,expected)
  assert.equal(actual.partial,true)
  assert.deepEqual([...actual.values()],['正文🥝'])
  await assert.rejects(scanAsync(path.join(folder,'missing')))
  assert.deepEqual(await scanAsync(folder),expected)
})

test('扫描期间取消、降权、切换目录或工作流授权失效均不能放行，完全访问也不例外',async t=>{
  for(const kind of ['cancel','denied','directory','turn','workflow']){
    const gate=Promise.withResolvers()
    const {m,c,folder,events}=fixture(t,()=>gate.promise)
    let allowed=true
    const result=m.authorize(c,{id:'write',name:'bash',input:{command:'fixture'}},false,false,false,()=>allowed)
    if(kind==='cancel')m.cancel()
    if(kind==='denied')m.setPolicy(c,'read')
    if(kind==='directory')c.folder=path.dirname(folder)
    if(kind==='turn')m.begin(c)
    if(kind==='workflow')allowed=false
    if(kind==='cancel')gate.reject(Error('offline'))
    else gate.resolve(new Map())
    await assert.rejects(result,/授权/)
    assert.equal(events.length,0)
    c.folder=folder
    assert.deepEqual(m.list(c),[])
  }
})

test('命令放行前已写入可恢复快照，下一工具等待后置扫描完成，结束时完成最后一次比对',async t=>{
  const gate=Promise.withResolvers()
  let count=0
  const {m,c,folder,run}=fixture(t,async root=>{
    if(++count===2)await gate.promise
    return scan(root)
  })
  const file=path.join(folder,'a')
  fs.writeFileSync(file,'前')
  await run('first')
  assert.ok(m.list(c)[0].unfinished)
  fs.writeFileSync(file,'中')
  const first=m.finish('first')
  assert.equal(m.finish('first'),first)
  const next=run('second')
  await new Promise(r=>setImmediate(r))
  assert.equal(count,2)
  gate.resolve()
  await first
  await next
  fs.writeFileSync(file,'后')
  await m.end()
  const [change]=m.list(c)
  assert.ok(!change.unfinished)
  assert.equal(m.view(c,change.id,0).before,'前')
  assert.equal(m.view(c,change.id,0).after,'后')
})

test('后置扫描失败保留原始快照、释放项目锁，后续同轮命令不能覆盖恢复记录',async t=>{
  let count=0
  const {m,c,folder,run}=fixture(t,async root=>{
    if(++count===2)throw Error('offline')
    return scan(root)
  })
  fs.writeFileSync(path.join(folder,'a'),'old')
  await run('first')
  fs.writeFileSync(path.join(folder,'a'),'new')
  await assert.rejects(m.finish('first'),/offline/)
  await assert.rejects(run('second'),/未完成/)
  await m.end()
  const [old]=m.list(c)
  assert.ok(old.unfinished)
  const [checked]=m.review(c,old.id)
  assert.equal(checked.files[0].status,'修改')
  m.begin(c)
  await run('third')
  await m.end()
})
