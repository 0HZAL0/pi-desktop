const {test}=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {monitor,readiness,fingerprint}=require('./context-rollout.cjs')
const state=require('./context-state.cjs'),branch=require('./message-branch.cjs')
const model={api:'openai-completions',id:'fixture',baseUrl:'https://fixture.invalid/private/v1'}
const budget={limit:32768,mode:2,reserve:4096}
const key=fingerprint(model,budget)
test('L 源码试用严格绑定目录，打包、便携和其他目录不生效，关闭后重启沿用选择',t=>{
 const {sourceTrial}=require('./context-rollout.cjs')
 const directory=path.dirname(temp(t)),dist=path.join(directory,'dist')
 fs.mkdirSync(dist)
 const file=path.join(dist,'context-source-trial.json')
 assert.equal(sourceTrial({directory}),null)
 const workspace=require('node:crypto').createHash('sha256').update(directory).digest('hex')
 fs.writeFileSync(file,JSON.stringify({workspace,enabled:true}))
 for(const props of [{test:true},{portable:true},{packaged:true}])assert.equal(sourceTrial({directory,...props}),null)
 const dev=sourceTrial({directory})
 assert.equal(dev.enabled,true)
 dev.set(false)
 assert.equal(sourceTrial({directory}).enabled,false)
 fs.writeFileSync(file,JSON.stringify({workspace:'elsewhere',enabled:true}))
 assert.equal(sourceTrial({directory}),null)
})
test('L 全窗口下本机试用接管默认阈值，关闭和自动任务不接管',()=>{
 const p=require('./context-policy.cjs'),tools=require('./context-tools.cjs')
 const b={...budget,policy:'native',continuity:true,trialNative:true,enabled:true,clean:true}
 assert.equal(p.decide(b,{input:25000,fixed:80}).action,'summarize')
 assert.ok(p.managed(b)&&tools.enabled(b))
 for(const patch of [{automated:true},{trialNative:false},{enabled:false}])assert.ok(!p.managed({...b,...patch}))
 assert.equal(p.decide({...b,trialNative:false},{input:25000,fixed:80}).action,'native')
})
function temp(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-rollout-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 return path.join(dir,'health.json')
}
test('I 长期原文按原次序重建，编号区分失败方案，撤销读取结果不得复活',()=>{
 const rows=[]
 for(let n=1;n<=140;n++){
   const call={type:'toolCall',id:'c'+n,name:'read',arguments:{path:'sample.log'}}
   rows.push({type:'message',id:'u'+n,message:{role:'user',content:n===15?'更正 每批上限改为 64':'继续检查，不得联网。'}},
     {type:'message',id:'a'+n,message:{role:'assistant',content:[call]}},
     {type:'message',id:'t'+n,message:{role:'toolResult',toolName:'read',toolCallId:call.id,
       content:'验收凭据 D-'+(1000+n)+(n===1?'。方案 F41 失败。':'')}})
 }
 const end={type:'message',id:'last',message:{role:'user',content:'下一步'}}
 const {block,data}=state.build([...rows,end],'last')
 assert.equal(data.intentRefs.length,140)
 assert.ok(block.includes('F41')&&block.includes('D-1013')&&!block.includes('D-1012'))
 assert.equal(block.split('不得联网').length,2)
 assert.ok(block.includes('上限改为 64'))
 assert.ok(block.includes('"sameAs":"u1"'))
 assert.doesNotMatch(state.build([...rows,end,{type:'context_edit',targetId:'t140',replacement:null}],'last').block,/D-1140/)
})
test('K 恢复仅当前检查点所在祖先，不自动重发，不允许消除外部编辑',()=>{
 const original=[{type:'session',version:3},{type:'message',id:'a',parentId:null,message:{role:'user',content:'keep'}},
   {type:'message',id:'sibling',parentId:'a',message:{role:'user',content:'PRIVATE'}},
   {type:'message',id:'b',parentId:'a',message:{role:'assistant',content:[]}},
   {type:'compaction',id:'cp',timestamp:4,parentId:'b',firstKeptEntryId:'b',details:{desktop:{version:1}}},
   {type:'message',id:'tail',parentId:'cp',message:{role:'user',content:'later'}}]
 const cmd={role:'compaction',timestamp:4,entryId:'cp',action:'restore-context'}
 const prior=JSON.stringify(original)
 const snapshot=branch(original,cmd)
 assert.deepEqual(snapshot.entries.map(e=>e.id),[undefined,'a','b'])
 assert.equal(snapshot.replay,undefined)
 assert.equal(JSON.stringify(original),prior)
 assert.throws(()=>branch(original,{...cmd,timestamp:6}))
 const foreign=structuredClone(original)
 foreign.splice(3,0,{type:'context_edit',id:'edit',parentId:'a',targetId:'a',replacement:null})
 foreign[4].parentId='edit'
 assert.throws(()=>branch(foreign,cmd),/其他类型/)
})
test('K 重复及过期事件不计，必须有持久检查点，每个配置单独统计，记录无原文',t=>{
 const f=temp(t),m=monitor(f)
 const operationId='private-operation'
 m.begin(key,'run',operationId);m.begin(key,'run',operationId)
 m.end('other',operationId,true)
 m.settle('other',()=>[])
 m.end('run',operationId,false)
 const checkpoint={type:'compaction',summary:'SECRET',details:{desktop:{version:1,operationId,before:1000,after:450}}}
 m.settle('run',()=>[checkpoint]);m.settle('run',()=>[checkpoint])
 const r=monitor(f).status(key)
 assert.equal(r.attempts,1);assert.equal(r.commits,1);assert.equal(r.saved,550)
 assert.doesNotMatch(fs.readFileSync(f,'utf8'),/SECRET|fixture|private|operationId/)
 for(const other of [fingerprint({...model,provider:'other'},budget),fingerprint({...model,api:'openai-responses'},budget),fingerprint({...model,id:'other'},budget),
   fingerprint(model,{...budget,mode:0}),fingerprint(model,{...budget,limit:8192})])assert.equal(m.status(other).commits,0)
})
test('K 中断不会变成成功，停止不处罚，连续失败仅暂停该配置，重置恢复',t=>{
 const f=temp(t),m=monitor(f)
 for(let i=0;i<3;i++){
   m.begin(key,'r','op'+i)
   m.end('r','op'+i,true,i===0)
   m.settle('r',()=>[])
   assert.equal(m.decide(model,budget,true).enabled,i<2)
 }
 assert.equal(m.status(key).stopped,1)
 assert.equal(m.status(key).failed,2)
 assert.equal(monitor(f).decide(model,budget,true).paused,true)
 m.reset(key)
 assert.equal(m.decide(model,budget,true).enabled,true)
 m.begin(key,'r','unconfirmed')
 assert.throws(()=>m.reset(key))
 const snapshot=monitor(f,Date.now,{snapshot:true}).report()
 assert.equal(snapshot.profiles[0].pending,1)
 assert.equal(snapshot.profiles[0].uncertain,0)
 assert.ok(!JSON.stringify(snapshot).includes(key))
 const restarted=monitor(f)
 assert.equal(restarted.status(key).uncertain,1)
 assert.equal(restarted.decide(model,budget,true).enabled,false)
})
test('K 存储损坏或不可写不得抛出到主进程，也不能默认启用',t=>{
 const f=temp(t)
 fs.writeFileSync(f,'{bad')
 assert.equal(monitor(f).status(key).unavailable,true)
 assert.equal(monitor(f).decide(model,budget,true).paused,true)
 assert.equal(monitor(f).decide(model,budget,false).paused,false)
 const m=monitor(path.join(f,'child'))
 assert.doesNotThrow(()=>m.begin(key,'run','op'))
 assert.equal(m.decide(model,budget).enabled,false)
 assert.equal(m.status(key).unavailable,true)
})
test('K 只统计当前请求的耗时、用量和已知错误类别，解除暂停不抹掉历史',t=>{
 const file=temp(t)
 let time=1000
 const m=monitor(file,()=>time)
 for(const [i,failure] of ['timeouts','unfit','SECRET'].entries()){
   m.begin(key,'run','op'+i)
   m.usage('run','op'+i,i?0:310)
   m.usage('other','op'+i,100)
   time+=150
   m.end('run','op'+i,true,false,failure)
   m.end('run','op'+i,false)
   m.settle('run',()=>[])
 }
 assert.ok(m.status(key).paused)
 m.reset(key)
 const row=monitor(file).status(key)
 assert.deepEqual([row.attempts,row.failed,row.paused,row.meanMs,row.known,row.tokens,row.timeouts,row.unfit],
   [3,3,false,150,1,310,1,1])
 assert.doesNotMatch(fs.readFileSync(file,'utf8'),/SECRET/)
})
test('K 无法归属配置或达到记录上限时暂停试用，现有配置仍可用',t=>{
 const m=monitor(temp(t))
 assert.equal(m.decide({},budget,true).enabled,false)
 for(let i=0;i<64;i++)m.begin(fingerprint({...model,id:String(i)},budget),'r','op'+i)
 assert.ok(m.decide(model,budget,true).paused)
 assert.ok(m.decide({...model,id:'0'},budget,true).enabled)
})
test('L 仅模拟通过或时间流逝均不足以启用，协议与质量必须独立满足',t=>{
 const e={longest:100,attempts:3000,commits:2997,visible:995,expected:1000,recalled:70,recalledTotal:80,
  nativeRecalled:70,nativeRecalledTotal:80,categories:10,jobs:10,nativeJobs:10,passed:9,nativePassed:9,
  tokens:80,cost:80,ms:100,native:{tokens:100,cost:100,ms:100},critical:0,recovery:true,protocol:true,verified:true,
  internalDays:3,invitedDays:7,stagedDays:7,elapsedDays:17,userReview:true}
 assert.deepEqual(readiness(e),[])
 for(const change of [{internalDays:2},{userReview:false},{stagedDays:6},{commits:2996},{critical:1},{verified:false},
   {recalled:69},{passed:8},{cost:81},{ms:101},{protocol:false},{elapsedDays:16}])assert.ok(readiness({...e,...change}).length)
 const m=monitor(temp(t))
 assert.equal(m.decide(model,budget).enabled,false)
 assert.equal(m.decide(model,budget,false).enabled,false)
 assert.equal(m.decide(model,budget,true).enabled,true)
})
