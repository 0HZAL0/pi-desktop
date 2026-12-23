import test from 'node:test'
import assert from 'node:assert/strict'
import {releaseChecks as checkpoints,expected,inspect,stage,verify} from './long-task.mjs'
import {estimatedQuota,pricing} from './pricing.mjs'
test('账单暂不可用时按含缓存的输入计算，拒绝无效用量和未知模型',()=>{
 const usage={input:3865,cacheRead:379,output:1134}
 assert.equal(estimatedQuota('gemini-4-helium',usage),6881)
 assert.equal(estimatedQuota('gpt-6.2-sol',{input:3299,cacheRead:0,output:624}),6419)
 assert.equal(estimatedQuota(pricing.model,{input:2e6,cacheRead:1e6,output:1e6}),376500)
 assert.throws(()=>estimatedQuota('unknown',usage))
 assert.throws(()=>estimatedQuota(pricing.model,{...usage,input:0}))
})
const solution=p=>'function exportRefunds(a){const w=new Map;for(const r of a)if(!w.has(r.ticket)||w.get(r.ticket).revision<=r.revision)w.set(r.ticket,r);return [...w.values()].filter(x=>x.status==="REFUNDED"&&x.amount_fen>='+(p>=16?35:p===12?75:p===1?0:100)+').sort((a,b)=>'+(p>=8?'b.amount_fen-a.amount_fen||':'')+'(a.ticket<b.ticket?-1:1)).map(x=>'+(p>=8?'[x.ticket,x.city,x.amount_fen]':'[x.ticket,x.amount_fen,x.city]')+')}'
test('20 段资料只新增本段凭据，旧凭据不能从后续原文补齐',()=>{
 const ids=new Set()
 for(let p=1;p<=20;p++){
  const rows=stage(p,{id:'test'}),wire=JSON.stringify(rows)
  assert.equal(rows.filter(r=>r.role==='toolResult').length,23)
  for(const r of rows.filter(r=>r.role==='toolResult')){
   assert.ok(!ids.has(r.toolCallId))
   ids.add(r.toolCallId)
  }
  const keys=expected(20).receipts.filter(k=>wire.includes(k))
  assert.deepEqual(keys,[expected(p).evidence])
 }
})
test('22 项严格交接计分，过时的需求和乱序凭据不能得满分',()=>{
 for(const p of checkpoints){
  const e=expected(p)
  assert.equal(Object.keys(e).length,22)
  assert.deepEqual(inspect(e,p),{missing:[],receipts:p})
  assert.equal(inspect(undefined,p).missing.length,22)
  if(p>1){
   assert.deepEqual(inspect({...e,receipts:e.receipts.toReversed()},p),{missing:['receipts'],receipts:p})
   assert.ok(inspect(expected(1),p).missing.includes('minimum'))
  }
 }
})
test('隐藏用例能区分五套有效规则，拒绝篡改输入和运行异常',async()=>{
 for(const p of checkpoints){
  const code=solution(p)
  assert.equal((await verify(code,p)).passed,100)
  assert.ok((await verify(code.replace('const w','a.reverse();const w'),p)).passed<100)
  if(p>1)assert.ok((await verify(solution(1),p)).passed<100)
 }
 assert.equal((await verify('throw Error()',1)).passed,0)
 assert.equal((await verify(null,1)).passed,0)
})
