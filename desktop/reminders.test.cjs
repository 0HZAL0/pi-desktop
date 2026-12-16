const {test}=require('node:test')
const assert=require('node:assert/strict')
const {preferences,change,reminders,payload}=require('./reminders.cjs')
const item={id:'a',title:'测试',project:'示例',preview:'第一行\n第二行'}
function fixture(){
  const prefs=preferences(),messages=[],sounds=[]
  let game=false
  const service=reminders({settings:()=>prefs,gaming:()=>game,notify:m=>messages.push(m),play:p=>sounds.push(p.tone)})
  return {prefs,service,messages,sounds,game:on=>game=on}
}
test('safe defaults and validated preference updates',()=>{
  const p=preferences({volume:-1,desktop:'no',game:false})
  assert.equal(p.desktop,true)
  assert.equal(p.volume,60)
  assert.equal(p.game,false)
  assert.throws(()=>change(p,'tone','bad'))
  assert.throws(()=>change(p,'volume',101))
  assert.throws(()=>change(p,'unknown',true))
  const muted=change(p,'volume',0)
  assert.deepEqual(muted,{...p,volume:0,sound:false})
  assert.deepEqual(change(muted,'volume',1),{...p,volume:1,lastVolume:1,sound:true})
  assert.equal(change(muted,'volume',25).sound,true)
  assert.equal(change(p,'volume',1).sound,true)
})
test('sound toggle restores the last audible volume after saving and loading',()=>{
  const original=preferences({volume:37})
  const off=change(original,'sound',false)
  assert.deepEqual(off,{...original,sound:false,volume:0})
  assert.deepEqual(change(preferences(JSON.parse(JSON.stringify(off))),'sound',true),original)
  assert.deepEqual(change(preferences({sound:false,volume:37}),'sound',true),original)
  const muted=change(change(off,'volume',83),'volume',0)
  assert.equal(change(muted,'sound',true).volume,83)
  assert.equal(change(preferences({volume:0,lastVolume:999}),'sound',true).volume,60)
})
test('notification privacy and failure messages',()=>{
  assert.equal(payload(item,'minimal').body,'')
  assert.equal(payload(item,'title').body,'示例 · 测试')
  assert.equal(payload(item,'preview').body,'示例 · 测试\n第一行 第二行')
  const failure=payload({...item,failed:true},'preview')
  assert.equal(failure.title,'对话失败')
  assert.ok(!failure.body.includes('第一行'))
})
test('foreground modes and independent notification and sound switches',()=>{
  const {prefs,service,messages,sounds}=fixture()
  service.finish(item,true)
  assert.equal(sounds.length,0)
  prefs.foreground='sound'
  service.finish(item,true)
  assert.equal(sounds.length,1)
  assert.equal(messages.length,0)
  prefs.desktop=false
  service.finish(item,false)
  assert.equal(sounds.length,2)
  assert.equal(messages.length,0)
  prefs.sound=false
  prefs.desktop=true
  service.finish(item,false)
  assert.equal(sounds.length,2)
  assert.equal(messages.length,1)
})
test('fullscreen suppression, sound only, bypass and recovery',()=>{
  const {prefs,service,messages,sounds,game}=fixture()
  game(true)
  service.finish(item,false)
  assert.deepEqual([messages.length,sounds.length],[0,0])
  prefs.duringGame='sound'
  service.finish(item,false)
  assert.deepEqual([messages.length,sounds.length],[0,1])
  prefs.game=false
  service.finish(item,false)
  prefs.game=true
  game(false)
  service.finish(item,false)
  assert.deepEqual([messages.length,sounds.length],[2,3])
})
test('game exit sends one summary targeting the most recent turn',()=>{
  const {prefs,service,messages,sounds,game}=fixture()
  prefs.duringGame='summary'
  game(true)
  service.finish(item,false)
  service.finish({...item,id:'b'},false)
  service.check()
  assert.equal(messages.length,0)
  game(false)
  service.check()
  service.check()
  assert.deepEqual([messages.length,sounds.length],[1,1])
  assert.equal(messages[0].id,'b')
  assert.match(messages[0].body,/2 轮/)
})
