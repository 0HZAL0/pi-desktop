// Offline replay. The raw session files are private, the export only contains task metrics.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {SessionManager,convertToLlm} from '@earendil-works/pi-coding-agent'
import state from '../../desktop/context-state.cjs'
import policy from '../../desktop/context-policy.cjs'
import {pricing,pricedQuota,estimatedQuota} from './pricing.mjs'
import {parse} from './handoff.mjs'
import {cases,expected,stage,inspect,verify,checkpoints,releaseChecks} from './long-task.mjs'
const root=path.resolve('dist/context-real')
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
const hash=x=>createHash('sha256').update(x).digest('hex')
const seen=new Set(),results=[],pilot=[],ids=['gpt-6.2-sol','gemini-4-helium','deepseek-v4.1-flash-1214']
const save=process.argv.includes('--export')
const release=process.argv.includes('--release')
const through=Number(process.argv.find(a=>a.startsWith('--through='))?.slice(10)??(release?20:12))
const allowEstimate=release&&process.argv.includes('--estimate')
const samples=release?releaseChecks:checkpoints
const data=items=>{
 const sum=k=>items.reduce((a,b)=>a+b[k],0)
 return {requests:items.length,input:sum('input'),output:sum('output'),tokens:sum('input')+sum('output'),
  usd:sum('pricedQuota')/pricing.quotaPerUSD,billedUsd:items.some(x=>x.estimated)?null:sum('quota')/pricing.quotaPerUSD,
  ...(release?{estimatedRequests:items.filter(x=>x.estimated).length}:{}),ms:sum('ms'),summaryRequests:items.filter(x=>x.kind==='summary').length,
  summaryTokens:items.filter(x=>x.kind==='summary').reduce((a,b)=>a+b.input+b.output,0)}
}
const strip=rows=>rows.map(({timestamp,model,...m})=>m)
for(const id of ids)for(const arm of ['pi','desktop'])for(const folder of release?
 (arm==='pi'?['pi-20']:['release-20','candidate-20']):['long-live','long-12']){
 const dir=path.join(root,folder,id,arm)
 const r=read(path.join(dir,'result.json'))
 assert.equal(r.id,id);assert.equal(r.arm,arm)
 const pre=folder==='long-live'||folder==='release-20'
 const requests=r.requests.filter(t=>t.sent&&(pre||t.phase<=through)).map(t=>{
  if(t.rid){assert(!seen.has(t.rid));seen.add(t.rid)}
  assert.ok(t.bill||allowEstimate||!t.usage?.totalTokens&&t.http!==200)
  if(release)assert.ok(t.rid&&t.http===200&&t.usage?.totalTokens>0&&!t.assisted)
  const {input=0,output=0,quota=0}=t.bill??(allowEstimate?{input:t.usage.totalTokens-t.usage.output,output:t.usage.output}:{})
  const cacheRead=t.usage?.cacheRead??0
  const priced=t.bill?pricedQuota(id,{input,output,cacheRead,quota}):allowEstimate?estimatedQuota(id,{input,output,cacheRead}):0
  if(t.bill&&!pre&&t.phase>=10&&id===pricing.model)assert.equal(priced,quota)
  if(t.usage?.totalTokens)assert.equal(input+output,t.usage.totalTokens)
  assert.ok(t.ms>=0)
  return {phase:t.phase,kind:t.kind,http:t.http,alias:t.alias,previous:t.previous,stop:t.stop,ms:t.ms,assisted:!!t.assisted,
   input,output,quota:!t.bill&&allowEstimate?null:quota,pricedQuota:priced,billed:!!t.bill,cacheRead,textEstimate:t.textEstimate,
   ...(release?{estimated:!t.bill}:{})}
 })
 if(pre&&!release){
  pilot.push({id,arm,requests,committed:r.phases.length===1})
  continue
 }
 const snapshot=read(path.join(dir,'session.json'))
 const events=r.events.filter(e=>e.kind==='boundary'&&e.summaries===1)
 const metrics=[]
 const entries=snapshot.entries
 const points=entries.flatMap((e,i)=>e.type==='compaction'?[i]:[])
 const n=pre?r.phases.length:through
 assert.ok(points.length>=n&&r.phases.length>=n)
 if(save)assert.equal(points.length,n)
 let start=1
 for(let p=1;p<=n;p++){
  const i=points[p-1],phase=r.phases[p-1],entry=entries[i]
  const actual=strip(entries.slice(start,i).filter(e=>e.type==='message').map(x=>x.message))
  const fixture=strip(stage(p,{api:'openai-completions',provider:'probe',id}))
  assert.deepEqual(actual,fixture)
  assert.equal(phase.digest,hash(JSON.stringify(fixture)))
  const summary=fs.readFileSync(path.join(dir,'summary-'+p+'.txt'),'utf8')
  assert.equal(entry.summary,summary)
  const eventsBefore=entries.slice(0,i+1)
  const manager=SessionManager.inMemory('.',undefined,eventsBefore)
  const raw=manager.buildSessionProjection().messages
  const history=JSON.stringify(convertToLlm(arm==='pi'?raw:state.protect(raw,manager.getBranch(),true)))
  const {receipts}=expected(p)
  const visible=receipts.filter(x=>history.includes(x))
  assert.deepEqual(visible,phase.observed)
  const rows=requests.filter(t=>t.phase===p)
  const summaries=rows.filter(t=>t.kind==='summary')
  if(release){
   assert.equal(summaries.length,1)
   assert.equal(rows.length,1+Number(samples.includes(p)))
   assert.ok(events[p-1].after<events[p-1].before)
   if(arm==='desktop'){
    const {before,after}=entry.details.desktop
    assert.ok(after<before&&after<=policy.bounds({limit:r.limit,reserve:4096}).safe)
    assert.equal(entries[i+1].customType,state.type)
    assert.equal(entries[i+1].data.throughEntryId,entry.details.desktop.throughEntryId)
   }
  }
  assert.ok(summaries.length>0&&summaries.at(-1).stop==='stop')
  for(const s of summaries)s.committed=s===summaries.at(-1)
  assert.equal(summaries.at(-1).previous,p!==1)
  const m={p,digest:phase.digest,fixtureChars:phase.chars,toolChars:fixture.filter(m=>m.role==='toolResult').reduce((n,m)=>n+m.content[0].text.length,0),visible:visible.length,missingFromView:receipts.filter(x=>!visible.includes(x)),
   summaryReceipts:receipts.filter(x=>summary.includes(x)).length,summaryChars:summary.length,
   edits:events[p-1].edits,rawTokens:events[p-1].rawTokens,after:events[p-1].after,assisted:summaries.some(x=>x.assisted),
   ...data(rows),cumulative:data(requests.filter(t=>t.phase<=p))}
  if(samples.includes(p)){
   assert.equal(rows.filter(t=>t.kind==='audit').length,1)
   const reply=fs.readFileSync(path.join(dir,'answer-'+p+'.txt'),'utf8')
   let obj
   try{obj=parse(reply)}catch{}
   const score=inspect(obj,p),code=await verify(obj?.code,p)
   assert.deepEqual({p,valid:!!obj,...score,code},r.checks.find(c=>c.p===p))
   m.check={...score,valid:!!obj,invalid:obj?undefined:/DSML/.test(reply)?'read-marker':'invalid-json',score:22-score.missing.length,code,codeHash:obj?.code?hash(JSON.stringify(obj.code)):null,
    missingReceipts:receipts.filter(x=>!Array.isArray(obj?.receipts)||!obj.receipts.includes(x))}
   // Sensitivity check only. The original primary score above stays frozen.
   if(obj?.code&&code.passed<code.total){
     const e=expected(p)
     const alternative=cases(p).map(({input})=>{
       const eligible=input.filter(x=>x.status===e.status&&x.amount_fen>=e.minimum)
       const winners=eligible.filter((x,j)=>!eligible.some((y,k)=>x.ticket===y.ticket&&
         (y.revision>x.revision||y.revision===x.revision&&k>j)))
       winners.sort((a,b)=>(p>=8?b.amount_fen-a.amount_fen:0)||(a.ticket<b.ticket?-1:1))
       return {input,result:winners.map(x=>e.columns.map(key=>x[key]))}
     })
     m.check.filterFirstDiagnostic=await verify(obj.code,p,alternative)
   }
  }
  metrics.push(m)
  start=i+1
 }
 const group=pre?pilot:results
 group.push({id,arm,metrics,requests,total:data(requests)})
 console.log(id,arm,pre?'pilot':'main',metrics.map(m=>m.visible).join('/'),metrics.filter(m=>m.check).map(m=>[m.check.score,m.check.receipts,m.check.code.passed].join(':')).join(' '),data(requests).tokens,data(requests).usd)
}
for(let i=0;i<through;i++)assert.equal(new Set(results.map(r=>r.metrics[i].digest)).size,1)
const groups={}
for(const arm of ['pi','desktop']){
 const subset=results.filter(r=>r.arm===arm)
 const stats=subset.flatMap(r=>r.requests)
 const rounds=Array.from({length:through},(_,j)=>{
  const p=j+1,items=subset.map(r=>r.metrics[j]),checks=items.map(x=>x.check).filter(Boolean)
  const sum=(a,key)=>a.reduce((s,v)=>s+v[key],0)
  return {p,visible:sum(items,'visible'),summaryChars:sum(items,'summaryChars'),...data(stats.filter(r=>r.phase===p)),cumulative:data(stats.filter(r=>r.phase<=p)),
   check:checks.length?{score:sum(checks,'score'),recalled:sum(checks,'receipts'),code:sum(checks.map(c=>c.code),'passed'),
    delivered:checks.filter(c=>c.code.passed===100).length,perfect:checks.filter(c=>c.score===22).length}:undefined}
 })
 groups[arm]={total:data(stats),rounds}
}
const out={quotaPerUSD:pricing.quotaPerUSD,pricing,pilot,pilotTotal:data(pilot.flatMap(r=>r.requests)),results,groups,total:data(results.flatMap(r=>r.requests))}
if(release){
 const id=pricing.model
 const dir=path.join(root,'closed-probe-8',id,'desktop')
 if(fs.existsSync(path.join(dir,'result.json'))){
   const diagnostic=read(path.join(dir,'result.json'))
   const original=read(path.join(root,'candidate-20',id,'desktop','result.json'))
   assert.equal(diagnostic.requests[0].digest,original.requests.find(t=>t.kind==='audit'&&t.phase===8).digest)
   assert.equal(diagnostic.checks.length,3)
   const rows=[]
   for(const [i,check] of diagnostic.checks.entries()){
     const t=diagnostic.requests[i]
     assert.ok(t.http===200&&t.rid&&!seen.has(t.rid))
     seen.add(t.rid)
     const variant=['control','choice-none','explicit'][i]
     assert.equal(check.variant,variant)
     const raw=fs.readFileSync(path.join(dir,variant+'.txt'),'utf8')
     let obj
     try{obj=parse(raw)}catch{}
     const score=inspect(obj,8),code=await verify(obj?.code,8)
     assert.deepEqual(check,{probe:8,variant,valid:!!obj,marker:/DSML/.test(raw),...score,code})
     const {totalTokens,output,cacheRead}=t.usage,input=totalTokens-output
     const priced=estimatedQuota(id,{input,output,cacheRead})
     if(t.bill)assert.deepEqual(t.bill,{input,output,quota:priced})
     else assert.ok(allowEstimate)
     rows.push({variant,phase:8,kind:'audit',score:22-score.missing.length,passed:code.passed,input,output,cacheRead,
       ms:t.ms,estimated:!t.bill,quota:t.bill?.quota??null,pricedQuota:priced})
   }
   out.diagnostic={rows,total:data(rows)}
 }
}
console.log(JSON.stringify({pilot:out.pilotTotal,pi:groups.pi.total,desktop:groups.desktop.total}))
if(save){
 assert.equal(through,release?20:12)
 fs.writeFileSync(release?'docs/context-release-h-data.json':'docs/context-long-data.json',JSON.stringify(out,null,2)+'\n')
}
if(process.argv.includes('--preview'))fs.writeFileSync(path.join(root,release?'release-preview.json':'long-preview.json'),JSON.stringify(out))
