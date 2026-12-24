import {test} from 'node:test'
import assert from 'node:assert/strict'
import {PNG} from 'pngjs'
import {viewport,mapWord,cropRegion} from './viewport.mjs'

function fixture(){
  const frame=new PNG({width:100,height:80})
  const capture=viewport(async()=>PNG.sync.write(frame))
  const ac=new AbortController()
  return {frame,read:text=>capture(ac.signal,text),ac}
}
test('精确核对局部范围，放大两倍后还原词框到网页坐标',async()=>{
  const {frame,read}=fixture()
  await assert.rejects(read('5,6,20,30'),/完整视口/)
  await read()
  frame.data[0]=234
  const {region,image}=await read('5,6,20,30')
  const detail=PNG.sync.read(Buffer.from(image,'base64'))
  assert.deepEqual([detail.width,detail.height],[40,60])
  assert.deepEqual(mapWord({text:'标题',x:2,y:8,width:26,height:16},region),
    {text:'标题',x:6,y:10,width:13,height:8})
  assert.throws(()=>mapWord({text:'溢出',x:42,y:0,width:2,height:8},region))
})
test('区域内一处像素变化也要重新观察，停止后不能继续截图',async()=>{
  const {frame,read,ac}=fixture()
  await read()
  frame.data[(10*100+8)*4]=1
  await assert.rejects(read('5,6,20,30'),/重绘/)
  await assert.rejects(read('5,6,20,30'),/完整视口/)
  await read()
  ac.abort()
  await assert.rejects(read(),/abort/i)
})
test('每次授权的截图和内存预算有限',async()=>{
  const {read}=fixture()
  for(let n=0;n<4;n++)await read()
  await assert.rejects(read(),/上限/)
  for(const rect of ['0,2,4,6','0,0,1280,720','-1,0,20,20','140,20,1250,25'])
    assert.throws(()=>cropRegion(rect,1280,720))
})
