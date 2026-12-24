import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {evaluate,fingerprint,results,batchId} from './cu-eval.mjs'
import scoring from './cu-score.cjs'
import cases from './cu-cases.cjs'
import held from './cu-holdout.cjs'

const reports=fileURLToPath(new URL('../dist/cu-bench/',import.meta.url))
const registryFile=path.join(reports,'runs.json')
function register(group){
  const registry=JSON.parse(fs.readFileSync(registryFile,'utf8'))
  fs.appendFileSync(path.join(reports,batchId+'.jsonl'),'')
  registry[group]=[...new Set([...(registry[group]||[]),batchId])]
  fs.writeFileSync(registryFile,JSON.stringify(registry,null,2))
}
const rows=batch=>{
  if(!/^[a-f0-9-]{36}$/.test(batch))throw Error('批次标识无效')
  return fs.readFileSync(path.join(reports,batch+'.jsonl'),'utf8').trim().split('\n').filter(Boolean).map(line=>({...JSON.parse(line),batch}))
}
function inputs(){
  const registry=JSON.parse(fs.readFileSync(registryFile,'utf8'))
  const original=registry.baseline.flatMap(rows).filter(row=>!registry.exclusions?.some(skip=>
    skip.batch===row.batch&&skip.ids.includes(row.id)&&skip.reason))
  return {registry,plan:scoring.repairPlan(original)}
}
function browserOnly([id,engine]){
  const {scope}=cases.tasks[id]||held[id]
  return engine==='hybrid'&&scope.url&&!scope.excel&&!scope.editor&&!scope.notepad&&!scope.electron
}
export async function resumeBaseline(){
  const registry=JSON.parse(fs.readFileSync(registryFile,'utf8'))
  const existing=registry.baseline.flatMap(rows).filter(row=>!registry.exclusions.some(e=>
    e.batch===row.batch&&e.ids.includes(row.id)&&e.reason))
  if(existing.some(scoring.blocked))throw Error('请先处理首轮阻断项')
  const missing=scoring.baselinePlan().filter(([id,engine,model])=>
    !existing.some(r=>r.id===id&&r.comparison===engine&&r.model===model))
  if(!missing.length)return
  register('baseline')
  await evaluate(missing,1,'baseline')
  scoring.checkSet([...existing,...results],scoring.baselinePlan())
}
export async function repair(){
  const {plan,registry}=inputs()
  const prior=registry.repairs.flatMap(rows).filter(r=>r.phase!=='candidate')
  if(prior.some(scoring.blocked))throw Error('请先处理复测阻断项')
  const pending=plan.filter(p=>!prior.some(r=>r.id===p[0]&&r.comparison===p[1]&&r.model===p[2]&&r.round===p[3]))
  const done=new Set()
  const start=results.length
  register('repairs')
  // First rerun each failed combination in an entirely new scratch target.
  // No in-flight or uncertain action is resumed.
  for(const [id,engine,model] of plan){
    if(engine==='hybrid'||done.has([id,engine,model].join('/')))continue
    done.add([id,engine,model].join('/'))
    const jobs=pending.filter(p=>p[0]===id&&p[2]===model)
    await evaluate(jobs.filter(p=>p[1]===engine),1,'before')
    await evaluate(jobs.filter(p=>p[1]==='hybrid'),1,'after')
  }
  scoring.checkSet([...prior,...results.slice(start)],plan)
}
export async function qualify(){
  const {registry,plan}=inputs()
  const fixed=registry.repairs.flatMap(rows).filter(r=>r.phase!=='candidate')
  scoring.checkSet(fixed,plan)
  if(fixed.some(r=>r.comparison==='hybrid'&&(!r.verified||r.assisted)))throw Error('改造复测未通过')
  const build=fingerprint()
  if(registry.freeze!==build)throw Error('需要核对当前候选版本 '+build)
  if(fixed.some(r=>r.build!==build))throw Error('修复对照与候选版本不一致')
  const matrix=scoring.candidatePlan()
  const prior=(registry.partial||[]).flatMap(rows).filter(r=>r.phase==='candidate')
  if(prior.some(r=>r.build!==build||scoring.blocked(r)||r.phase!=='candidate'))throw Error('候选续测版本或记录不符')
  const remaining=matrix.filter(p=>!prior.some(r=>r.id===p[0]&&r.comparison===p[1]&&r.model===p[2]&&r.round===p[3]))
  const start=results.length
  register('partial')
  await Promise.all([
    evaluate(remaining.filter(browserOnly),3,'candidate'),
    evaluate(remaining.filter(p=>!browserOnly(p)),1,'candidate')
  ])
  console.table(scoring.score([...prior,...results.slice(start)]))
}
