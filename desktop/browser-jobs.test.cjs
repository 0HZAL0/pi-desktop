const {test,mock}=require('node:test')
const assert=require('node:assert/strict')
const {checkLocalTarget}=require('./browser/tool.cjs')
// Keep checkpoints in memory in the Node test process, without Electron.
const state=require('./browser/state.cjs')
mock.method(state,'seal',value=>structuredClone(value))
mock.method(state,'unseal',value=>structuredClone(value))
const {jobs}=require('./browser/jobs.cjs')
mock.restoreAll()

const site='http://127.0.0.1:50396',other='http://127.0.0.1:54321'
function fixture(steps,checkpoints=[]){
  const tabs=new Map(),sent=[]
  function create(owner){
    const t={id:String(tabs.size),owner,url:'',view:{webContents:{getURL:()=>t.url}}}
    tabs.set(t.id,t)
    return t
  }
  const ctx={owner:'user',mode:0,valid:()=>true,siteOrigin:checkLocalTarget('仅使用这个本地测试站点 '+site,{action:'agent',tab:'0'}),
    snapshot:()=>({plan:async()=>JSON.stringify(steps.shift()||{summary:'完成'})})}
  const policy={data:{limit:1,steps:40,requests:20,minutes:1,timeout:2,jobs:checkpoints},save(){},level:()=> 'allow'}
  const api=jobs({tabs,create,policy,enabled:()=>true,emit(){},win:{isDestroyed:()=>true},
    people:{resolve:async()=>({}),lookup(){}},files:{list:()=>[]},
    async execute(t,a){
      sent.push(a)
      if(a.url)t.url=a.url
      if(a.action==='double_click'){
        t.dialog={id:'dialog'}
        return {dialog:t.dialog,dispatched:true,clicks:t.clicks}
      }
      return {text:'页面'}
    }})
  async function done(id){
    const j=api.all.get(id)
    while(j.running)await new Promise(resolve=>setImmediate(resolve))
    return j
  }
  return {api,ctx,tabs,create,sent,done,checkpoints}
}

test('等待只响应所选任务的状态变化，多个等待者无需等到轮询才收到暂停通知',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000})
  const {api,ctx,create}=fixture([])
  for(const id of ['one','two','other']){
    const owner=id==='other'?'someone':ctx.owner
    api.all.set(id,{id,owner,t:create(owner),status:'排队中',evidence:[],elapsed:0})
  }
  await assert.rejects(api.wait(ctx,{refs:['other']}),/找不到/)
  const first=api.wait(ctx,{refs:['one']})
  const same=api.wait(ctx,{ref:'one'})
  let allDone=false
  const both=api.wait(ctx,{}).then(result=>{allDone=true;return result})
  api.control(ctx.owner,{cmd:'pause',ref:'one'})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(allDone,false)
  api.control(ctx.owner,{cmd:'pause',ref:'two'})
  for(const result of await Promise.all([first,same,both])){
    assert.equal(result.completed,false)
    assert.ok(result.tasks.every(j=>j.status==='已暂停'&&j.owner===ctx.owner))
  }
  assert.equal((await both).tasks.length,2)
})

test('短等待按剩余时间退出，不认领未完成任务，会话失效后不返回结果',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000})
  const {api,ctx,create}=fixture([])
  const j={id:'one',owner:ctx.owner,t:create(ctx.owner),status:'排队中',evidence:[],elapsed:0}
  api.all.set(j.id,j)
  const pending=api.wait(ctx,{timeout:100})
  t.mock.timers.tick(100)
  assert.equal((await pending).completed,false)
  assert.ok(!j.claimed)
  const stopped=api.wait(ctx,{timeout:30000})
  ctx.valid=()=>false
  t.mock.timers.tick(250)
  await assert.rejects(stopped,/等待已停止/)
})

test('本地站点限制检查已有标签的真实端口，在创建任务前拒绝越界目标',async()=>{
  const {api,ctx,create,tabs}=fixture([])
  const source=create(ctx.owner)
  source.url=other
  await assert.rejects(api.start(ctx,{tab:source.id,text:'读取标题'}),/50396/)
  assert.equal(api.all.size,0)
  assert.equal(tabs.size,1)
})

test('独立任务拒绝跨端口导航、新标签和弹窗，允许同站路径',async()=>{
  const {api,ctx,tabs,sent,done}=fixture([{action:'navigate',url:other},{action:'new_tab',url:other},
    {action:'navigate',url:site+'/ok'},{action:'popup'}])
  const source=await api.start(ctx,{text:'核对页面',url:site})
  const j=api.all.get(source.id)
  j.t.popup=other
  await done(source.id)
  assert.deepEqual(sent.filter(a=>a.url).map(a=>a.url),[site+'/',site+'/ok'])
  assert.equal(tabs.size,1)
  assert.equal(j.errors.filter(e=>/限定的本地站点/.test(e.reason)).length,3)
})

test('弹窗人工复核和检查点恢复不能把单击计为双击，也不能丢失站点限制',async()=>{
  for(const clicks of [undefined,0,1,2]){
    const f=fixture([{action:'double_click'}])
    const {id}=await f.api.start(f.ctx,{text:'双击打开文件',url:site})
    f.api.all.get(id).t.clicks=clicks
    const first=await f.done(id)
    assert.equal(first.pending.dispatched,true)
    const next=fixture([{action:'navigate',url:other}],f.checkpoints)
    await next.api.restore({...next.ctx,siteOrigin:undefined},id)
    next.api.control(next.ctx.owner,{cmd:'review',ref:id})
    const j=await next.done(id)
    assert.equal(j.siteOrigin,site)
    assert.ok(!next.sent.some(a=>a.url===other))
    assert.equal(!!j.didDoubleClick,clicks===2)
    assert.equal(j.status,clicks===2?'已完成':'待复核')
    if(clicks!==2)assert.match(j.errors.at(-1).reason,/要求双击/)
  }
})
