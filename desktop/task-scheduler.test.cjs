const test=require('node:test')
const assert=require('node:assert/strict')
const {createScheduler}=require('./task-scheduler.cjs')
function fixture(){
  let busy=true,clock=0
  const log=[]
  const q=createScheduler({now:()=>clock,full:()=>busy,occupied:d=>d==='locked',changed(){}})
  const add=(title,props={})=>q.schedule({info:{title},...props},()=>{log.push(title);busy=true})
  return {q,log,add,tick:()=>clock+=61000,next(){busy=false;q.pump()}}
}
test('user actions take priority but scheduled work ages into the front',async()=>{
  const {q,log,add,tick,next}=fixture()
  const jobs=[add('auto',{scheduled:true}),add('chat')]
  tick();jobs.push(add('chat2'))
  next();next();next();await Promise.all(jobs)
  assert.deepEqual(log,['chat','auto','chat2'])
  assert.equal(q.list().length,0)
})
test('directory locks do not block read-only tasks, reorder and cancel never dispatch stale tasks',async()=>{
  const {q,log,add,next}=fixture()
  const locked=assert.rejects(add('locked',{folder:'locked'}),/取消排队/)
  const a=add('a'),b=add('b')
  q.adjust({queueId:q.list()[2].queueId,op:'up'})
  next();next()
  const queueId=q.list()[0].queueId
  q.adjust({queueId,op:'cancel'})
  assert.throws(()=>q.adjust({queueId,op:'cancel'}),/离开队列/)
  await Promise.all([locked,a,b])
  assert.deepEqual(log,['b','a'])
})
test('closing one window cancels only its queue and paused work never starts',async()=>{
  const {q,log,add,next}=fixture()
  const pool={}
  const one=assert.rejects(add('closed',{pool}),/取消/)
  let paused=false
  const two=assert.rejects(add('paused',{cancelled:()=>paused}),/暂停/)
  const other=add('other',{pool:{}})
  q.cancel(pool);paused=true;next()
  await Promise.all([one,two,other])
  assert.deepEqual(log,['other'])
})

test('two windows share slots and write locks, queued abort never calls the model',async()=>{
  const {createPool}=require('./runs.cjs')
  const windows=[],calls=[],active=new Set()
  const library={concurrency:2,chats:[]}
  const count=()=>windows.reduce((n,r)=>n+r.count(),0)
  const scheduler=createScheduler({full:()=>count()>=library.concurrency,occupied:dir=>windows.some(r=>r.occupies(dir)),changed:()=>windows.forEach(r=>r.publish())})
  function open(id,dir){
    const win=createPool(()=>({
      actions:{prompt(){calls.push(id);active.add(id)},abort(){active.delete(id)}},
      busy:()=>active.has(id),writeFolder:()=>dir,id:()=>id,stop(){active.delete(id)},describe:()=>({id,mode:2})
    }),{scheduler,library,save(){},emit(){},count})
    windows.push(win)
    return win
  }
  const one=open('a','same'),two=open('b','same'),three=open('c','other')
  await one.actions.prompt({owner:'a'})
  const blocked=assert.rejects(two.actions.prompt({owner:'b'}),/取消排队/)
  assert.equal(two.count(),0)
  assert.equal(two.busy(),true)
  assert.equal(one.actions.taskState().tasks.at(-1).queued,'等待同一目录写入完成')
  await three.actions.prompt({owner:'c'})
  await two.actions.abort()
  await blocked
  assert.deepEqual(calls,['a','c'])
  const resumed=two.actions.prompt({owner:'b'})
  active.delete('a')
  scheduler.pump()
  await resumed
  assert.deepEqual(calls,['a','c','b'])
  windows.forEach(w=>w.stop())
})

for(const closing of [false,true])test('取消对比请求不会触发备用模型 · '+(closing?'关闭窗口':'取消排队'),async()=>{
  const {createPool}=require('./runs.cjs')
  let busy=true
  const scheduler=createScheduler({full:()=>busy,occupied:()=>false,changed(){}})
  let created=0
  const pool=createPool(()=>{
    created++
    return {id:()=>1,describe:()=>({}),actions:{},stop(){},busy:()=>false}
  },{scheduler,library:{},emit(){},count:()=>0})
  const pending=pool.actions.compare({id:1,message:'比较',models:[{id:'a'},{id:'b'}],fallback:{id:'c'}})
  assert.equal(scheduler.list().length,2)
  if(closing)pool.stop()
  else for(const {queueId} of scheduler.list())scheduler.adjust({op:'cancel',queueId})
  busy=false
  await new Promise(resolve=>setImmediate(resolve))
  scheduler.pump()
  const rows=await pending
  assert.ok(rows.every(r=>r.aborted&&!r.retried))
  assert.equal(created,1)
  assert.equal(scheduler.list().length,0)
})

test('两个窗口同一会话只接受第一次排队，等待归属不串窗口',async()=>{
  const {createPool}=require('./runs.cjs')
  let full=true
  const scheduler=createScheduler({full:()=>full,occupied:()=>false,changed(){}})
  const started=[]
  const window=name=>createPool(()=>({
    id:()=>1,writeFolder:()=>null,describe:()=>({id:1}),busy:()=>false,
    actions:{prompt:()=>started.push(name)},stop(){}
  }),{scheduler,library:{},emit(){},count:()=>0})
  const first=window('first'),second=window('second')
  const p=first.actions.prompt({owner:1})
  await assert.rejects(second.actions.prompt({owner:1}),/已有任务/)
  assert.equal(first.actions.taskState().tasks[0].owned,true)
  assert.equal(second.actions.taskState().tasks[0].owned,false)
  full=false;scheduler.pump()
  await p
  assert.deepEqual(started,['first'])
  first.stop();second.stop()
})

test('切换中另一窗口取消排队，目标打开失败仍保留原运行时',async()=>{
  const {createPool}=require('./runs.cjs')
  const scheduler=createScheduler({full:()=>true,occupied:()=>false,changed(){}})
  const released=[]
  let rejectOpen
  const p=createPool(id=>({
    id:()=>id||'new',writeFolder:()=>null,describe:()=>({id}),busy:()=>false,compacting:()=>false,
    actions:{open:()=>new Promise((_,reject)=>{rejectOpen=reject})},stop(){released.push(id||'new')}
  }),{initialId:'A',scheduler,library:{},emit(){},count:()=>0})
  const prompt=assert.rejects(p.actions.prompt({owner:'A'}),/已取消/)
  const opening=assert.rejects(p.actions.open({id:'B'}),/不存在/)
  scheduler.adjust({queueId:scheduler.list()[0].queueId,op:'cancel'})
  await prompt
  rejectOpen(Error('目标不存在'))
  await opening
  assert.equal(p.foreground('A'),true)
  assert.deepEqual(released,['new'])
  p.stop()
})

test('排队期间权限和工具变化时重新检查目录锁，独立只读任务可以通过',async()=>{
  let busy=true,locked=true
  const q=createScheduler({full:()=>busy,occupied:()=>locked,changed(){}})
  const started=[]
  let folder=null
  const writer=q.schedule({info:{},resolveFolder:()=>folder},()=>started.push('write'))
  folder='shared'
  busy=false
  await q.schedule({info:{},resolveFolder:()=>null},()=>started.push('read'))
  assert.deepEqual(started,['read'])
  assert.match(q.list()[0].queued,/同一目录/)
  locked=false;q.pump();await writer
  assert.deepEqual(started,['read','write'])
})
