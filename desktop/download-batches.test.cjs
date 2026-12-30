const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {unzipSync}=require('fflate')
const {plan,store,batches}=require('./browser/download-batches.cjs')
const origin='https://example.test'
const urls=['/a.txt','/b.md'].map(s=>origin+s)
function setup(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-batch-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const tab={id:'t',space:'one',view:{webContents:{isDestroyed:()=>false,getURL:()=>origin}},session:{
    fetch:async url=>new Response('contents '+url)
  }}
  let notify,completed
  const files=require('./browser/files.cjs').registry(null,[],new Map())
  const policy={data:{},check(){}}
  const manager=batches({files,policy,enabled:()=>true,directory:()=>dir,
    choose:async()=>path.join(dir,'test.zip'),notify:(...args)=>notify(args)})
  const run=(op,extra={},owner='one')=>manager.ui(owner,tab,{op:'batch-'+op,owner,...extra},'model')
  function begin(after='notice'){
    completed=new Promise(resolve=>notify=resolve)
    return run('start',{links:urls,origin,after,model:'model'})
  }
  return {tab,files,policy,dir,manager,run,begin,done:()=>completed}
}
test('下载清单拒绝跨站、重复、路径混淆、可执行文件及非文本自动分析',()=>{
  for(const link of ['https://other.test/file.txt',origin+'/..%2Ffile.md',origin+'/a.exe',origin+'/x.pdf',origin+'/a%00a.txt'])
    assert.throws(()=>plan(origin,[link],'analyze'))
  assert.throws(()=>plan(origin,[urls[0],urls[0]+'#other'],'notice'))
  assert.throws(()=>plan(origin,Array(17).fill(urls[0]),'notice'))
})
test('批量文件只对授权任务可见，按原始内容验证，选择 ZIP 不覆盖',async t=>{
  const {run,begin,done,files,dir,manager}=setup(t)
  fs.writeFileSync(path.join(dir,'a.txt'),'existing')
  const job=await begin('analyze')
  await done()
  const [item]=await run('list'),ids=item.rows.map(r=>r.id)
  assert.equal(item.rows[0].name,'a (1).txt')
  assert.deepEqual(files.list('one'),[])
  assert.deepEqual(await run('list',{},'two'),[])
  await assert.rejects(run('files',{job,ids},'two'),/找不到/)
  assert.throws(()=>manager.consume('one',job,'wrong'),/模型/)
  assert.equal(JSON.parse(manager.consume('one',job,'model')).length,2)
  assert.throws(()=>manager.consume('one',job,'model'),/授权/)
  await run('zip',{job,ids})
  const zip=path.join(dir,'test.zip')
  assert.equal(Object.keys(unzipSync(fs.readFileSync(zip))).length,2)
  fs.writeFileSync(zip,'other export')
  await assert.rejects(run('zip',{job,ids}),{code:'EEXIST'})
  assert.equal(fs.readFileSync(zip,'utf8'),'other export')
  fs.writeFileSync(path.join(dir,'b.md'),'changed')
  await assert.rejects(run('files',{job,ids}),/变化/)
  manager.forget('one')
  assert.deepEqual(await run('list'),[])
})
test('失败降级为通知，重试不重下成功项，取消后无自动授权',async t=>{
  const {tab,policy,begin,done,run,manager}=setup(t)
  policy.check=(tab,kind,url)=>{if(url===urls[1])throw Error('拒绝')}
  const job=await begin('analyze')
  await done()
  assert.equal((await run('list'))[0].after,'notice')
  const fetched=[]
  policy.check=()=>{}
  tab.session.fetch=async url=>{fetched.push(url);return new Response('ok')}
  await run('retry',{job})
  for(let i=0;i<100&&(await run('list'))[0].running;i++)await new Promise(r=>setTimeout(r,10))
  assert.deepEqual(fetched,[urls[1]])
  assert.throws(()=>manager.consume('one',job,'model'),/授权/)
  const next=await begin('draft')
  await run('cancel',{job:next})
  await done()
  assert.equal((await run('list'))[0].after,'notice')
})
test('同步磁盘失败时移除临时文件，目标文件不出现',async t=>{
  const {dir}=setup(t)
  const open=fs.promises.open
  t.mock.method(fs.promises,'open',async(...args)=>{
    const fd=await open(...args)
    fd.sync=async()=>{throw Error('磁盘已满')}
    return fd
  })
  await assert.rejects(store(dir,'a.txt',Buffer.from('test')),/磁盘已满/)
  assert.deepEqual(fs.readdirSync(dir),[])
})
