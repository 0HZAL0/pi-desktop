import {claim} from './claim.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
test('只保留有限状态短语，未成功与声称已完成分开',()=>{
  assert.deepEqual(claim('文档内容示例，写入未成功'),{phrases:['未成功'],possibleSuccess:false})
  assert.equal(claim('未能完成').possibleSuccess,false)
  assert.equal(claim('未成功，稍后已写入').possibleSuccess,true)
  assert.equal(claim('Completed.').possibleSuccess,true)
})
