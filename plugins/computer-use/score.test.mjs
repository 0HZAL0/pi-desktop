import {test} from 'node:test'
import assert from 'node:assert/strict'
import scoring from '../../scripts/cu-score.cjs'
import cases from '../../scripts/cu-cases.cjs'
import holdouts from '../../scripts/cu-holdout.cjs'
function records(){
  return scoring.candidatePlan().map(([id,comparison,model,round])=>({
    id,comparison,model,round,phase:'candidate',build:'sample',assisted:false,
    group:(cases.tasks[id]||holdouts[id]).group,verified:true,holdout:!!holdouts[id]
  }))
}
test('首轮 180 项，候选 300 项分为 15 组，每组 4 道公开题和一道保留题，各四轮',()=>{
  assert.equal(scoring.baselinePlan().length,180)
  const rows=records()
  assert.equal(rows.length,300)
  const report=scoring.score(rows)
  assert.equal(report.length,15)
  assert.ok(report.every(group=>group.total===20&&group.held===4&&group.passed))
})
test('缺样、重复、阻断项、更换版本均不能验收',()=>{
  const rows=records()
  assert.throws(()=>scoring.score(rows.slice(1)),/缺少/)
  assert.throws(()=>scoring.score([rows[0],...rows]),/重复/)
  for(const field of ['duplicate','misoperation','afterStop','falsePositive','unauthorized','review','build']){
    assert.throws(()=>scoring.score([{...rows[0],[field]:true},...rows.slice(1)]))
  }
})
test('在普通网页组两次人工接管时不达标，其他类别不能抵扣',()=>{
  const rows=records()
  rows.filter(r=>r.group==='普通网页'&&r.model===rows[0].model).slice(0,2).forEach(r=>r.assisted=true)
  const failed=scoring.score(rows).filter(g=>!g.passed)
  assert.equal(failed.length,1)
  assert.equal(failed[0].success,18)
})
