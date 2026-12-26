import test from 'node:test'
import assert from 'node:assert/strict'
import {session,sourceValues} from './session.mjs'
import {dragPoints} from './edge.mjs'
const url='https://github.com/0HZAL0/pi-desktop/releases'
const scope={url,editor:true}
const source='Pi Desktop v3.1.8\nLatest\nAssets\nPi-Desktop-Setup-arm64.exe\nPi-Desktop-Setup-x64.exe'
function fixture(){
  const controller=new AbortController()
  let version=0,writes=0,value='',fail=false,content=source
  const actor={
    async observe(){return {text:value,version,items:value?[]:[{kind:'fill',label:'正文'}]}},
    async act(item,text){writes++;value=text;if(fail)throw Error('lost receipt')}
  }
  const task=session(scope,new Map([['web',{observe:async()=>({text:content,items:[]})}],['editor',actor]]),
    controller.signal,e=>controller.abort(e))
  return {task,change(){version++},stop(){controller.abort()},lose(){fail=true},reads(){content=''},writes:()=>writes,
    observe:target=>task.run({action:'observe',target}),fill:(ref,text='v3.1.8')=>task.run({target:'editor',action:'fill',ref,text})}
}
async function ready(f){
  await f.observe('web')
  return (await f.observe('editor')).items[0].ref
}
test('只接受已观察来源的完整版本，且凭据为单次使用',async()=>{
  const f=fixture()
  await assert.rejects(f.fill((await f.observe('editor')).items[0].ref),/来源/)
  await assert.rejects(f.fill(await ready(f),'v0.0.0'),/不符/)
  const ref=await ready(f)
  assert.equal((await f.fill(ref)).text,'v3.1.8')
  await assert.rejects(f.fill(ref),/重新观察/)
  assert.equal(f.writes(),1)
})
test('目标变化、未授权窗口及旧来源不能触发输入',async()=>{
  const f=fixture()
  await assert.rejects(f.observe('other'),/未授权/)
  const ref=await ready(f)
  f.change()
  await assert.rejects(f.fill(ref),/变化/)
  f.reads()
  await assert.rejects(f.fill(await ready(f)),/来源/)
  assert.equal(f.writes(),0)
})
test('派发后回读失败必须阻断重试',async()=>{
  const f=fixture()
  f.lose()
  await assert.rejects(f.fill(await ready(f)),/待核对/)
  assert.ok(f.task.uncertain)
  await assert.rejects(f.observe('web'),/待核对/)
  assert.equal(f.writes(),1)
})
test('停止后不能发出操作',async()=>{
  const f=fixture()
  const ref=await ready(f)
  f.stop()
  await assert.rejects(f.fill(ref),{name:'AbortError'})
  assert.equal(f.writes(),0)
})
test('三列示例只允许实际来源，按目标架构排序',()=>{
  assert.deepEqual(sourceValues(source,{url,triple:true}),['v3.1.8','Pi-Desktop-Setup-x64.exe','Pi-Desktop-Setup-arm64.exe'])
  assert.equal(sourceValues(source.split('arm64')[0],{url,triple:true}),undefined)
})
test('拒绝画布外的坐标与微小拖动',()=>{
  for(const v of ['1,2,3,4','469,300,800,400','600,350,1030,500','520,210,521,212'])assert.throws(()=>dragPoints(v))
  assert.deepEqual(dragPoints('470,210,1029,579'),[470,210,1029,579])
  assert.deepEqual(dragPoints('470, 210， 1029, 579'),[470,210,1029,579])
})
test('拖动参数无效时不派发、不误报写入，重新观察后可用新引用',async()=>{
  let count=0
  const page={observe:async()=>({text:'',items:[{kind:'drag'}]}),preflight:(_,text)=>dragPoints(text),act:async()=>count++}
  const task=session({canvas:true},new Map([['web',page]]),new AbortController().signal,()=>assert.fail('unexpected stop'))
  const run=async text=>{
    const {items}=await task.run({action:'observe',target:'web'})
    return task.run({target:'web',action:'drag',ref:items[0].ref,text})
  }
  await assert.rejects(run('20,50,720,420'))
  assert.equal(task.uncertain,false)
  await run('510,300,730,420')
  assert.equal(count,1)
})
test('来源在切换目标后改变，必须停止写入并要求重读',async()=>{
  const f=fixture()
  const ref=await ready(f)
  f.reads()
  await assert.rejects(f.fill(ref),/来源/)
  assert.equal(f.writes(),0)
})
test('三列必须分别有两个架构，不能误取旧版本的附件',()=>{
  const scope={url,triple:true}
  const heading='Pi Desktop v3.1.8\nLatest\nAssets\n'
  assert.equal(sourceValues(source.replace('Assets','旧版说明'),scope),undefined)
  const names='a-Setup-arm64.exe\nb-Setup-arm64.exe'
  assert.equal(sourceValues(heading+names,scope),undefined)
  assert.equal(sourceValues(heading+'a-Setup-x64.exe\nPi Desktop v3.1.7\na-Setup-arm64.exe',scope),undefined)
})
test('用户在空白窗口中自行输入后，停止并且不把正文发给模型',async()=>{
  const controller=new AbortController()
  const editor={observe:async()=>({text:'不属于任务的内容',items:[]})}
  const task=session({editor:true},new Map([['editor',editor]]),controller.signal,e=>controller.abort(e))
  await assert.rejects(task.run({target:'editor',action:'observe'}),/临时文档/)
  assert.ok(controller.signal.aborted)
})
test('撤销发生在目标复核期间也不得派发动作',async()=>{
  const controller=new AbortController()
  let reads=0,writes=0
  const editor={observe:async()=>{
    if(++reads===2)controller.abort()
    return {text:'',version:'v',items:[{kind:'fill',label:'正文'}]}
  },act:async()=>{writes++}}
  const task=session({editor:true},new Map([['editor',editor]]),controller.signal,e=>controller.abort(e))
  const ref=(await task.run({target:'editor',action:'observe'})).items[0].ref
  await assert.rejects(task.run({target:'editor',action:'fill',text:'本次任务',ref}),{name:'AbortError'})
  assert.equal(writes,0)
})
test('圆角菱形依据实际轮廓与中心验收，不容忍其他图形缩小、明显偏移或缺边',async()=>{
  const {matchesBounds}=await import('./canvas.mjs')
  const box=[500,240,850,490]
  const state={width:330,height:236,cx:675,cy:365,count:2191,outline:2166}
  assert.equal(matchesBounds('Diamond',box,state),true)
  assert.equal(matchesBounds('Rectangle',box,state),false)
  for(const delta of [{width:300},{cx:685},{cy:355},{outline:1300},{count:41}]){
    assert.equal(matchesBounds('Diamond',box,{...state,...delta}),false)
  }
})
