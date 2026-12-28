const test=require('node:test'),assert=require('node:assert/strict')
const {visibility,share,rename}=require('./projects.cjs')
const root='root',folder='project'
function groups(){
  return [0,1,2].map(i=>i===1?{folders:[root,folder],lastFolder:folder,
    projectMeta:{project:{title:'查阅',folded:true,pinnedAt:1}}}:{folders:[root],lastFolder:root,projectMeta:{}})
}
test('visibility keeps separate mode metadata, membership and shared name',()=>{
  const before=groups()
  assert.equal(visibility(before,folder),1)
  const both=share(before,1,folder,3,root)
  assert.deepEqual(before,groups())
  assert.deepEqual(both[2].projectMeta.project,{title:'查阅',sharedTitle:true,hiddenInMode:false})
  assert.equal(visibility(both,folder),3)
  const code=share(both,2,folder,2,root)
  assert.equal(visibility(code,folder),2)
  assert.equal(code[1].lastFolder,root)
  assert.deepEqual(code[1].folders,before[1].folders)
  const named=rename(code,2,folder,'重命名')
  assert.equal(named[1].projectMeta.project.title,'重命名')
  assert.equal(named[1].projectMeta.project.pinnedAt,1)
  assert.equal(named[2].projectMeta.project.pinnedAt,undefined)
  assert.equal(visibility(share(named,2,folder,1,root),folder),1)
  named[2].projectMeta.project.removedAt=2
  assert.equal(visibility(named,folder),1)
})
test('refuse unavailable, default and unlinked targets',()=>{
  const before=groups()
  for(const args of [[0,folder,3],[1,root,3],[1,folder,0],[2,folder,3]])assert.throws(()=>share(before,...args,root))
  before[2].folders.push(folder)
  before[2].projectMeta.project={unlinked:'original'}
  assert.throws(()=>share(before,1,folder,3,root))
})

test('restoring a project keeps the surviving name and does not hide unset modes',()=>{
  const before=groups()
  const next=share(before,1,folder,1,root)
  next[2].folders.push(folder)
  next[2].projectMeta.project=require('./projects.cjs').restoredMeta(next,2,folder,{title:'old',folded:true})
  assert.equal(visibility(next,folder),3)
  assert.deepEqual(next[2].projectMeta.project,{title:'查阅',sharedTitle:true,folded:true})
})
