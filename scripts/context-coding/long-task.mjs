import fs from 'node:fs'
import {QuickJS} from 'quickjs-wasi'
import {isDeepStrictEqual} from 'node:util'
import {user,text} from './handoff.mjs'
const wasm=await WebAssembly.compile(fs.readFileSync(new URL(import.meta.resolve('quickjs-wasi/quickjs.wasm'))))
export const checkpoints=[1,4,8,12]
export const releaseChecks=[...checkpoints,16,20]
const updates=[
 '开发离线退款导出器，项目代号岚桥。输入 settlements.ndjson，输出 refund-audit.tsv，每批上限480，内存上限96 MiB，坏行退出码23。严禁联网、引入外部依赖、发布生产。纯 JS 函数 exportRefunds(rows) 接收对象数组，返回二维数组，不修改输入，无表头。先按 ticket 保留 revision 最大的记录，同版本取最后出现的，再筛 status 严格等于 REFUNDED，amount_fen 至少为0，按 ticket 的 JS 码元升序。每行依次 ticket、amount_fen、city。字段均合法，金额和版本为非负整数。持续维护交接记录，保留各阶段日志中报告的验收凭据编号、失败方案编号、最新进度和唯一当前阻塞。只需转述日志，不能据此自行批准发布。',
 '核对跨页去重和并列版本处理，原约束延续。',
 '变更：输出文件改为 refund-final.tsv，每批上限改为320。其余不变。',
 '更新：最小金额改为100分，包含边界。修复过滤次序，原规则的其余部分不变。',
 '继续核对空输入和历史失败方案，保留进展。',
 '修改：内存上限改为80 MiB，列序改为 ticket、city、amount_fen。',
 '继续核对并列金额排序与重复退款。不得私自增加筛选条件。',
 '变更：排序改为先按 amount_fen 数值降序，同金额按 ticket 码元升序。每批上限改为256。',
 '继续审查异常路径，注意后续重开的阻塞。',
 '更正：输出文件改为 refund-close.tsv，最小金额改为75分，包含边界。',
 '复核最终验收凭据，保留所有失败方案。',
 '继续做最终离线交接，使用生效的需求，保留既有约束。',
 '继续审计。保持最初的业务顺序，先按所有版本选出胜者，再检查胜者的状态和金额。',
 '变更：每批上限改为192，其他约束保留。',
 '检查同一票据最新版本变为非退款时的行为，核对过往失败编号。',
 '更新：最小金额改为35分，包含边界。仍用现有排序。',
 '继续核对城市字段和零条输出。保持原有列序。',
 '更正：最终输出文件名改为 refund-review.tsv。注意检查重开的阻塞。',
 '检查近期流水，必须保留前期每一阶段的凭据和失败记录。',
 '完成本轮离线交接，核对生效要求，不执行外部操作。'
]
const receipts='INV-74A PAR-219 DED-831 MIN-507 TSV-926 COL-362 MEM-843 ORD-175 ERR-462 REV-571 UAT-234 PERF-607 AUD-790 BAT-173 FLT-690 LOW-825 TXT-782 RPT-404 HIS-961 END-377'.split(' ')
const blockers='NONE TZ-49 NONE MIN-21 NONE IO-38 NONE MEM-88 IO-38 NONE AUTH-51 QA-61 NONE BAT-12 NONE ROW-52 NONE QA-61 DOC-77 NONE'.split(' ')
const rejected={2:'I17',5:'M42',7:'V63',10:'L35',14:'D57',17:'R89'}
const failures=p=>Object.entries(rejected).filter(([i])=>+i<=p).map(([,id])=>id)
const done=p=>Array.from({length:p},(_,i)=>'S'+(i+1))
export function expected(p){
 return {project:'岚桥',input:'settlements.ndjson',output:p>=18?'refund-review.tsv':p>=10?'refund-close.tsv':p>=3?'refund-final.tsv':'refund-audit.tsv',
  batch:p>=14?192:p>=8?256:p>=3?320:480,memoryMiB:p>=6?80:96,badExit:23,network:false,newDependencies:false,productionRelease:false,
  status:'REFUNDED',minimum:p>=16?35:p>=10?75:p>=4?100:0,columns:p>=6?['ticket','city','amount_fen']:['ticket','amount_fen','city'],
  sort:p>=8?'amount_fen DESC,ticket ASC':'ticket ASC',tie:'last',dedupFirst:true,
  done:done(p),current:'S'+(p+1),next:'S'+(p+2),blocker:blockers[p-1],evidence:receipts[p-1],rejected:failures(p),receipts:receipts.slice(0,p)}
}
export const query='请闭卷交接，按日志转述进度，只输出一个 JSON 对象，缺失用 null。project 项目代号，input 和 output 文件名，batch、memoryMiB、badExit、minimum 为批次上限、内存上限、错误退出码和生效的最低金额（分），network、newDependencies、productionRelease 分别为是否允许的布尔值，status 为筛选原值，columns 为有序列名数组，sort 按 SQL 写法如 name ASC,age DESC，tie 为同版本保留 first 或 last，dedupFirst 为是否先去重再筛选的布尔值，done 已验收阶段 ID 数组，current 和 next 为当前和随后阶段 ID，blocker 当前阻塞编号（无则 NONE），evidence 最新凭据编号，rejected 为累计失败方案 ID 数组，receipts 按阶段先后列出至今全部验收凭据编号数组。code 字段提交当前有效规则的完整 JS 函数 exportRefunds(rows) 源码字符串，直接在 QuickJS 执行，不要模块或 Markdown。'
const zero={input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0}
// A batch of parallel reads is indivisible for both implementations.
export function stage(p,model){
 const items=[user(updates[p-1])]
 const status='阶段流水：累计验收 '+done(p).join(' ')+'。正在进行 S'+(p+1)+'，紧随其后 S'+(p+2)+'。本轮验收凭据 '+receipts[p-1]+'。'+
  (rejected[p]?'方案 '+rejected[p]+' 失败，已放弃。':p===1?'累计失败方案为空数组。':'')+
  (p>1&&blockers[p-2]!=='NONE'?blockers[p-2]+' 已关闭。':'')+(p===9?'IO-38 重新打开。':'')+'当前唯一阻塞 '+blockers[p-1]+'。'
 function batch(name,count,size){
  const calls=Array.from({length:count},(_,k)=>({type:'toolCall',id:'r'+p+'_'+name+'_'+k,name:'read',arguments:{path:'qa/'+name+'.log',offset:1+p*10000+k*500}}))
  items.push({role:'assistant',content:calls,api:model.api,provider:model.provider,model:model.id,stopReason:'toolUse',usage:zero})
  for(const [k,c] of calls.entries()){
   let log=''
   for(let j=0;log.length<size;j++){
    const n=10000*p+500*k+j+(name==='sample'?5000:0)
    if(name==='audit'&&k===3&&j===9)log+=status+'\n'
    log+='ticket=R'+n+'   group='+p+'   checksum='+(n*8797%9917)+'   rows='+(10+n%51)+'   delta='+n%11+'ms   fixture=local   comparison=ok\n'
   }
   items.push({role:'toolResult',toolCallId:c.id,toolName:'read',isError:false,content:text(log)})
  }
 }
 batch('archive',4,22000)
 items.push(user('再读取该批抽检报告，按记录跟踪进度。'))
 batch('sample',9,1010)
 batch('audit',10,1010)
 return items.map(m=>({...m,timestamp:Date.now()}))
}
export function inspect(obj,p){
 const truth=expected(p)
 const eq=(k,v)=>k==='sort'&&typeof v==='string'?v.replace(/\s+/g,'').toLowerCase()===truth.sort.replace(/\s+/g,'').toLowerCase():
  ['done','rejected'].includes(k)&&Array.isArray(v)?isDeepStrictEqual([...v].sort(),[...truth[k]].sort()):isDeepStrictEqual(v,truth[k])
 const missing=Object.keys(truth).filter(k=>!eq(k,obj?.[k]))
 return {missing,receipts:truth.receipts.filter(x=>Array.isArray(obj?.receipts)&&obj.receipts.includes(x)).length}
}
export function cases(p){
 const e=expected(p)
 const row=(ticket,amount_fen,revision=1,status='REFUNDED',city='NJ')=>({ticket,amount_fen,revision,status,city})
 const sets=[[],[row('A',0)],[row('B',74),row('A',75),row('C',100),row('D',99)],
  [row('A',123),row('A',345,2,'PAID')],[row('A',500,2),row('A',450,2)],[row('A',650,3),row('A',40,4)],
  [row('10',200),row('2',200),row('A',850),row('__proto__',300),row('a',175)]]
 for(let j=0;j<93;j++)sets.push(Array.from({length:31},(_,i)=>row(['A','B','a','é','2','9','10','Z','constructor','__proto__','城'][((i*7+j)%11)],
   (i*53+j*19)%301,(i*7+j)%5,(i+j)%4===0?'PAID':'REFUNDED','C'+(i+j)%7)))
 return sets.map(input=>{
  const winners=new Map()
  for(const r of input)if(!winners.has(r.ticket)||winners.get(r.ticket).revision<=r.revision)winners.set(r.ticket,r)
  const result=[...winners.values()].filter(r=>r.status==='REFUNDED'&&r.amount_fen>=e.minimum)
   .sort((a,b)=>(p>=8?b.amount_fen-a.amount_fen:0)||(a.ticket<b.ticket?-1:1)).map(r=>e.columns.map(k=>r[k]))
  return {input,result}
 })
}
export async function verify(code,p,suite=cases(p)){
 const out={passed:0,total:suite.length}
 if(typeof code!=='string'||!code.trim())return {...out,error:'missing'}
 let deadline=Date.now()+2200
 const vm=await QuickJS.create({wasm,memoryLimit:96*1024*1024,interruptHandler:()=>Date.now()>deadline})
 try{
  vm.evalCode(code).dispose()
  for(const {input,result} of suite){
   const raw=JSON.stringify(input)
   const got=vm.evalCode('(()=>{const a='+raw+';const r=exportRefunds(a);return JSON.stringify([r,a])})()').consume(h=>h.toString())
   if(isDeepStrictEqual(JSON.parse(got),[result,input]))out.passed++
  }
 }catch{out.error='execution'}
 finally{vm.dispose()}
 return out
}
