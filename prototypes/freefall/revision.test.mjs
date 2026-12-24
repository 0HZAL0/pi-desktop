import test from 'node:test'
import assert from 'node:assert/strict'
import {checkRows} from './revision.mjs'

test('正式矩阵、增量和接管的每一条记录都须属于同一候选版本',()=>{
  const revision='a'.repeat(64)
  for(const [source,count] of [['矩阵',600],['增量',25],['接管',30]]){
    const rows=Array.from({length:count},()=>({revision}))
    assert.equal(checkRows(rows,revision,source),rows)
    assert.throws(()=>checkRows([],revision,source),/日志为空/)
    assert.throws(()=>checkRows(rows,'',source),/完整指纹/)
    const index=Math.floor(count/2)
    for(const bad of [{},{revision:null},{revision:'b'.repeat(64)}]){
      rows[index]=bad
      assert.throws(()=>checkRows(rows,revision,source),new RegExp(source+'第 '+(index+1)+' 条记录'))
    }
  }
})
