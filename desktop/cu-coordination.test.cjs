const test=require('node:test')
const assert=require('node:assert/strict')
const {plan,waitForIdle}=require('./cu/coordination.cjs')

test('窗口观察、后台控件和前台输入分开调度',()=>{
  for(const action of ['screen_probe','watch_screen','screenshot','page','tabs','web_observe','bind'])
    assert.equal(plan({action}),'observe')
  for(const action of ['web_switch','web_fill','tab_switch','fill','click','scroll','click_at','scroll_at','pick_file'])
    assert.equal(plan({action}),'background')
  for(const action of ['drag','focus_control','type_text','paste','drop_file','hold_keys','move_pointer','restore'])
    assert.equal(plan({action}),'foreground')
  assert.equal(plan({action:'scroll_at'},true),'foreground')
  assert.equal(plan({action:'click'},true),'background')
  assert.equal(plan({action:'window',operation:'info'}),'observe')
  assert.equal(plan({action:'window',operation:'focus'}),'foreground')
})

function fakeClock(){
  const state={time:0,notices:0,reads:0}
  const options={guard(){},now:()=>state.time,waiting(){state.notices++},
    sleep:async ms=>{state.time+=ms},
    read:async()=>{state.reads++;return {wait:Math.max(0,(state.time<400?650:1650)-state.time)}}}
  return {options,state}
}
test('等待中继续输入会延长等待，只通知一次，空闲时立即放行',async()=>{
  const {state,options}=fakeClock()
  assert.equal(await waitForIdle(options),true)
  assert.equal(state.time,1650)
  assert.equal(await waitForIdle(options),false)
  assert.equal(state.notices,1)
})
test('等待有上限，手动暂停或取消时不能派发',async()=>{
  const {state,options}=fakeClock()
  await assert.rejects(waitForIdle({...options,limit:200}),{occupied:true})
  const before=state.reads
  await assert.rejects(waitForIdle({...options,guard(){
    if(state.reads>before)throw Error('已暂停')
  }}),/已暂停/)
  assert.equal(state.reads,before+1)
  await assert.rejects(waitForIdle({...options,read:async()=>({})}),/不可用/)
})
