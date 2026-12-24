import assert from 'node:assert/strict'
import {test} from 'node:test'
import {tableValues} from './excel.mjs'
test('批量输入先整体检查形状和所有单元格，拒绝公式、控制字符和数字类型',()=>{
  const row=['中文资料','12.30']
  assert.deepEqual(tableValues(JSON.stringify([row,row])),[...row,...row])
  for(const value of [null,{},[row],[row,[]],[row,[12,'说明']],[row,['=2+2','普通']],
    [row,['+1','1']],[row,['@SUM','42']],[row,['换行\n输入','普通']]])
    assert.throws(()=>tableValues(JSON.stringify(value)))
})
