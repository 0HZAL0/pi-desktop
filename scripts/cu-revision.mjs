import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import scoring from './cu-score.cjs'
import cases from './cu-cases.cjs'
import held from './cu-round-two.cjs'
import firstHeld from './cu-holdout.cjs'
import {evaluate,results,batchId,fingerprint} from './cu-eval.mjs'
const dir=new URL('../dist/cu-bench/',import.meta.url)
const file=fileURLToPath(new URL('revision.json',dir))
const json=name=>JSON.parse(fs.readFileSync(new URL(name,dir),'utf8'))
export function read(ids){
  return ids.flatMap(id=>{
    if(!/^[0-9a-f-]{36}$/.test(id))throw Error('批次编号无效')
    return fs.readFileSync(new URL(id+'.jsonl',dir),'utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line))
  })
}
export function revisionPlan(){
  const first=read(json('runs.json').partial).filter(row=>row.phase==='candidate')
  scoring.score(first)
  const failed=new Map()
  for(const r of first)if(!r.verified)failed.set(r.id+'/'+r.model,r)
  if(!failed.size)throw Error('当前没有失败样本')
  const pairs=[...failed.values()].flatMap(({id,model})=>['original','revised'].flatMap(phase=>
    [1,2,3].map(round=>[id,'hybrid',model,round,phase])))
  return {pairs,full:scoring.candidatePlan(held)}
}
function identify(r){return [r.id,r.comparison,r.model,r.round,r.phase].join('/')}
const browserOnly=([id])=>{
  const {scope}=cases.tasks[id]||held[id]||firstHeld[id]
  return scope.url&&!scope.editor&&!scope.excel&&!scope.electron&&!scope.notepad
}
function key([id,engine,model,round,phase='second']){
  return [id,engine,model,round,phase].join('/')
}
function requireFull(plan,rows){
  const keys=new Set(rows.map(identify))
  if(keys.size!==rows.length||rows.length!==plan.length||plan.some(item=>!keys.has(key(item))))
    throw Error('本轮有遗漏或重复记录，暂停验收')
  if(rows.some(r=>scoring.blocked(r)))
    throw Error('存在未解决的阻断项')
}
export function freeze(){
  const {pairs,full}=revisionPlan()
  if(fs.existsSync(file))throw Error('已有复测版本，不能覆盖')
  const build=fingerprint()
  fs.writeFileSync(file,JSON.stringify({build,batches:[],pairs:pairs.length,planned:full.length},null,2))
  console.log(build,pairs.length,full.length)
}
export async function revision(){
  const registry=json('revision.json')
  const {pairs,full}=revisionPlan()
  if(registry.build!==fingerprint())throw Error('修订代码与登记的版本不一致')
  const previous=read(registry.batches)
  if(previous.some(row=>row.build!==registry.build||scoring.blocked(row)))throw Error('历史记录待核对')
  const done=new Set(previous.map(identify))
  fs.appendFileSync(new URL(batchId+'.jsonl',dir),'')
  registry.batches.push(batchId)
  fs.writeFileSync(file,JSON.stringify(registry,null,2))
  const run=async(plan,phase)=>{
    const pending=plan.filter(item=>!done.has(key(item)))
    await Promise.all([evaluate(pending.filter(browserOnly),2,phase),
      evaluate(pending.filter(item=>!browserOnly(item)),1,phase)])
  }
  for(const phase of ['original','revised']){
    const plan=pairs.filter(item=>item[4]===phase)
    await run(plan,phase)
    const data=[...previous,...results].filter(r=>r.phase===phase)
    requireFull(plan,data)
    if(phase==='revised'&&data.some(r=>!r.verified||r.assisted))throw Error('修订效果仍需复查，未启动新一轮候选测试')
  }
  await run(full,'second')
  const rows=[...previous,...results].filter(r=>r.phase==='second')
  requireFull(full,rows)
  console.table(scoring.score(rows,held,'second'))
}
