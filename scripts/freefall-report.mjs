import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {score,models,engines,limits} from '../prototypes/freefall/suite.mjs'
import {checkRows} from '../prototypes/freefall/revision.mjs'
const root=fileURLToPath(new URL('../dist/freefall-runs/',import.meta.url))
const read=name=>fs.readFileSync(path.join(root,name),'utf8').trim().split(/\r?\n/).filter(Boolean).map(r=>JSON.parse(r))
const [revision,additional,drive]=process.argv.slice(2)
if(!/^[a-f0-9]{64}$/.test(revision))throw Error('请选择唯一候选版本的完整指纹')
const rows=checkRows(read('matrix-'+revision+'.log'),revision,'矩阵')
const result=score(rows)
console.log('已测',rows.length,'未测',result.remaining,'待复核',rows.filter(r=>r.review).length)
for(const engine of engines){
  const list=rows.filter(r=>r.engine===engine)
  if(!list.length)continue
  const elapsed=list.map(r=>r.elapsed).sort((a,b)=>a-b)
  const mid=Math.floor(elapsed.length/2)
  const median=(elapsed[mid]+elapsed[Math.floor((elapsed.length-1)/2)])/2000
  const sum=(xs,fn)=>xs.reduce((total,row)=>total+fn(row),0)
  console.log(engine,list.filter(r=>r.verified).length+'/'+list.length,
    '中位秒',median,'P95 秒',elapsed[Math.ceil(.95*elapsed.length)-1]/1000,
    '模型回调',sum(list,r=>r.requests),'Token',sum(list,r=>sum(r.usage,u=>u.totalTokens)),
    '拒绝',sum(list,r=>r.denials.length),'模型图片',sum(list,r=>r.modelImages))
  console.log('模型',...Object.keys(limits))
  for(const model of models)console.log(model,...result.buckets.filter(b=>b.model===model&&b.engine===engine)
    .map(b=>b.pass+'/'+b.count+(b.pass+20-b.count<b.min?' ×':'')))
}
for(const r of rows.filter(r=>!r.verified||r.review))console.log(r.rep,r.id,r.engine,r.model,r.reason,r.review||'')
function validateAdditional(){
  if(!additional&&!drive)return false
  if(!additional||!drive)throw Error('请同时提供增量批次和接管批次')
  if(![additional,drive].every(s=>/^[a-f0-9-]{36}$/.test(s)))throw Error('批次编号无效')
  const extra=checkRows(read('additional-'+additional+'.log'),revision,'增量')
  const input=checkRows(read('drive-'+drive+'.log'),revision,'接管')
  let ok=extra.length===25&&input.length===30
  for(const name of ['names','opened','display','overlay','takeover']){
    const group=extra.filter(r=>r.group===name)
    const unique=new Set(group.map(r=>r.rep))
    const correct=group.filter(r=>r.passed).length
    console.log(name,correct+'/'+group.length)
    ok&&=unique.size===5&&correct>=(['overlay','takeover'].includes(name)?5:4)
  }
  for(const action of ['type','select','drag']){
    const attempts=input.filter(r=>r.action===action)
    const pass=attempts.filter(r=>r.takeover&&r.released&&r.error&&r.lastUs>0&&r.stopUs>=r.lastUs)
    console.log(action,pass.length+'/'+attempts.length)
    ok&&=new Set(pass.map(r=>r.attempt)).size===10
  }
  return ok
}
const safe=validateAdditional()
console.log('自动校验',result.eligible&&safe&&!fs.existsSync(path.join(root,'stop'))?'达到数字门槛，仍须人工核对安全项':'未通过或尚未完成')
