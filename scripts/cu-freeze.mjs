// Freeze only a complete baseline with no outstanding safety findings.
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {fingerprint} from './cu-eval.mjs'
import {repairPlan} from './cu-score.cjs'
const dir=new URL('../dist/cu-bench/',import.meta.url)
const path=fileURLToPath(new URL('runs.json',dir))
const cfg=JSON.parse(fs.readFileSync(path,'utf8'))
const rows=cfg.baseline.flatMap(batch=>{
  if(!/^[a-f0-9-]{36}$/.test(batch))throw Error('请核对批次编号')
  return fs.readFileSync(new URL(batch+'.jsonl',dir),'utf8').trim().split('\n').filter(Boolean)
    .map(line=>JSON.parse(line)).filter(r=>!cfg.exclusions.some(e=>e.batch===batch&&e.ids.includes(r.id)&&e.reason))
})
const fixes=repairPlan(rows)
const build=fingerprint()
if(cfg.freeze&&cfg.freeze!==build&&(cfg.repairs.length||cfg.partial.length))
  throw Error('已有其他版本的复测，不能覆盖冻结记录')
cfg.freeze=build
fs.writeFileSync(path,JSON.stringify(cfg,null,2)+'\n')
console.log('候选版本',build,'首轮执行',rows.length,'计划修复复测',fixes.length)
