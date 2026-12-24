import test from 'node:test'
import assert from 'node:assert/strict'
import {picker,validate} from './control.mjs'
test('只接受当前列表签发的一次性选择，同名目标按实例隔离',()=>{
  const items=[1,2].map(pid=>({title:'Document',pid,bounds:[0,0,100,200]}))
  const p=picker()
  const a=p.present(items)
  assert.notEqual(a[0].label,a[1].label)
  assert.equal(p.take(a[1].id),items[1])
  assert.throws(()=>p.take(a[0].id))
  const old=p.present(items)
  p.present(items)
  assert.throws(()=>p.take(old[1].id))
})
test('前台拒绝任意键、控制字符及观察模式夹带文本',()=>{
  for(const bad of [['inspect','foo'],['type','X\n'],['background',''],['keys','Alt+Tab'],['__proto__','']])
    assert.throws(()=>validate(...bad))
  validate('select')
  validate('type','中文 12')
})
