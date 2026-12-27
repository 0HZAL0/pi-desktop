const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {randomUUID}=require('node:crypto')
const {preview,apply}=require('./work-sync.cjs')
function fixture(t){
  const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'pi-work-sync-')))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const a={assistants:[{id:randomUUID(),name:'甲',text:'secret-local-only'}],
    workflows:[{id:randomUUID(),budget:0,currency:'CNY',enabled:true,name:'task',steps:[{mode:2,folder:dir,model:{id:'m',provider:'p'},message:'work',tools:'full',projectStamp:'secret',modelPin:'pin'}]}]}
  const input={selection:['assistants','workflows','templates'],password:'test-password',raw:JSON.stringify([{id:'test',body:'private-template'}])}
  return {dir,a,input}
}
test('加密资料录入、隔离、双向合并与同项冲突保留两份',async t=>{
  const {a,dir,input}=fixture(t),b={}
  const first=await preview(a,dir,input)
  await apply(a,()=>{},first,input)
  const raw=fs.readFileSync(first.file)
  assert.ok(!raw.includes('secret-local-only')&&!raw.includes('private-template'))
  await assert.rejects(preview(b,dir,{...input,password:'wrong-pass'}),/密码/)
  const plan=await preview(b,dir,{...input,selection:[...input.selection].reverse(),raw:null})
  const result=await apply(b,()=>{},plan,{raw:null})
  assert.equal(result.templates[0].body,'private-template')
  assert.equal(b.workflows[0].enabled,false)
  assert.equal(b.workflows[0].steps[0].tools,'command')
  assert.equal(b.workflows[0].steps[0].projectStamp,undefined)
  assert.equal(b.workflows[0].steps[0].modelPin,undefined)
  const options={...input,selection:['assistants']}
  a.assistants[0].text='left';b.assistants[0].text='right'
  await apply(a,()=>{},await preview(a,dir,options),options)
  const conflict=await preview(b,dir,options)
  assert.equal(conflict.diff[0].direction,'conflict')
  await apply(b,()=>{},conflict,{choices:{[conflict.diff[0].key]:'both'}})
  assert.deepEqual(b.assistants.map(t=>t.text),['right','left'])
  assert.equal((await preview(b,dir,input)).diff.length,0)
})
test('加密同步拒绝过期预览、保存失败回滚、模板范围单独选择',async t=>{
  const {a,dir,input}=fixture(t)
  const opts={...input,selection:['templates']}
  const first=await preview(a,dir,opts)
  await assert.rejects(apply(a,()=>{},first,{raw:null}),/已变化/)
  await assert.rejects(apply(a,()=>{throw Error('disk')},first,opts),/disk/)
  assert.ok(!fs.existsSync(first.file))
  await apply(a,()=>{},first,opts)
  const b={}
  const read=await preview(b,dir,{...input,raw:null})
  assert.deepEqual(read.diff.map(t=>t.type),['templates'])
  fs.appendFileSync(read.file,'x')
  await assert.rejects(apply(b,()=>{},read,{raw:null}),/已变化/)
})

test('未收到本机模板写入回执时不会反向覆盖目录，成功回执后共同基线生效',async t=>{
  const {dir,input}=fixture(t),a={},b={}
  const opts={...input,selection:['templates']}
  await apply(a,()=>{},await preview(a,dir,opts),opts)
  const stale={...opts,raw:opts.raw.replace('private-template','local-edit')}
  const before=await preview(b,dir,stale)
  const result=await apply(b,()=>{},before,{...stale,choices:{[before.diff[0].key]:'pull'}})
  assert.equal((await preview(b,dir,stale)).diff[0].direction,'conflict')
  const {acknowledge}=require('./work-sync.cjs')
  assert.throws(()=>acknowledge(b,()=>{},result.ack,stale.raw))
  acknowledge(b,()=>{},result.ack,JSON.stringify(result.templates))
  const force=await preview(b,dir,stale)
  assert.equal(force.diff[0].direction,'push')
  await apply(b,()=>{},force,{...stale,choices:{[force.diff[0].key]:'pull'}})
  assert.equal((await preview(b,dir,stale)).diff[0].direction,'conflict')
})
test('同名助手保留 UUID 并自动改名，受影响的定时停用，待恢复时拒绝同步',async t=>{
  const {dir,a,input}=fixture(t)
  const options={...input,selection:['assistants']}
  const id=a.assistants[0].id
  const b={assistants:[{id:randomUUID(),name:'甲',text:'other'}],workflows:[{id:randomUUID(),enabled:true,steps:[{assistantId:id}]}]}
  await apply(a,()=>{},await preview(a,dir,options),options)
  const next=await preview(b,dir,options)
  assert.ok(next.diff.every(t=>t.collision))
  for(const item of next.diff)await assert.rejects(apply(b,()=>{},next,{choices:{[item.key]:'skip'}}),/同名助手/)
  b.executions=[{taskId:b.workflows[0].id,status:'已暂停'}]
  await assert.rejects(apply(b,()=>{},next,options),/待恢复/)
  b.executions=[]
  await apply(b,()=>{},next,options)
  assert.equal(b.workflows[0].enabled,false)
  assert.match(b.assistants.find(t=>t.id===id).name,/副本/)
  assert.equal((await preview(b,dir,options)).diff.length,0)
})
