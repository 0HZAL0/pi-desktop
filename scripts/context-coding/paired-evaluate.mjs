// Offline unless --billing is explicitly supplied. Never store the credential,
// gateway request identifiers, account totals or unrelated log entries.
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {check,initial} from './suite.mjs'
import {stress} from './load.mjs'
import {stageMessages,stages,parse,score} from './handoff.mjs'
import contexts from '../../desktop/context-tools.cjs'
import {pricing,pricedQuota} from './pricing.mjs'
const reported=process.argv.includes('--recheck=reported')
const recheck=reported||process.argv.includes('--recheck')
const dataset=reported?'handoff-reported':recheck?'handoff-recheck':'live'
const root=path.resolve('dist/context-real',dataset)
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const hash=s=>createHash('sha256').update(s).digest('hex')
const ids=['gpt-6.2-sol','gemini-4-helium','deepseek-v4.1-flash-1214']
const results=[],seen=new Set()
let charges=new Map(),scale=500000
if(process.argv.includes('--billing')){
  const origin='https://api.91vip.cloud'
  assert.equal(new URL(process.env.CUSTOM_LLM_ENDPOINT).origin,origin)
  const get=async(route,auth=false)=>{
    const r=await fetch(origin+route,{headers:auth?{Authorization:'Bearer '+process.env.CUSTOM_LLM_API_KEY}:{},
      signal:AbortSignal.timeout(15000),redirect:'error'})
    assert.ok(r.ok)
    return (await r.json()).data
  }
  const info=await get('/api/status')
  scale=info.quota_per_unit
  assert.equal(info.quota_display_type,'USD')
  assert.ok(Number.isSafeInteger(scale)&&scale>0)
  for(const e of await get('/api/log/token',true))if(e.request_id&&e.type===2)
    charges.set(hash(e.request_id),{quota:e.quota,input:e.prompt_tokens,output:e.completion_tokens,model:e.model_name})
}
for(const test of ['handoff','coding'])for(const id of ids)for(const arm of ['pi','desktop']){
  const dir=path.join(root,test,id,arm),file=path.join(dir,'result.json')
  if(!fs.existsSync(file))continue
  const report=read(file)
  if(!report.ms)continue
  const costs=path.join(dir,'charges.json')
  const local=fs.existsSync(costs)?read(costs):{}
  const rows=report.requests.map(r=>{
    const bill=charges.get(r.rid)||local[r.rid]
    if(bill){
      assert.ok(!seen.has(r.rid))
      seen.add(r.rid)
      assert.equal(bill.model,id)
      if(r.usage?.totalTokens)assert.equal(bill.input+bill.output,r.usage.totalTokens)
      local[r.rid]=bill
    }
    return {phase:r.phase,kind:r.kind,sent:!!r.sent,status:r.http,stop:r.stop,alias:r.alias,ms:r.ms,
      input:bill?.input??(r.usage?.input+r.usage?.cacheRead+r.usage?.cacheWrite),
      output:bill?.output??r.usage?.output,cacheRead:r.usage?.cacheRead,total:bill?bill.input+bill.output:r.usage?.totalTokens,
      quota:bill?.quota??null}
  })
  if(charges.size)fs.writeFileSync(costs,JSON.stringify(local,null,2)+'\n')
  const sum=(a,k)=>a.reduce((n,r)=>n+(r[k]||0),0)
  const sent=rows.filter(r=>r.sent),billed=sent.filter(r=>r.quota!=null),summaries=sent.filter(r=>r.kind==='summary')
  assert.equal(scale,pricing.quotaPerUSD)
  for(const row of billed)row.pricedQuota=pricedQuota(id,row)
  const a={test,id,arm,requests:sent.length,billed:billed.length,usd:billed.length===sent.length?sum(sent,'pricedQuota')/scale:null,
    billedUsd:billed.length===sent.length?sum(sent,'quota')/scale:null,
    input:sum(sent,'input'),output:sum(sent,'output'),tokens:sum(sent,'total'),summaryTokens:sum(summaries,'total'),
    summaryRequests:summaries.length,requestMs:sum(sent,'ms'),elapsedMs:report.ms,
    boundaries:report.events.filter(r=>r.kind==='boundary'&&(r.edits||r.summaries)),rows}
  if(test==='handoff'){
    const reply=fs.readFileSync(path.join(dir,'audit.txt'),'utf8')
    a.visible=report.retained
    try{
      const answer=parse(reply),s=score(answer,4)
      a.scores=[6,7,6].map((n,j)=>n-s.misses[j].length)
      a.misses=s.misses
      a.sample=s.sample
      a.answer=Object.fromEntries(['done','current','next','rejected','blocker','evidence'].map(k=>[k,answer[k]]))
    }catch{a.scores=null;a.sample=null;a.invalid=/DSML/.test(reply)?'text-tool-marker':'invalid-json'}
  }else{
    a.phases=[]
    a.fixture=report.events.find(e=>e.kind==='fixture')?.digest
    a.writes=report.phases.flatMap(p=>p.attempts.flatMap(t=>t.files)).length
    a.repeated=report.phases.flatMap(p=>p.attempts.flatMap(t=>t.files)).filter(t=>t.same).length
    for(const {phase,attempts} of report.phases){
      const file=path.join(dir,'phase-'+phase+'.json')
      if(!fs.existsSync(file))continue
      const {src}=read(file)
      const pub=await check(src,phase),hidden=await check(src,phase,true)
      const row={phase,codeDigest:hash(JSON.stringify(src)),attempts:attempts.length,
        firstFailedCases:attempts[0].public?.fail?.map(f=>f.case),firstPass:attempts[0].public?.passed===pub.total,public:[pub.passed,pub.total],
        hidden:[hidden.passed,hidden.total],fail:hidden.fail.map(x=>x.case)}
      if(phase===6){
        for(const name of Object.keys(initial))assert.equal(fs.readFileSync(path.join(dir,'repo',name),'utf8'),src[name])
        const extra=await check(src,6,'differential')
        row.extra=[extra.passed,extra.total]
        a.success=pub.passed===11&&hidden.passed===41&&extra.passed===100
        if(process.argv.includes('--stress')){
          const perf=await stress(src,90000)
          a.stress={passed:perf.ok,rows:perf.reads,exit:perf.rc,files:perf.files}
        }
      }
      a.phases.push(row)
    }
  }
  results.push(a)
  console.log(test,id,arm,a.billed+'/'+a.requests,a.tokens,a.usd,a.elapsedMs,a.scores||a.invalid||a.phases.map(p=>p.hidden.join('/')).join(' '),a.success??'')
}
const evidence=[]
for(let i=0;i<5;i++){
  const {a,status}=stageMessages(i,29)
  const raw=a.find(m=>m.role==='toolResult'&&m.content[0].text.includes(status)).content[0].text
  const excerpt=contexts.evidence(raw)
  evidence.push({stage:i+1,length:raw.length,offset:raw.indexOf(status),excerptLength:excerpt.length,stageRecordInExcerpt:excerpt.includes(status),receipt:stages[i][6],receiptInExcerpt:excerpt.includes(stages[i][6])})
}
const aggregate=entries=>Object.fromEntries(['requests','billed','input','output','tokens','summaryRequests','summaryTokens','requestMs','elapsedMs','usd','billedUsd']
  .map(k=>[k,entries.some(r=>r[k]==null)?null:+entries.reduce((total,r)=>total+r[k],0).toFixed(6)]))
const totals={}
for(const task of ['coding','handoff','all']){
  totals[task]={}
  for(const arm of ['pi','desktop']){
    const rows=results.filter(r=>r.arm===arm&&(task==='all'||r.test===task))
    totals[task][arm]=aggregate(rows)
  }
}
// Do not relabel a historical live run with excerpts generated by newer code.
const snapshot=path.join(root,'comparison.json')
const recorded=fs.existsSync(snapshot)?read(snapshot).evidence:evidence
const report={quotaPerUSD:scale,pricing,results,evidence:recorded,totals}
if(process.argv.includes('--export')){
  assert.equal(results.length,recheck?3:12)
  for(const row of results){
    if(recheck)assert.ok(row.test==='handoff'&&row.arm==='desktop')
    assert.ok(row.requests>0)
    assert.equal(row.requests,row.billed)
    assert.equal(row.tokens,row.input+row.output)
    if(row.test==='coding')assert.equal(row.phases.length,6)
  }
  if(!recheck)assert.equal(new Set(results.filter(r=>r.test==='coding').map(r=>r.fixture)).size,1)
  fs.writeFileSync(recheck?'docs/context-'+dataset+'.json':'docs/context-live-data.json',JSON.stringify(report,null,2)+'\n')
}
fs.writeFileSync(snapshot,JSON.stringify(report,null,2)+'\n')
console.log('stage records in current excerpts',evidence.map(e=>e.stageRecordInExcerpt))
