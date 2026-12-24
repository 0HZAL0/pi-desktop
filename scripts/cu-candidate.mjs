// A network-only patch landed after the second tab failed to load twice.
// Keep both comparison runs. Require another complete set of 21 successful
// public repair trials before using the replacement holdouts.
import fs from 'node:fs'
import {read,revisionPlan} from './cu-revision.mjs'
import scoring from './cu-score.cjs'
import cases from './cu-cases.cjs'
import held from './cu-round-two.cjs'
import old from './cu-holdout.cjs'
import {evaluate,fingerprint,results,batchId} from './cu-eval.mjs'
const dir=new URL('../dist/cu-bench/',import.meta.url)
const registry=new URL('final-run.json',dir)
const encode=([id,engine,model,round])=>[id,engine,model,round].join('/')
const key=row=>encode([row.id,row.comparison,row.model,row.round])
const separate=([id])=>{
  const {scope}=cases.tasks[id]||held[id]||old[id]
  return !!(scope.url&&!scope.editor&&!scope.excel&&!scope.notepad&&!scope.electron)
}
function check(rows,plan){
  const expected=new Set(plan.map(encode))
  if(expected.size!==plan.length)throw Error('对照计划重复')
  for(const r of rows){
    if(!expected.delete(key(r)))throw Error('重复或意外记录 '+key(r))
    if(scoring.blocked(r))throw Error('存在阻断项')
  }
  if(expected.size)throw Error('仍有 '+expected.size+' 项未跑完')
}
export function prepareCandidate(){
  const previous=JSON.parse(fs.readFileSync(new URL('revision.json',dir),'utf8'))
  const previousResults=read(previous.batches)
  const {pairs}=revisionPlan()
  for(const phase of ['original','revised'])check(previousResults.filter(r=>r.phase===phase),pairs.filter(p=>p[4]===phase))
  if(previousResults.some(r=>r.phase==='second'||r.build!==previous.build))throw Error('保留题已使用或旧版本不符')
  if(fs.existsSync(registry))throw Error('存在冻结记录，不能覆盖')
  const build=fingerprint()
  fs.writeFileSync(registry,JSON.stringify({build,batches:[]},null,2))
  console.log('已冻结新版本',build)
}
export async function candidate(){
  const cfg=JSON.parse(fs.readFileSync(registry,'utf8'))
  const prior=read(cfg.batches)
  if(cfg.build!==fingerprint()||prior.some(r=>r.build!==cfg.build||scoring.blocked(r)))
    throw Error('版本变化或有待复核记录')
  const {pairs,full}=revisionPlan()
  fs.appendFileSync(new URL(batchId+'.jsonl',dir),'')
  cfg.batches.push(batchId)
  fs.writeFileSync(registry,JSON.stringify(cfg,null,2))
  async function run(plan,phase){
    const done=new Set(prior.filter(r=>r.phase===phase).map(key))
    const pending=plan.filter(item=>!done.has(encode(item)))
    await Promise.all([evaluate(pending.filter(separate),phase==='second'?3:2,phase),
      evaluate(pending.filter(item=>!separate(item)),1,phase)])
    const data=[...prior,...results].filter(r=>r.phase===phase)
    check(data,plan)
    return data
  }
  const fixes=await run(pairs.filter(p=>p[4]==='revised'),'revised')
  if(fixes.some(row=>!row.verified||row.assisted))throw Error('修订仍存在失败。保留题未启动')
  console.table(scoring.score(await run(full,'second'),held,'second'))
}
