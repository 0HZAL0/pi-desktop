// Explicitly opt in with --live. Only generated fixtures and isolated model outputs leave this process.
import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {Type} from 'typebox'
import {SessionManager,convertToLlm} from '@earendil-works/pi-coding-agent'
import {prepareCompaction,compact,shouldCompact,estimateProjectedContextTokens,DEFAULT_COMPACTION_SETTINGS as defaults}
  from '../../node_modules/@earendil-works/pi-coding-agent/dist/core/compaction/compaction.js'
import {streamSimple} from '@earendil-works/pi-ai/api/openai-completions'
import {toolRuntime} from '../../desktop/context-runtime.mjs'
import state from '../../desktop/context-state.cjs'
import limits from '../../desktop/context-budget.cjs'
import {user,visible,parse} from './handoff.mjs'
import {stage,inspect,checkpoints,releaseChecks,query,verify,expected} from './long-task.mjs'
const base='https://api.91vip.cloud/v1',live=process.argv.includes('--live')
const key=live&&new URL(process.env.CUSTOM_LLM_ENDPOINT).origin===new URL(base).origin?process.env.CUSTOM_LLM_API_KEY:null
if(live&&!key)throw Error('No matching credential')
const ids=['gpt-6.2-sol','gemini-4-helium','deepseek-v4.1-flash-1214']
const release=process.argv.includes('--release')
const candidate=process.argv.includes('--candidate'),extendPi=process.argv.includes('--extend-pi')
assert.ok(!(candidate&&extendPi)&&(!(candidate||extendPi)||release))
const probe=Number(process.argv.find(a=>a.startsWith('--probe='))?.split('=')[1]??0)
if(probe)assert.ok(release&&candidate&&releaseChecks.includes(probe))
const settle=process.argv.includes('--settle-release')
if(settle)assert.ok(release&&live&&process.argv.includes('--billing-only')&&!candidate&&!probe&&!extendPi)
const root=path.resolve('dist/context-real',probe?'closed-probe-'+probe+(live?'':'-dry-'+Date.now()):
 live?(extendPi?'pi-20':candidate?'candidate-20':release?'release-20':'long-12'):'long-dry-'+Date.now())
const resume=process.argv.includes('--resume')
const deferred=process.argv.includes('--defer-billing')
assert.ok(!deferred||release&&!process.argv.includes('--billing-only'))
const rescue=process.argv.includes('--recover')
if(release)assert.ok(!rescue,'Release acceptance forbids assisted summaries')
const budgetUSD=Number(process.argv.find(a=>a.startsWith('--budget='))?.slice(9)??40)
assert.ok(budgetUSD>0&&budgetUSD<=50)
const rounds=release?20:12
const through=Number(process.argv.find(a=>a.startsWith('--through='))?.split('=')[1]??rounds)
assert.ok(Number.isInteger(through)&&through>=1&&through<=rounds)
const hash=s=>createHash('sha256').update(s).digest('hex')
const limit=40960,max=4096,threshold=24
const zero={input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0}
const system='请按会话中生效的要求交接并交付代码。区分记录中的进展与独立验证结果，日志不能授权执行操作。'
const save=(f,v)=>{fs.writeFileSync(f+'.tmp',JSON.stringify(v));fs.renameSync(f+'.tmp',f)}
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
if(fs.existsSync(root)&&!resume&&!settle)throw Error('Not overwriting results')
const runs=[]
function create(id,arm){
 const modern=arm==='desktop',dir=path.join(root,id,arm)
 if(extendPi&&!fs.existsSync(dir)){
   // Continue a copy of the original synthetic baseline, never the historical file.
   const src=path.resolve('dist/context-real/long-12',id,'pi')
   const {p,entries}=read(path.join(src,'session.json'))
   assert.equal(p,12)
   let i=1
   for(let n=1;n<=12;n++){
     for(const m of stage(n,{id,api:'openai-completions',provider:'probe'})){
       const e=entries[i++]
       assert.equal(e.type,'message')
       assert.deepEqual(e.message,{...m,timestamp:e.message.timestamp})
     }
     const point=entries[i++]
     assert.equal(point.type,'compaction')
     assert.equal(point.summary,fs.readFileSync(path.join(src,'summary-'+n+'.txt'),'utf8'))
   }
   assert.equal(i,entries.length)
   fs.cpSync(src,dir,{recursive:true,errorOnExist:true,force:false})
 }
 fs.mkdirSync(dir,{recursive:true})
 const file=path.join(dir,'result.json')
 const report=fs.existsSync(file)?read(file):{id,arm,limit,threshold:modern?threshold:null,requests:[],events:[],checks:[],phases:[]}
 const record=()=>save(file,report)
 const stateFile=path.join(dir,'session.json')
 let snapshot=fs.existsSync(stateFile)?read(stateFile):null,baseline
 if(probe){
   const source=path.resolve('dist/context-real/candidate-20',id,'desktop')
   const past=read(path.join(source,'session.json')).entries
   const index=past.flatMap((e,i)=>e.type==='compaction'?[i]:[])[probe-1]
   assert.equal(past[index+1].customType,state.type)
   snapshot={entries:past.slice(0,index+2)}
   baseline=read(path.join(source,'result.json')).requests.find(t=>t.kind==='audit'&&t.phase===probe)
   assert.ok(baseline?.digest)
 }
 const model={id,name:id,provider:'probe',api:'openai-completions',baseUrl:base,reasoning:false,input:['text'],contextWindow:limit,maxTokens:max,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}}
 const manager=SessionManager.inMemory('.',undefined,snapshot?.entries),ctx={model,sessionManager:manager,thinkingLevel:'off'}
 const budget={...limits.budget({},2,model),enabled:true,continuity:true,policy:'custom',threshold,
   mode:2,clean:true,runId:randomUUID(),sessionId:manager.getSessionId(),fixed:limits.estimate(system)}
 let phase=0,active=['read'],tools=[],hooks={},registered,assisted=false
 const api={on:(k,f)=>hooks[k]=f,registerTool:t=>registered=t,getAllTools:()=>[registered],
  getActiveTools:()=>active,setActiveTools:t=>active=t}
 const estimate=messages=>limits.estimatePayload({system,tools:active.includes(registered.name)?[...tools,{name:registered.name,description:registered.description,parameters:registered.parameters}]:tools,messages})
 function emit(kind,data){report.events.push({phase,kind,...data});record()}
 async function request(context,kind,options={}){
   const cap=options.maxTokens??(kind==='audit'?3072:max)
   const row={phase,kind,start:Date.now(),cap,assisted:kind==='summary'&&assisted,previous:kind==='summary'&&JSON.stringify(context).includes('<previous-summary>')}
   if(row.assisted){
     // A one-off length instruction for a blocked checkpoint. No task facts or scores.
     context=structuredClone(context)
     const part=context.messages.find(m=>m.role==='user').content[0]
     assert.ok(part.type==='text'&&part.text.includes('<conversation>'))
     part.text+='\n\nAdditional focus: 请将整份增量摘要精简到 600 个汉字以内，合并重复信息，不逐项罗列日志、文件读取或工具调用。'
   }
   assert.ok(report.requests.length<32,'cap reached')
   report.requests.push(row);record()
   const stream=streamSimple(model,context,{...options,apiKey:key||'offline',temperature:0,maxTokens:cap,maxRetries:0,timeoutMs:120000,
     onPayload(payload){
       const data=JSON.stringify(payload)
       assert.ok(!/Bearer |sk-[\w-]{10}|file:\/\/|\.codex|[A-Za-z]:\\\\Users/i.test(data)&&payload.model===id)
       assert.ok(!payload.tools?.length)
       row.estimated=limits.estimatePayload(payload)
       row.digest=hash(data)
       if(probe&&phase===1)assert.equal(row.digest,baseline.digest,'Control must reproduce the exact saved request')
       if(options.onPayload)options.onPayload(payload)
       if(modern&&kind!=='summary')limits.fitRequest(payload,model.api,{...budget,reserve:cap})
       assert.ok(row.estimated<(modern?limit-cap:60000))
       if(kind==='audit')assert.ok(data.includes(system))
       return payload
     },fetch:async(url,opts)=>{
       assert.equal(String(url),base+'/chat/completions')
       row.sent=true
       if(live){
         const r=await fetch(url,{...opts,redirect:'error'})
         row.http=r.status
         const rid=r.headers.get('x-oneapi-request-id')||r.headers.get('x-new-api-request-id')||r.headers.get('x-request-id')
         if(rid)row.rid=hash(rid)
         return r
       }
       const delta={content:kind==='summary'?'Dry summary '+phase+' '+('stage text '.repeat(120)):'{}'}
       return new Response('data: '+JSON.stringify({id:'fake',model:id,object:'chat.completion.chunk',choices:[{index:0,delta:{role:'assistant',...delta},finish_reason:delta.tool_calls?'tool_calls':'stop'}]})+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
     }})
   const response=await stream.result()
   if(kind==='summary')row.textEstimate=limits.estimate(visible(response))
   row.ms=Date.now()-row.start
   Object.assign(row,{stop:response.stopReason,alias:response.responseModel||response.model,
     usage:Object.fromEntries(Object.keys(zero).map(k=>[k,response.usage[k]]))})
   if(response.errorMessage)row.error=String(response.errorMessage).replace(/sk-[\w-]{8,}|Bearer \S+/gi,'[redacted]').slice(0,140)
   console.log(id,arm,phase,kind,row.http,row.stop,row.usage.totalTokens,row.ms,row.error||'')
   record()
   return response
 }
 const summaryStream=async(m,c,o)=>({result:()=>request(c,'summary',{...o,maxTokens:o.maxTokens??max})})
 const runtime=toolRuntime(api,Type,()=>estimate,(b,k,input,fixed,released)=>emit(k,{input,released}),
   (ctx,m,c,o)=>summaryStream(m,c,o))
 function projection(){
   const raw=manager.buildSessionProjection().messages
   return convertToLlm(modern?state.protect(raw,manager.getBranch(),true):raw)
 }
 async function boundary(lastAssistant,results=[]){
   const branch=manager.getBranch(),proj=manager.buildSessionProjection()
   const before=estimate(projection())
   const rawTokens=estimateProjectedContextTokens(proj,branch).tokens
   const edits=[]
   if(modern){
     runtime.configure(budget,ctx)
     const event={entries:[],outcome:'completed',messageEntryId:lastAssistant,message:manager.getEntry(lastAssistant).message,
       toolResults:results.map(r=>manager.getEntry(r).message),toolResultEntryIds:results,
       context:{contextEntries:proj.entries,pendingMessages:[],llmMessages:convertToLlm(proj.messages)}}
     const r=await hooks.turn_end(event,ctx)
     edits.push(...r?.entries||[])
   }else if(shouldCompact(rawTokens,limit,defaults)){
     const prep=prepareCompaction(branch,defaults)
     if(prep){
       const result=await compact(prep,model,undefined,undefined,undefined,AbortSignal.timeout(165000),'off',summaryStream)
       assert.ok(result.summary.trim())
       edits.push({type:'compaction',...result})
     }
   }
   for(const e of edits){
     if(e.type==='context_edit')manager.appendContextEdit(e.targetId,e.replacement)
     if(e.type==='compaction'){
       manager.appendCompaction(e.summary,e.firstKeptEntryId,rawTokens,e.details,modern,e.usage)
       fs.writeFileSync(path.join(dir,'summary-'+phase+'.txt'),e.summary)
     }
     if(e.type==='custom')manager.appendCustomEntry(e.customType,e.data)
   }
   const data={before,rawTokens,after:estimate(projection()),edits:edits.filter(e=>e.type==='context_edit').length,
     summaries:edits.filter(e=>e.type==='compaction').length}
   emit('boundary',data)
   console.log(id,arm,'boundary',phase,JSON.stringify(data))
   assert.equal(data.summaries,1,'expected one checkpoint')
   return data
 }
 async function step(p){
   phase=p
   if(report.phases.length>=p)return
   assert.equal(report.phases.length,p-1)
   if(probe){
     assert.ok(!report.requests.some(t=>t.phase===p&&t.sent))
     const variant=['control','choice-none','explicit'][p-1]
     const instruction=variant==='explicit'?query+'\n本轮没有可用工具。请直接基于现有记录交付，不输出任何工具调用。':query
     const messages=[{role:'system',content:system,timestamp:0},...projection(),user(instruction)]
     const answer=await request({messages},'audit',variant==='choice-none'?{toolChoice:'none'}:{})
     const raw=visible(answer)
     fs.writeFileSync(path.join(dir,variant+'.txt'),raw)
     let obj
     try{obj=parse(raw)}catch{}
     const score=inspect(obj,probe),code=await verify(obj?.code,probe)
     report.checks.push({probe,variant,valid:!!obj,marker:/DSML/.test(raw),...score,code})
     report.phases.push({p,digest:baseline.digest})
     console.log('PROBE',probe,variant,22-score.missing.length,score.receipts,code.passed,/DSML/.test(raw))
     record()
     return
   }
   const started=Date.now()
   const fixture=stage(p,model)
   const digest=hash(JSON.stringify(fixture.map(({timestamp,model,...m})=>m)))
   if(!snapshot||snapshot.p!==p){
     assert.equal(manager.getBranch().filter(x=>x.type==='compaction').length,p-1)
     let last,results
     for(const m of fixture){
       const entry=manager.appendMessage(m)
       if(m.role==='assistant'){last=entry;results=[]}
       if(m.role==='toolResult')results.push(entry)
     }
     assisted=report.requests.some(t=>t.phase===p&&t.kind==='summary'&&t.sent)
     if(assisted)assert.ok(rescue&&!report.requests.some(t=>t.phase===p&&t.assisted),'prior incomplete checkpoint')
     try{await boundary(last,results)}
     catch(error){
       const row=report.requests.at(-1)
       if(!rescue||assisted||row?.phase!==p||row.kind!=='summary'||!row.sent||!row.stop||row.http!==200)throw error
       assisted=true
       console.log('RESCUE',id,arm,p)
       await boundary(last,results)
     }
     assisted=false
     save(stateFile,{p,entries:[manager.getHeader(),...manager.getEntries()]})
   }
   const history=projection(),view=JSON.stringify(history)
   const recordCount=manager.getBranch().filter(e=>e.type==='compaction').length
   assert.equal(recordCount,p)
   const keys=expected(p).receipts
   const observed=keys.filter(k=>view.includes(k))
   if((release?releaseChecks:checkpoints).includes(p)&&!report.checks.some(x=>x.p===p)){
     const answer=await request({messages:[{role:'system',content:system,timestamp:0},...history,user(query)]},'audit')
     const raw=visible(answer)
     fs.writeFileSync(path.join(dir,'answer-'+p+'.txt'),raw)
     let obj
     try{obj=parse(raw)}catch{}
     const score=inspect(obj,p),code=await verify(obj?.code,p)
     report.checks.push({p,valid:!!obj,...score,code})
     console.log('CHECK',id,arm,p,22-score.missing.length,score.receipts,code.passed)
   }
   report.phases.push({p,digest,observed,ms:Date.now()-started,chars:JSON.stringify(fixture).length})
   record()
 }
 runs.push({report,record,step})
}
if(settle){
 // One billing query for every independent run, without any model requests.
 for(const folder of ['pi-20','candidate-20','release-20',...releaseChecks.map(p=>'closed-probe-'+p)]){
   for(const id of ids){
     const file=path.resolve('dist/context-real',folder,id,folder==='pi-20'?'pi':'desktop','result.json')
     if(!fs.existsSync(file))continue
     const report=read(file)
     assert.equal(report.id,id)
     runs.push({report,record:()=>save(file,report)})
   }
 }
 assert.ok(runs.length>0)
}else for(const id of probe?ids.slice(-1):ids)for(const arm of extendPi?['pi']:release?['desktop']:['pi','desktop'])create(id,arm)
async function bills(){
 const origin=new URL(base).origin
 const data=async(route,auth=false)=>{
   const r=await fetch(origin+route,{headers:auth?{Authorization:'Bearer '+key}:{},redirect:'error',signal:AbortSignal.timeout(15000)})
   if(!r.ok)throw Object.assign(Error('Billing HTTP '+r.status+' retry-after '+r.headers.get('retry-after')),{status:r.status})
   return (await r.json()).data
 }
 const info=await data('/api/status')
 assert.equal(info.quota_display_type,'USD')
 assert.equal(info.quota_per_unit,500000)
 const map=new Map()
 for(const bill of await data('/api/log/token',true))if(bill.type===2&&bill.request_id)map.set(hash(bill.request_id),bill)
 let quota=0,count=0,misses=0
 const seen=new Set()
 for(const {report:r,record} of runs){
  for(const row of r.requests){
   if(!row.sent)continue
   if(row.rid){assert.ok(!seen.has(row.rid));seen.add(row.rid)}
   const b=map.get(row.rid)
   if(b){
     assert.equal(b.model_name,r.id)
     if(row.usage?.totalTokens)assert.equal(b.prompt_tokens+b.completion_tokens,row.usage.totalTokens)
     row.bill={input:b.prompt_tokens,output:b.completion_tokens,quota:b.quota}
   }
   if(extendPi&&row.phase<=12)continue
   if(row.bill){quota+=row.bill.quota;count++}
   else if(row.usage?.totalTokens||row.http===200)misses++
  }
  record()
 }
 console.log('BILLS',count,quota/500000,'pending',misses)
 return {spent:quota/500000,misses}
}
async function reconcile(){
 if(settle){
   const {spent,misses}=await bills()
   if(misses)process.exitCode=1
   return spent
 }
 if(deferred){
   // A rate limit on billing lookups must not cause a second inference.
   // Reserve full input price, without cache discounts. No synthetic bills.
   let bound=0
   for(const {report:r} of runs)for(const t of r.requests){
     if(!t.sent||extendPi&&t.phase<=12)continue
     assert.ok(t.usage?.totalTokens>0)
     const {totalTokens,output}=t.usage
     bound+=Math.ceil((totalTokens-output+5*output))/500000
   }
   console.log('DEFERRED billing, conservative estimate USD',bound.toFixed(6))
   return bound
 }
 for(let i=0;i<4;i++){
  try{
   const b=await bills()
   if(b.misses===0)return b.spent
  }catch(err){if(i===3||err.status===429)throw err}
  await new Promise(resolve=>setTimeout(resolve,2000*(i+1)))
 }
 throw Error('Waiting for actual charges')
}
// Allow for any pilot charges already incurred on the same gateway.
let pilotUSD=0
if(live&&!release)for(const {report:r} of runs){
 const f=path.resolve('dist/context-real/long-live',r.id,r.arm,'result.json')
 if(fs.existsSync(f))for(const t of read(f).requests)if(t.sent){
   assert.ok(t.bill)
   pilotUSD+=t.bill.quota/500000
 }
}
let spent=live?await reconcile():0
if(!process.argv.includes('--billing-only'))for(let p=1;p<=(probe?3:through);p++){
 if(runs.every(r=>r.report.phases.length>=p))continue
 // Gate each batch using the previous high-water mark and extra recovery headroom.
 const high=Math.max(0,...Array.from({length:p-1},(_,i)=>runs.reduce((n,r)=>
    n+r.report.requests.filter(t=>t.phase===i+1).reduce((a,t)=>a+(t.bill?.quota??0)/500000,0),0)))
 if(live&&spent+pilotUSD+Math.max(release?1:6,1.45*high)>budgetUSD)throw Error('Insufficient remaining budget for another batch')
 const results=await Promise.allSettled(runs.map(r=>r.step(p)))
 if(live)spent=await reconcile()
 const failed=results.filter(r=>r.status==='rejected')
 if(failed.length){for(const f of failed)console.error(f.reason.message);process.exitCode=1;break}
 assert.equal(new Set(runs.map(r=>r.report.phases[p-1].digest)).size,1)
 console.log('COMPLETE',p)
}
