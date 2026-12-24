import {test} from 'node:test'
import assert from 'node:assert/strict'
import cases from '../../scripts/cu-cases.cjs'
import {changedPixels,parseDrag} from './canvas.mjs'
import {PNG} from 'pngjs'

test('发布页目录早于正式版标题，不能把旧版本认成最新',()=>{
  const releases='Pi Desktop v2.0.5\nPi Desktop v1.5.0\nPi Desktop v2.0.5 Latest'
  assert.equal(cases.latest(releases),'v2.0.5')
  assert.equal(cases.latest('Pi Desktop v2.0.5 Pre-release'),undefined)
  assert.equal(cases.latest('Pi Desktop v2.0.5\n- link "Latest"'),'v2.0.5')
  assert.equal(cases.latest('Pi Desktop v2.0.5\n最新'),'v2.0.5')
})
test('任务使用不同的完成依据，模型的自述不能代替应用结果',()=>{
  assert.equal(Object.keys(cases.tasks).length,20)
  for(const id of ['editor','notepad','cell','excel','transfer','booknote','doccell','dynamic','form','rectangle']){
    assert.ok(!cases.tasks[id].check({answer:'完成'}))
  }
  assert.ok(!cases.tasks.tabs.check({answer:'50.10|v2.0.4',version:'v2.0.5'}))
  assert.ok(!cases.tasks.rectangle.check({drawing:{tool:'Rectangle',pixels:0,x:550,y:230,X:820,Y:390}}))
})
test('拖动范围内外、错误坐标和空白画面',()=>{
  assert.deepEqual(parseDrag('480,220,660,360'),[480,220,660,360])
  for(const raw of ['300,300,600,400','470,220,1030,440','470,220,500,230','1,2,3,4,5',null])
    assert.throws(()=>parseDrag(raw))
  const png=new PNG({width:40,height:40})
  const data=PNG.sync.write(png)
  assert.equal(changedPixels(data,data),0)
  assert.throws(()=>changedPixels(data,PNG.sync.write(new PNG({width:50,height:50}))))
})
