const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {merge,plan}=require('./profile-sync.cjs')
const scope={scopes:[-1,0,2],categories:['appearance','input','reading']}
const folder=t=>{
  const dir=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'pi-test-sync-')))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  return dir
}
test('自动双向同步仅合并所选项，冲突等待逐项确认并保留独立变更',t=>{
  const dir=folder(t),save=()=>{}
  const a={modeSettings:{'-1':{size:16},0:{send:'ctrl',summaryModel:{id:'private',provider:'secret'},predict:true},1:{width:'full'}}}
  const b={modeSettings:{2:{during:'steering'}}}
  merge(dir,scope,a,save)
  const preview=plan(dir,scope,b)
  assert.equal(preview.diff.length,3)
  assert.doesNotMatch(fs.readFileSync(preview.file,'utf8'),/secret|predict|full|private/)
  merge(dir,scope,b,save,{revision:preview.revision,auto:true})
  assert.equal(b.modeSettings[0].send,'ctrl')
  a.modeSettings[-1].size=18
  b.modeSettings[-1].size=20
  b.modeSettings[0].width='wide'
  merge(dir,scope,a,save,{auto:true,background:true})
  assert.equal(a.modeSettings[2].during,'steering')
  assert.deepEqual(merge(dir,scope,b,save,{auto:true,background:true}),{conflicts:1,pushed:1,pulled:0})
  const p=plan(dir,scope,b)
  assert.throws(()=>merge(dir,scope,b,save),/冲突/)
  merge(dir,scope,b,save,{revision:p.revision,choices:{'-1:size':'pull'}})
  assert.equal(b.modeSettings[-1].size,18)
  merge(dir,scope,a,save)
  assert.equal(a.modeSettings[0].width,'wide')
  assert.equal(a.modeSettings[0].summaryModel.provider,'secret')
  assert.equal(plan(dir,scope,a).diff.length,0)
})
test('同步拒绝陈旧预览和缺失的共享文件，保存失败回滚两端',t=>{
  const dir=folder(t),a={modeSettings:{0:{send:'ctrl'}}}
  const prior=plan(dir,scope,a)
  merge(dir,scope,a,()=>{})
  const bytes=fs.readFileSync(prior.file)
  a.modeSettings[0].send='enter'
  assert.throws(()=>merge(dir,scope,a,()=>{},{revision:prior.revision}),/变化/)
  assert.throws(()=>merge(dir,scope,a,()=>{throw Error('写入失败')}),/写入失败/)
  assert.deepEqual(fs.readFileSync(prior.file),bytes)
  fs.unlinkSync(prior.file)
  assert.throws(()=>merge(dir,scope,a,()=>{},{background:true}),/移走/)
})

test('重置传播到另一端，重置和修改同时发生需确认，目录文件消失不清空本机',t=>{
  const dir=folder(t),save=()=>{},a={modeSettings:{0:{send:'ctrl',width:'wide'}}},b={}
  merge(dir,scope,a,save);merge(dir,scope,b,save)
  delete a.modeSettings[0].send
  delete a.modeSettings[0].width
  b.modeSettings[0].width='full'
  merge(dir,scope,a,save)
  assert.equal(Object.keys(a.profileSync.base).length,0)
  assert.deepEqual(merge(dir,scope,b,save,{background:true}),{conflicts:1,pulled:1,pushed:0})
  assert.equal(Object.hasOwn(b.modeSettings[0],'send'),false)
  assert.equal(b.modeSettings[0].width,'full')
  merge(dir,scope,b,save,{choices:{'0:width':'push'}})
  merge(dir,scope,a,save)
  fs.unlinkSync(plan(dir,scope,a).file)
  assert.throws(()=>merge(dir,scope,a,save,{background:true}),/移走/)
  merge(dir,scope,a,save)
  assert.equal(a.modeSettings[0].width,'full')
})
