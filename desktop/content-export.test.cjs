const test=require('node:test'),assert=require('node:assert/strict')
const {unzipSync,strFromU8}=require('fflate')
const {prepare}=require('./content-export.cjs')

test('下载单个代码块保留原文，批量下载按选择顺序命名',()=>{
  const text='// 中文\nconst a=1\n'
  const first={language:'JavaScript',text}
  const single=prepare([first])
  assert.equal(single.name,'snippet-1.js')
  assert.equal(strFromU8(single.bytes),text)
  const archive=prepare([first,{language:'../../file',text:'第二个'},first])
  const files=unzipSync(archive.bytes)
  assert.deepEqual(Object.keys(files),['snippet-1.js','snippet-2.txt','snippet-3.js'])
  assert.equal(strFromU8(files['snippet-2.txt']),'第二个')
})
test('下载拒绝无效数据和超限批次',()=>{
  for(const blocks of [null,[],[{}],Array(501).fill({text:'a'})])assert.throws(()=>prepare(blocks))
})
