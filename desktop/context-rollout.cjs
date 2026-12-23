// Local, bounded diagnostics. Never store prompts, paths, IDs, credentials or raw errors.
const fs=require('node:fs')
const {createHash}=require('node:crypto')
const DAY=86400000
// A reviewed release must add an exact (gateway, API, model, window, mode)
// fingerprint here. A settings import or a diagnostics file cannot opt anyone in.
const reviewed=new Set()
function fingerprint(model,b){
 if(!model?.api||!model.id||!Number.isSafeInteger(b?.limit))return
 let url
 try{url=new URL(model.baseUrl)}catch{return}
 if(!['http:','https:'].includes(url.protocol))return
 return createHash('sha256').update(JSON.stringify([url.origin,url.pathname,model.provider,model.api,model.id,b.limit,b.reserve,b.mode])).digest('hex')
}
// Evidence is evaluated offline. Require per-profile evidence and calendar
// exposure, not a calendar timer or a large loop of synthetic successes.
function readiness(e){
 const pass=x=>Number.isSafeInteger(x)&&x>0
 const ratio=(a,b)=>pass(a)&&pass(b)&&a<=b?a/b:0
 const stages=[
   ['endurance',e.longest>=100&&e.attempts>=3000&&ratio(e.commits,e.attempts)>=.999],
   ['retention',ratio(e.visible,e.expected)>=.995&&pass(e.recalledTotal)&&pass(e.nativeRecalledTotal)&&
     ratio(e.recalled,e.recalledTotal)>=ratio(e.nativeRecalled,e.nativeRecalledTotal)&&pass(e.nativeRecalled)],
   ['delivery',e.categories===10&&e.jobs>=10&&e.jobs===e.nativeJobs&&pass(e.nativePassed)&&e.passed>=e.nativePassed&&e.passed<=e.jobs],
   ['efficiency',['tokens','cost','ms'].every(k=>pass(e[k])&&pass(e.native?.[k])&&e[k]<=e.native[k]*(k==='ms'?1:.8))],
   ['safety',e.critical===0&&e.recovery===true&&e.protocol===true&&e.verified===true],
   ['pilot',e.internalDays>=3&&e.invitedDays>=7&&e.stagedDays>=7&&e.elapsedDays>=17&&e.userReview===true]
 ]
 return stages.filter(([,ok])=>!ok).map(([stage])=>stage)
}
function fresh(){
 return {attempts:0,commits:0,failed:0,stopped:0,uncertain:0,pending:0,streak:0,saved:0,days:[],
   acknowledged:0,timed:0,elapsed:0,known:0,tokens:0,timeouts:0,unfit:0}
}
function valid(r){
 return r&&Object.keys(fresh()).every(k=>k==='days'?Array.isArray(r[k])&&r[k].length<=90&&r[k].every(Number.isSafeInteger):
  Number.isSafeInteger(r[k])&&r[k]>=0)&&r.attempts===r.commits+r.pending+r.failed+r.stopped+r.uncertain&&
  r.acknowledged<=r.uncertain&&r.known<=r.attempts&&r.timed<=r.attempts&&r.timeouts+r.unfit<=r.failed
}
function monitor(file,clock=Date.now,{snapshot=false}={}){
 const rows=new Map(),running=new Map()
 let unavailable=false
 function persist(){
   if(unavailable||snapshot)return
   try{
     fs.writeFileSync(file+'.tmp',JSON.stringify({version:1,rows:[...rows]}))
     fs.renameSync(file+'.tmp',file)
   }catch{unavailable=true}
 }
 try{
   if(fs.existsSync(file)){
     const saved=JSON.parse(fs.readFileSync(file,'utf8'))
     if(saved.version!==1||!Array.isArray(saved.rows)||saved.rows.length>64)throw Error()
     for(const [key,r] of saved.rows){
       if(!/^[0-9a-f]{64}$/.test(key)||!valid(r)||Object.keys(r).length!==Object.keys(fresh()).length)throw Error()
       if(!snapshot){
         r.uncertain+=r.pending
         r.pending=0
       }
       rows.set(key,r)
     }
   }
 }catch{unavailable=true;rows.clear()}
 function status(key){
   const r=rows.get(key)??fresh()
   return {attempts:r.attempts,commits:r.commits,stopped:r.stopped,failed:r.failed,uncertain:r.uncertain,pending:r.pending,
    known:r.known,tokens:r.tokens,timeouts:r.timeouts,unfit:r.unfit,meanMs:r.timed?Math.round(r.elapsed/r.timed):null,
    saved:r.saved,activeDays:r.days.length,paused:r.uncertain>r.acknowledged||r.streak>=2,
    unavailable:unavailable||!key||!rows.has(key)&&rows.size>=64}
 }
 function begin(key,runId,operationId){
   if(!key||!runId||!operationId||running.has(operationId)||unavailable)return
   if(!rows.has(key)&&rows.size>=64)return
   const row=rows.get(key)??fresh()
   row.attempts++;row.pending++
   rows.set(key,row)
   running.set(operationId,{runId,row,started:clock()})
   persist()
 }
 function usage(runId,operationId,tokens){
   const op=running.get(operationId)
   if(op&&op.runId===runId&&Number.isSafeInteger(tokens)&&tokens>0&&tokens<1e9)op.tokens=tokens
 }
 function end(runId,operationId,failed,stopped,category){
   const op=running.get(operationId)
   if(!op||op.runId!==runId||op.result)return
   op.result=stopped?'stopped':failed?'failed':'ready'
   op.elapsed=Math.min(DAY,Math.max(0,clock()-op.started))
   if(category==='timeouts'||category==='unfit')op.category=category
 }
 function settle(runId,load,cancelled=false){
   const batch=[...running].filter(([,op])=>op.runId===runId)
   if(!batch.length)return
   let stored
   try{
     stored=new Map(load().filter(e=>e.type==='compaction'&&e.details?.desktop?.version===1)
       .map(e=>[e.details.desktop.operationId,e.details.desktop]))
   }catch{}
   for(const [id,{row,result,elapsed,tokens,category}] of batch){
     const d=stored?.get(id)
     row.pending--
     running.delete(id)
     if(tokens){row.tokens+=tokens;row.known++}
     if(Number.isSafeInteger(elapsed)){row.elapsed+=elapsed;row.timed++}
     if(d&&Number.isSafeInteger(d.before)&&Number.isSafeInteger(d.after)&&d.before>d.after&&d.after>=0){
       row.commits++;row.streak=0;row.saved+=d.before-d.after
       const day=Math.floor(clock()/DAY)
       if(!row.days.includes(day))row.days=[...row.days,day].slice(-90)
     }else if(cancelled||result==='stopped')row.stopped++
     else if(result==='failed'){row.failed++;row.streak++;if(category)row[category]++}
     else row.uncertain++
   }
   persist()
 }
 function reset(key){
   if(!key||unavailable||rows.get(key)?.pending)throw Error('本地记录不可用或仍有摘要请求')
   const row=rows.get(key)
   if(row){row.acknowledged=row.uncertain;row.streak=0}
   persist()
   if(unavailable)throw Error('本地记录写入失败')
 }
 function decide(model,b,preference,development=false){
   const key=fingerprint(model,b),stats=status(key)
   const eligible=!!key&&reviewed.has(key)&&!stats.unavailable
   const requested=development||preference===true||preference==null&&eligible
   const paused=requested&&(stats.paused||stats.unavailable)
   return {key,stats,eligible,paused,enabled:requested&&!paused}
 }
 function report(){
   return {unavailable,profiles:[...rows.keys()].map(status)}
 }
 return {begin,usage,end,settle,status,reset,decide,report}
}
// A developer can opt this checkout in without changing the profile used by
// installed builds. The marker is ignored in packages and on other paths.
function sourceTrial({directory,packaged,portable,test,testDir}){
 if(packaged||portable||test&&!testDir)return null
 const path=require('node:path')
 const file=path.join(test?testDir:path.join(directory,'dist'),'context-source-trial.json')
 const workspace=createHash('sha256').update(path.resolve(directory)).digest('hex')
 if(test)fs.writeFileSync(file,JSON.stringify({workspace,enabled:true}),{flag:'wx'})
 try{
   const stored=JSON.parse(fs.readFileSync(file,'utf8'))
   if(stored.workspace!==workspace||typeof stored.enabled!=='boolean')return null
   return {
     healthFile:path.join(path.dirname(file),'context-source-health.json'),
     get enabled(){return stored.enabled},
     set(enabled){
       if(typeof enabled!=='boolean')throw Error('试用设置无效')
       fs.writeFileSync(file+'.tmp',JSON.stringify({workspace,enabled}))
       fs.renameSync(file+'.tmp',file)
       stored.enabled=enabled
     }
   }
 }catch{return null}
}
module.exports={fingerprint,readiness,monitor,sourceTrial}
