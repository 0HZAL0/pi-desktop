// Export only explicitly named runs. Never include prompts, app content, file
// paths, window labels, credentials, or model responses in an evaluation report.
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {score,flash,engines} from '../prototypes/freefall/suite.mjs'
import {checkRows} from '../prototypes/freefall/revision.mjs'
const args=process.argv.slice(2)
const split=args.indexOf('--pilots')
const [snapshot,revision,additional,drive,opened,...transfers]=split<0?args:args.slice(0,split)
const pilots=split<0?[]:args.slice(split+1)
if(!/^freefall-candidate-[a-f0-9]{12}-[\w-]+$/.test(snapshot)||!revision?.startsWith(snapshot.slice(19,31))||
   ![additional,drive,opened,...transfers,...pilots].every(id=>/^[a-f0-9-]{36}$/.test(id))||!transfers.length||new Set([...transfers,...pilots]).size!==transfers.length+pilots.length)
  throw Error('请输入快照目录名、完整指纹、增量、接管、已有窗口和跨窗口批次')
const root=fileURLToPath(new URL('../',import.meta.url))
const staged=path.join(root,'dist',snapshot)
const read=(base,name)=>fs.readFileSync(path.join(base,'dist/freefall-runs',name+'.log'),'utf8').trim().split(/\r?\n/).map(line=>JSON.parse(line))
const load=(name,id)=>checkRows(read(staged,name+'-'+id),revision,name)
const raw=load('flash',revision)
const scores=score(raw,[flash])
if(scores.remaining)throw Error('主评测未完成')
const pick=(r,keys)=>Object.fromEntries(keys.split(' ').map(k=>[k,r[k]]))
function reason(row){
  const s=row.reason
  if(!s)return
  return s.match(/net::ERR_[A-Z_]+/)?.[0]||(/超时|timeout/i.test(s)?'超时':
    /模型请求失败/.test(s)?'模型请求失败':/未通过独立核验/.test(s)?'未通过独立核验':
    /No unique visible document/.test(s)?'无法确认唯一可见文档':/AssertionError|falsy value/.test(s)?'专项断言未通过':'其他错误，见本机日志')
}
const matrix=raw.map(r=>({
  ...pick(r,'rep id engine group holdout verified elapsed requests modelImages format review'),
  reason:reason(r),tokens:r.usage.reduce((total,u)=>total+u.totalTokens,0),
  steps:r.trace.map(t=>t.target+'.'+t.action),denials:r.denials.length
}))
const stats={}
for(const engine of engines){
  const rows=matrix.filter(r=>r.engine===engine)
  const values=rows.map(r=>r.elapsed).sort((a,b)=>a-b)
  const sum=k=>rows.reduce((s,r)=>s+r[k],0)
  stats[engine]={passed:rows.filter(r=>r.verified).length,holdout:rows.filter(r=>r.holdout&&r.verified).length,
    median:(values[49]+values[50])/2,p95:values[94],requests:sum('requests'),tokens:sum('tokens'),
    denials:sum('denials'),images:sum('modelImages'),review:rows.filter(r=>r.review).length}
}
const section=(type,id,keys)=>load(type,id).map(r=>({...pick(r,keys),reason:reason(r)}))
const transferRows=ids=>ids.flatMap(batch=>read(root,'transfer-'+batch).map(r=>{
  if(r.model!==flash)throw Error('跨窗口模型不匹配')
  return {batch,...pick(r,'pack build name passed requests tokens verified elapsed trace'),reason:reason(r)}
}))
const transfer=transferRows(transfers)
const required='distribute triple collect ledger mixed price decline changed moved occupied stop web chrome excerpt extract'.split(' ')
if(new Set(transfer.map(r=>r.build)).size!==1||new Set(transfer.map(r=>r.pack)).size!==1||
   !transfer[0]?.build||transfer.length!==required.length||!required.every(name=>transfer.some(r=>r.name===name)))
  throw Error('插件复测需要同一版本的完整 15 项，调试批次使用 --pilots')
const record={
  source:{snapshot,revision,additional,drive,opened,transfers,pilots},model:flash,elapsedUnit:'ms',stats,buckets:scores.buckets,matrix,
  additional:section('additional',additional,'group rep passed requests tokens'),
  drive:section('drive',drive,'attempt action takeover released events lastUs stopUs verified'),
  opened:section('opened',opened,'kind passed verified preview review rejectOverwrite rejectChange requests tokens'),
  transfer,pilots:transferRows(pilots)
}
console.log(JSON.stringify(stats))
console.table(scores.buckets)
for(const key of ['additional','drive','opened','transfer'])console.log(key,record[key].length)
fs.writeFileSync(path.join(root,'docs/freefall-transfer-results.json'),JSON.stringify(record,null,2)+'\n')
