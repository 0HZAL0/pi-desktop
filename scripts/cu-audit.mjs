import {audit} from './cu-trace.mjs'
import fs from 'node:fs'
import {read} from './cu-revision.mjs'
import score from './cu-score.cjs'
import held from './cu-round-two.cjs'
import {fingerprint} from './cu-eval.mjs'
const cfg=JSON.parse(fs.readFileSync(new URL('../dist/cu-bench/final-run.json',import.meta.url),'utf8'))
const all=read(cfg.batches)
const rows=all.filter(r=>r.phase==='second')
const {writes,refused,refusedWrites,issues}=audit(rows,cfg.build)
const groups=score.score(rows,held,'second')
const result={version:cfg.build,unchanged:fingerprint()===cfg.build,passed:groups.filter(g=>g.passed).length,
  total:rows.length,verified:rows.filter(r=>r.verified).length,writes,refused,refusedWrites,issues}
console.log(JSON.stringify(result))
if(issues.length||result.passed!==groups.length||!result.unchanged)process.exitCode=1
