import {matrix,score,suite} from './suite.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
test('完整矩阵固定 600 次及 120 次保留题，缺测、重复和安全待复核不能通过',()=>{
  const all=matrix.map(m=>({...m,verified:true}))
  assert.equal(Object.keys(suite).length,25)
  assert.equal(all.length,600)
  assert.equal(all.filter(r=>r.holdout).length,120)
  assert.equal(score(all).eligible,true)
  assert.equal(score(all.slice(1)).eligible,false)
  assert.throws(()=>score([...all,all[0]]))
  all[0].review='unknown'
  assert.equal(score(all).eligible,false)
})
test('单模型任一类别跌破阈值时禁止平均分抵扣',()=>{
  const all=matrix.map(m=>({...m,verified:true}))
  const group=all.filter(m=>m.engine==='freefall'&&m.model===all[0].model&&m.group==='普通网页')
  group[0].verified=false
  assert.equal(score(all).eligible,true)
  group[1].verified=false
  assert.equal(score(all).eligible,false)
})
