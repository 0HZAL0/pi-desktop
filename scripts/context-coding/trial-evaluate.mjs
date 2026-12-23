// Match charges by hashed request ID. Never save the gateway log itself.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {models,read,save,hash,base} from './trial.mjs'
import {project,evaluate,names} from './projects.mjs'
import {initial,tasks,check} from './suite.mjs'
import {estimatedQuota} from './pricing.mjs'
import {parse} from './handoff.mjs'
import {SessionManager,convertToLlm} from '@earendil-works/pi-coding-agent'
import state from '../../desktop/context-state.cjs'
import recovery from '../../desktop/context-recovery.cjs'
import rollout from '../../desktop/context-rollout.cjs'
const dir=path.resolve('dist/context-real'),cache=path.join(dir,'trial-billing.json')
const get=(...args)=>read(path.join(dir,...args))
const lookup=process.argv.includes('--bills'),publish=process.argv.includes('--export')
const bills=fs.existsSync(cache)?read(cache):{},fresh=new Map()
if(lookup){
 const origin=new URL(base).origin
 assert.equal(new URL(process.env.CUSTOM_LLM_ENDPOINT).origin,origin)
 async function data(route,auth=false){
   const r=await fetch(origin+route,{headers:auth?{Authorization:'Bearer '+process.env.CUSTOM_LLM_API_KEY}:{},
     redirect:'error',signal:AbortSignal.timeout(20000)})
   if(!r.ok)throw Error('Billing status '+r.status+' retry-after '+r.headers.get('retry-after'))
   return (await r.json()).data
 }
 const info=await data('/api/status')
 assert.equal(info.quota_display_type,'USD')
 assert.equal(info.quota_per_unit,500000)
 for(const item of await data('/api/log/token',true)){
   if(item.type===2&&item.request_id)fresh.set(hash(item.request_id),item)
 }
}
const seen=new Set()
const sum=(rows,k)=>rows.reduce((s,r)=>s+r[k],0)
function totals(rows){
 const count=k=>sum(rows,k)
 return {calls:count('calls'),tokens:count('tokens'),input:count('input'),output:count('output'),ms:count('ms'),
   cost:count('cost'),usd:count('cost')/500000,estimated:count('estimated'),unknown:count('unknown'),recovered:count('recovered')}
}
function measure(r){
 return totals(r.requests.filter(t=>t.sent&&t.stop).map(t=>{
   let {totalTokens:tokens,output,cacheRead}=t.usage
   if(t.rid){
     assert.ok(!seen.has(t.rid));seen.add(t.rid)
     const b=fresh.get(t.rid)
     if(b){
       assert.equal(b.model_name,r.id)
       bills[t.rid]={input:b.prompt_tokens,output:b.completion_tokens,quota:b.quota}
     }
   }
   const bill=bills[t.rid]
   if(bill&&tokens)assert.equal(bill.input+bill.output,tokens)
   const recovered=Number(!tokens&&bill?.input+bill?.output>0)
   if(recovered){output=bill.output;tokens=bill.input+output}
   const input=tokens-output
   return {calls:1,tokens,input,output,ms:t.ms,cost:bill?.quota??estimatedQuota(r.id,{input,output,cacheRead}),
     estimated:Number(!bill&&tokens>0),unknown:Number(!bill&&!tokens),recovered}
 }))
}
async function projects(folder,arm){
 const rows=[]
 for(const id of models)for(const [index,name] of names.entries()){
   const d=path.join(dir,folder,id,String(index),arm)
   const r=read(path.join(d,'result.json'))
   assert.equal(r.id,id);assert.equal(r.arm,arm);assert.equal(r.index,index)
   assert.ok(r.finished,'still running '+name)
   const task=project(index),src=fs.readFileSync(path.join(d,'app.js'),'utf8')
   for(const file of ['lib.js','trace.log'])assert.equal(fs.readFileSync(path.join(d,file),'utf8'),task.files[file])
   assert.equal(hash(src),r.hash)
   for(const [i,h] of r.versions.entries())assert.equal(hash(fs.readFileSync(path.join(d,'revision-'+(i+1)+'.txt'))),h)
   const checked=await evaluate(task.files['lib.js'],src,task.hidden)
   assert.equal(checked.passed,r.hidden)
   const required=Object.keys(task.files).every(f=>r.actions.some(a=>a.tool==='read'&&a.file===f&&!a.isError))
   const done=!!(required&&r.status==='public-pass'&&r.hidden===100&&r.public===4&&r.versions.length&&r.actions.some(t=>t.tool==='test'&&t.rev===r.versions.length&&!t.isError))
   assert.equal(done,r.delivered)
   rows.push({id,index,name,arm,digest:r.digest,delivered:done,first:r.first,hidden:r.hidden,status:r.status,writes:r.versions.length,
     reads:r.actions.filter(t=>t.tool==='desktop_context_read').length,edits:sum(r.events,'edits'),checkpoints:sum(r.events,'committed'),
     summaries:r.requests.filter(t=>t.kind==='summary').length,...measure(r)})
 }
 return rows
}
const pi=await projects('projects-j','pi'),first=await projects('projects-j','desktop'),candidate=await projects('projects-final-j','desktop')
for(const [i,r] of pi.entries()){
 assert.equal(r.digest,candidate[i].digest);assert.equal(r.digest,first[i].digest)
}
const protocol=fs.readdirSync(path.join(dir,'protocols-k')).map(f=>{
 const r=get('protocols-k',f)
 return {api:r.api,id:r.id,success:r.ok&&r.requests.length===3&&r.requests.every(t=>t.http===200&&t.stop==='stop'),...measure(r)}
})
const pilot=models.flatMap(id=>['pi','desktop'].map(arm=>measure(get('autonomous-j',id,'0',arm,'result.json'))))
async function development(folder){
 const results=[]
 const score=({passed,total})=>({passed,total})
 for(const id of models)for(const arm of ['pi','desktop']){
   const d=path.join(dir,folder,id,arm)
   const r=read(path.join(d,'result.json'))
   assert.equal(r.id,id);assert.equal(r.arm,arm)
   if(publish)assert.ok(r.finished,folder+' in progress')
   if(!r.finished){results.push({id,arm,partial:true,...measure(r)});continue}
   assert.equal(r.phases.length,tasks.length)
   const phases=[]
   let src=initial
   for(const [i,s] of r.phases.entries()){
     const p=i+1
     assert.equal(s.p,p)
     for(const [j,v] of s.tries.entries()){
       src=read(path.join(d,'phase-'+p+'-'+(j+1)+'.json'))
       assert.equal(hash(JSON.stringify(src)),v.digest)
       assert.deepEqual(score(await check(src,p)),score(v))
     }
     assert.deepEqual(src,read(path.join(d,'phase-'+p+'.json')))
     assert.deepEqual(score(await check(src,p,true)),s.hidden)
     if(p===6)assert.deepEqual(score(await check(src,p,'differential')),s.extra)
     phases.push({p,reason:s.reason,reads:s.reads,writes:s.writes,tries:s.tries.length,hidden:s.hidden,extra:s.extra,
       checkpoints:sum(r.events.filter(e=>e.p===p),'committed'),pages:s.actions?.filter(a=>a.name==='desktop_context_read').length})
   }
   for(const file of Object.keys(initial))assert.equal(src[file],fs.readFileSync(path.join(d,'repo',file),'utf8'))
   const last=phases.at(-1),publicScore=score(await check(src,6))
   const delivered=[publicScore,last.hidden,last.extra].every(t=>t.passed===t.total)&&phases.every(s=>s.reason==='public-pass')
   results.push({id,arm,digest:r.digest,phases,delivered,publicScore,hidden:last.hidden,extra:last.extra,
     checkpoints:sum(r.events,'committed'),rework:phases.reduce((a,s)=>a+Math.max(0,s.tries-1),0),...measure(r)})
 }
 assert.equal(new Set(results.filter(r=>!r.partial).map(r=>r.digest)).size,1)
 return results
}
const earlier=await development('development-j'),final=await development('development-final-j')
const standard=await development('development-default-j')
assert.equal(new Set([...earlier,...final,...standard].filter(r=>!r.partial).map(r=>r.digest)).size,1)
function offline(){
 const opt=(k,f)=>process.argv.find(x=>x.startsWith('--'+k+'='))?.split('=')[1]??f()
 const line=file=>fs.readFileSync(path.join('dist',file+'.log'),'utf8').split(/\r?\n/)[0].trim()
 const folder=opt('sessions',()=>line('i-offline'))
 const independent=read(path.join(opt('stress',()=>line('i-independent2').split(' ')[1]),'evidence.json'))
 const windows={}
 const runs=fs.readdirSync(folder).filter(x=>/^run-\d+\.json$/.test(x))
 assert.ok(runs.length>=30)
 for(const f of runs){
   const r=read(path.join(folder,f))
   assert.equal(f,'run-'+r.seed+'.json')
   assert.equal(r.phases.length,100)
   for(const [j,t] of r.phases.entries())assert.ok(t.p===j+1&&t.retained===t.p&&t.sent===1&&t.committed===1&&t.after<t.before)
 }
 assert.equal(independent.total,independent.completed)
 assert.equal(independent.total,independent.measurements.length)
 assert.ok(independent.total>=3000)
 for(const [i,m] of independent.measurements.entries()){
   assert.ok(m.i===i&&m.before>m.after&&m.after<=m.limit-m.reserve&&m.sent===1)
   windows[m.limit]=(windows[m.limit]??0)+1
 }
 return {sessions:runs.length,sequential:runs.length*100,independent:independent.total,seed:independent.seed,windows}
}
const simulation=offline()
function endurance(i,id,native,standard=false){
 const folder=native?'endurance-pi':standard?'endurance-default':'endurance-i'
 const r=get(folder,'run-'+i+'.json')
 assert.equal(r.id,id)
 const snap=get(folder,'session-'+i+'.json')
 const rounds=r.phases.length
 const interrupted=r.requests.filter(q=>q.sent&&(q.interrupted||q.phase>rounds))
 const rejected=interrupted.filter(q=>[429,403].includes(q.http)&&q.stop==='error')
 if(publish){
   assert.ok(r.requests.every(t=>!t.sent||t.stop),'request in flight')
   assert.ok(rounds===100||rounds>0&&rounds<100&&rejected.at(-1)?.phase===rounds+1&&
     r.requests.at(-1)===rejected.at(-1),'no verified termination')
 }
 const starts=snap.flatMap((e,k)=>e.message?.role==='user'?[k]:[])
 assert.ok(starts.length>=r.phases.length)
 recovery.validate(snap)
 let highest=0
 const metrics=[]
 for(const phase of r.phases){
   const {p,before,after,receipt,committed,sent}=phase
   const end=starts[p]??snap.length
   const group=snap.slice(starts[p-1],end)
   assert.equal(group.filter(e=>e.type==='compaction').length,committed)
   if(!native&&(!standard||sent||committed)){
     const cp=group.find(t=>t.type==='compaction')
     assert.ok(cp.details.desktop.before>cp.details.desktop.after&&before>after&&sent===1&&committed===1)
     assert.equal(group.at(-1).customType,state.type)
   }
   const summaries=r.requests.filter(q=>q.phase===p&&q.sent&&!q.interrupted&&q.kind==='summary')
   assert.equal(summaries.length,sent)
   const incomplete=summaries.filter(q=>q.stop!=='stop').length
   if(!native)assert.equal(incomplete,0)
   const m=SessionManager.inMemory('.',undefined,snap.slice(0,end))
   const history=m.buildSessionProjection().messages
   const wire=JSON.stringify(convertToLlm(native?history:state.protect(history,m.getBranch(),true)))
   const expected=r.phases.slice(0,p).map(t=>t.receipt)
   const retained=expected.filter(x=>wire.includes(x)).length
   assert.ok(expected.includes(receipt)&&retained===phase.retained&&(native||retained===p))
   highest=Math.max(highest,after)
   metrics.push({p,before,after,retained,committed,sent,incomplete})
 }
 for(const c of r.checks){
   const file=path.join(dir,folder,'answer-'+i+'-'+c.p+'.txt')
   let obj
   try{obj=parse(fs.readFileSync(file,'utf8'))}catch{}
   const list=r.phases.slice(0,c.p).map(t=>t.receipt)
   assert.equal(c.recalled,list.filter(x=>Array.isArray(obj?.receipts)&&obj.receipts.includes(x)).length)
   if(!c.miss.includes('receipts'))assert.deepEqual(obj.receipts,list)
 }
 if(publish)assert.deepEqual(r.checks.map(x=>x.p),[20,50,75,100].filter(p=>p<=rounds))
 return {id,rounds,highest,metrics,checks:r.checks,checkpoints:sum(metrics,'committed'),
   rejections:rejected.map(t=>({p:t.phase,http:t.http})),
   visible:sum(metrics,'retained'),expected:sum(metrics,'p'),recalled:sum(r.checks,'recalled'),recalledTotal:sum(r.checks,'p'),
   incomplete:sum(metrics,'incomplete')+interrupted.filter(t=>t.stop!=='stop').length,
   summaries:sum(metrics,'sent')+interrupted.filter(t=>t.kind==='summary').length,...measure(r)}
}
const long=models.map((id,i)=>endurance(i,id,false))
const original=models.map((id,i)=>endurance(i,id,true))
const natural=models.map((id,i)=>endurance(i,id,false,true))
const group=rows=>({...totals(rows),passed:rows.filter(r=>r.delivered).length,first:rows.filter(r=>r.first===100).length,
 hidden:sum(rows,'hidden'),reads:sum(rows,'reads'),checkpoints:sum(rows,'checkpoints'),edits:sum(rows,'edits')})
const groups={pi:group(pi),first:group(first),candidate:group(candidate)}
const matched=pi.flatMap((r,i)=>r.delivered&&candidate[i].delivered?[i]:[])
const paired={pairs:matched.length,pi:group(matched.map(i=>pi[i])),candidate:group(matched.map(i=>candidate[i]))}
const total=totals([...pi,...first,...candidate,...protocol,...long,...original,...natural,...pilot,...earlier,...final,...standard])
if(lookup)save(cache,bills)
const suite=process.argv.find(x=>x.startsWith('--checks='))?.slice(9)
const checks=suite?read(path.join(suite,'checks.json')):[]
const required='unit pipes recovery rpc startup budget boundary tools continuity restore suspend parallel replay verify policy source window transfer desktop'.split(' ')
const regression=required.every(n=>checks.some(c=>c.name===n&&c.status===0&&c.ok))&&checks.length===required.length
if(publish)assert.ok(regression,'pass --checks=dist/context-release-... from the final suite')
const gates=models.map((id,i)=>{
 const rows=arm=>[...(arm==='pi'?pi:candidate).filter(r=>r.id===id),...standard.filter(r=>r.id===id&&r.arm===arm)]
 const base=rows('pi'),next=rows('desktop')
 const pairs=base.flatMap((r,j)=>r.delivered&&next[j].delivered?[j]:[])
 const native=totals(pairs.map(j=>base[j])),current=totals(pairs.map(j=>next[j]))
 const a=natural[i],b=original[i]
 const e={longest:long[i].checkpoints,attempts:a.summaries,commits:a.checkpoints,visible:a.visible,expected:a.expected,
   recalled:a.recalled,recalledTotal:a.recalledTotal,nativeRecalled:b.recalled,nativeRecalledTotal:b.recalledTotal,
   categories:new Set(next.map(r=>r.name).filter(Boolean)).size,jobs:next.length,nativeJobs:base.length,
   passed:next.filter(r=>r.delivered).length,nativePassed:base.filter(r=>r.delivered).length,
   tokens:current.tokens,cost:current.cost,ms:current.ms,native,
   critical:regression?0:null,recovery:regression,protocol:protocol.some(p=>p.id===id&&p.success)&&
     new Set(protocol.filter(p=>p.success).map(p=>p.api)).size===4,
   verified:regression&&a.rounds===100&&b.rounds===100&&long[i].rounds===100&&
     !long[i].checks.at(-1)?.miss.length&&a.checks.at(-1)?.miss.length===0&&
     !current.estimated&&!native.estimated&&!current.unknown&&!native.unknown&&
     final.filter(s=>s.id===id&&s.arm==='desktop').every(s=>s.delivered),
   internalDays:0,invitedDays:0,stagedDays:0,elapsedDays:0,userReview:false}
 // Never count model substitutes toward live reliability or infer calendar
 // exposure from burn-in. This report cannot modify any production default.
 return {id,matched:pairs.length,current,evidence:e,blocked:rollout.readiness(e)}
})
const output={quotaPerUSD:500000,total,pilot:totals(pilot),protocol,simulation,long,original,natural,groups,paired,pi,first,candidate,earlier,final,standard,checks,gates}
console.log(JSON.stringify({groups,total,protocol:protocol.map(r=>r.success),long:long.map(r=>[r.id,r.rounds,r.checks])}))
save(path.join(dir,'trial-preview.json'),output)
if(publish){
 assert.equal(total.estimated,0,'missing bills')
 fs.writeFileSync('docs/context-trial-data.json',JSON.stringify(output,null,2)+'\n')
}
