import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fromViewport,pointInFrame} from './pointer.mjs'
import {dragCanvas} from './canvas.mjs'

test('指针只转发物理坐标，支持负坐标和 150% 缩放，比例不符时放弃映射',()=>{
  const log=[]
  const send=p=>log.push(p)
  const box={x:-1888,y:135,w:1920,h:1080}
  const size={width:1280,height:720}
  const map=fromViewport(box,size,send)
  map(520,330,'move')
  map(-1,300,'fill')
  pointInFrame(send,{x:400,y:130,w:200,h:64,private:'fixture'},'click')
  pointInFrame(send,null)
  assert.deepEqual(log,[{x:-1108,y:630,phase:'move'},null,{x:500,y:162,phase:'click'},null])
  assert.equal(fromViewport({...box,h:100},size,send),undefined)
})

test('拖动时停止，释放按键且不再报告后续移动',async()=>{
  const controller=new AbortController()
  const events=[],mouse=[]
  const page={mouse:{move:async(x,y)=>mouse.push([x,y]),down:async()=>mouse.push('down'),up:async()=>mouse.push('up')}}
  const cursor={mapping:async()=>(x,y,phase)=>{
    events.push(phase)
    if(phase==='drag')controller.abort()
  }}
  await assert.rejects(dragCanvas(page,()=>{},async()=>{},cursor,[500,240,900,440],controller.signal),/aborted/i)
  assert.deepEqual(mouse,[[500,240],'down',[540,260],'up'])
  assert.deepEqual(events,['move','down','drag'])
})
