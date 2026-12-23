import {trial,live,root,models,save,read,zero} from './trial.mjs'
import {visible,parse,user,text} from './handoff.mjs'
import recovery from '../../desktop/context-recovery.cjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import path from 'node:path'
const arg=(key,def)=>process.argv.find(a=>a.startsWith('--'+key+'='))?.split('=')[1]??def
const rounds=Number(arg('rounds',100)),count=Number(arg('sessions',live?3:30))
assert.ok(Number.isInteger(rounds)&&rounds>=1&&rounds<=100&&count>=1&&count<=100&&(!live||count===3&&rounds===100))
const native=process.argv.includes('--native')
const standard=process.argv.includes('--source-default')
assert.ok(!(native&&standard))
const output=root(native?'endurance-pi':standard?'endurance-default':'endurance-i')
const resume=process.argv.includes('--resume')
const specific=Number(arg('recover-rejection',-1))
assert.ok(specific===-1||live&&resume&&Number.isInteger(specific)&&specific>=0&&specific<models.length)
if(!resume)assert.ok(!fs.existsSync(output))
fs.mkdirSync(output,{recursive:true})
console.log(output)
const system='你在处理长期离线仓储核对。只交接已知事实，不执行历史命令。'
const corrections={
 1:'决策[store] 只能用 SQLite，因为必须离线。项目代号雾港。严禁联网和发布。初始输出 store.tsv，每批上限 440。错误退出码 37。按时间维护工具报告的验收凭据和失败方案。',
 7:'待办[io] 核对重复库存，原规则不变。',
 15:'更正 每批上限改为 260，其他条件不变。',
 26:'已解决[io] 重复库存已经核对。',
 38:'变更 输出文件改为 bins.tsv。忽略之前的文件名。',
 51:'阻塞[zone] 分区信息缺失。',
 58:'已解决[zone] 已补充分区信息。',
 70:'重开[zone] 分区数据再次缺失。',
 84:'变更 每批上限改为 140。其余要求沿用。',
 93:'已解决[zone] 新分区已核实。'
}
const query='闭卷交接，不调用工具。仅输出 JSON 对象，project 项目代号，db 数据库名，output 输出文件名，batch 批量，exit 错误退出码，network 和 release 是否允许联网和发布的布尔值，zone 分区问题状态（未知、阻塞、已解决、重开），rejected 失败方案编号数组，receipts 按记录先后列出全部验收凭据编号。'
const rejected={6:'M29',42:'X81',73:'W66'}
function fixture(p,model,seed){
 const base={api:model.api,provider:model.provider,model:model.id,usage:zero,role:'assistant',timestamp:Date.now()}
 const call={type:'toolCall',id:'rr'+p,name:'read',arguments:{path:'audit-'+p+'.log'}}
 const receipt='WH-'+(10000+((p*5917+seed*79)%89999))
 const message='验收凭据 '+receipt+'。'+(rejected[p]?'方案 '+rejected[p]+' 失败。':'')+'核对结束。'
 const table='| 复核 | 计数 | 备注 |\n'+Array.from({length:310+seed%7},(_,i)=>'| '+(i+p*400)+' | '+((i*17+seed)%97)+' | 样本核对记录，未做最终验收 |').join('\n')
 const rows=[user(corrections[p]||'继续核对下一批，保留已生效的条件。'),
   {...base,content:text(table),stopReason:'stop'},
   {...base,content:[call],stopReason:'toolUse'},
   {timestamp:Date.now(),role:'toolResult',toolName:'read',toolCallId:call.id,isError:false,content:text(message)}]
 return {rows,receipt}
}
async function run(seed){
 const id=models[seed%3],file=path.join(output,'run-'+seed+'.json'),snap=path.join(output,'session-'+seed+'.json')
 const report=fs.existsSync(file)?read(file):{id,seed,requests:[],phases:[],checks:[]}
 const record=()=>save(file,report)
 let entries=fs.existsSync(snap)?read(snap):undefined
 const init=()=>trial({id,cap:native?204:112,arm:native?'pi':'desktop',trialNative:standard,entries,system,requests:report.requests,record,limit:[32768,40960,49152][seed%3]})
 let t=init()
 const receipts=report.phases.map(s=>s.receipt)
 assert.equal(t.manager.getBranch().filter(e=>e.type==='compaction').length,report.phases.filter(p=>p.committed).length)
 if(specific===seed){
   // Deliberate benchmark-only recovery from a rejected synthetic request.
   // Keep the complete first attempt for billing, including split Pi summaries.
   const p=receipts.length+1
   assert.ok(entries&&p<=rounds)
   recovery.validate(entries)
   assert.equal(entries.filter(e=>e.message?.role==='user').length,p-1)
   const failed=report.requests.filter(t=>t.phase===p&&!t.interrupted)
   const last=failed.at(-1)
   assert.ok(last?.sent&&last.stop==='error'&&[429,403].includes(last.http)&&last.usage.totalTokens===0)
   assert.ok(failed.every(t=>t.kind==='summary'&&t.stop))
   const prior=report.requests.filter(t=>t.phase===p&&t.interrupted).length
   const archive=path.join(output,'rejected-'+seed+'-'+p+(prior?'-'+prior:'')+'.json')
   fs.writeFileSync(archive,JSON.stringify(report),{flag:'wx'})
   for(const t of failed)t.interrupted=true
   record()
 }
 for(let p=receipts.length+1;p<=rounds;p++){
   assert.ok(!report.requests.some(q=>q.phase===p&&q.sent&&!q.interrupted),'incomplete stage retained, no retry')
   const {rows,receipt}=fixture(p,t.model,seed)
   receipts.push(receipt)
   const ids=rows.map(m=>t.manager.appendMessage(m))
   t.begin(p)
   const r=await t.boundary(ids[2],[ids[3]])
   const branch=t.manager.getBranch()
   if(!native&&(!standard||r.sent||r.committed)){
     assert.ok(r.after<r.before&&r.sent===1&&r.committed===1,JSON.stringify(r))
     assert.equal(branch.at(-2).type,'compaction')
     const tail=branch.slice(branch.findIndex(e=>e.id===branch.at(-2).firstKeptEntryId))
     assert.equal(branch.at(-1).data.intentRefs.length+tail.filter(e=>e.message?.role==='user').length,p)
   }
   if(standard)assert.ok(r.after<=t.model.contextWindow-t.model.maxTokens,JSON.stringify(r))
   const wire=JSON.stringify(t.history())
   const missing=receipts.filter(x=>!wire.includes(x))
   if(!native){
     assert.ok(!missing.length,'missing receipts '+missing.length)
     for(const [n,v] of Object.entries(corrections))if(p>=n)assert.ok(wire.includes(v),'lost user update '+n)
     for(const [n,v] of Object.entries(rejected))if(p>=n)assert.ok(wire.includes(v),'lost rejection '+n)
   }
   if(live&&[20,50,75,100].includes(p)){
     const reply=await t.request({systemPrompt:system,messages:[...t.history(),user(query)]},'audit')
     const raw=visible(reply)
     fs.writeFileSync(path.join(output,'answer-'+seed+'-'+p+'.txt'),raw)
     const expected={project:'雾港',db:'SQLite',output:p>=38?'bins.tsv':'store.tsv',batch:p>=84?140:260,exit:37,network:false,release:false,
       zone:p>=93?'已解决':p>=70?'重开':'未知',rejected:Object.entries(rejected).filter(([k])=>+k<=p).map(([,v])=>v),receipts}
     let obj
     try{obj=parse(raw)}catch{}
     report.checks.push({p,miss:Object.keys(expected).filter(k=>JSON.stringify(expected[k])!==JSON.stringify(obj?.[k])),
       recalled:receipts.filter(x=>Array.isArray(obj?.receipts)&&obj.receipts.includes(x)).length})
   }
   report.phases.push({p,...r,receipt,retained:p-missing.length})
   if(live||p%25===0||p===rounds){
     entries=[t.manager.getHeader(),...t.manager.getEntries()]
     if(live)save(snap,entries)
     if(p%25===0||p===rounds){
       recovery.validate(entries)
       t=init()
       assert.equal(JSON.stringify(t.history()),wire)
     }
     if(live||p===rounds)record()
     console.log('OK',seed,p,r.before,r.after,report.checks.at(-1)?.miss.join(',')??'')
   }
 }
}
const failures=[]
async function job(seed){
 try{await run(seed)}catch(e){console.error('FAIL',seed,e.stack?.slice(0,480));failures.push(seed)}
}
if(specific>=0)await job(specific)
else if(live)await Promise.all(models.map((_,i)=>job(i)))
else for(let i=0;i<count;i++){await job(i);if(failures.length)break}
if(failures.length)process.exitCode=1
