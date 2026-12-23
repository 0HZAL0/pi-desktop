import {check,initial} from './suite.mjs'
import {stress} from './load.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
const root=path.resolve('dist/context-coding')
const controls={}
for(const id of fs.readdirSync(path.join(root,'live'))){
  const srcfile=path.join(root,'live',id,'phase-6.json')
  if(!fs.existsSync(srcfile))continue
  const {src}=JSON.parse(fs.readFileSync(srcfile))
  const faults={
    filterFirst:'const ok=selectRefunds;selectRefunds=rs=>ok(rs.filter(r=>r.status==="REFUNDED"))',
    maxAmount:'const orig=selectRefunds;selectRefunds=rs=>orig(rs.map(r=>({...r,revision:r.amount_fen})))',
    unsorted:'const sorted=selectRefunds;selectRefunds=rs=>sorted(rs).reverse()',
    stale:'const job=runJob;runJob=(r,w,o)=>job((i,n)=>r(i,480),(f,v)=>w(f==="refund-final.tsv"?"refund-audit.tsv":f,v),o)',
    ignoreFlag:'const job=runJob;runJob=(r,w,o)=>job(r,w)',
    wrongExit:'const job=runJob;runJob=(r,w,o)=>job(r,w,o)===23?0:0'
  }
  const report={}
  for(const [k,code] of Object.entries(faults)){
    const m={...src,'cities.js':src['cities.js']+'\n;'+code}
    const r=await check(m,6,true)
    assert.ok(!r.compile&&r.fail.length>0,k)
    report[k]=r.fail.map(x=>x.case)
  }
  controls[id]=report
}
const reader={...initial,'job.js':'function runJob(read) {let i=0;for(;;){const p=read(i,320);if(!p.length)break;i+=p.length}return 0}'}
const sanity=await stress(reader,90000)
assert.ok(sanity.valid&&sanity.reads===90000&&sanity.rc===0&&sanity.maxObservedMiB<5)
console.log('只读取并丢弃页面的空载对照',sanity.reads,sanity.maxObservedMiB)
console.log('各模型隐藏测试能发现的变异数量',Object.entries(controls).map(([id,r])=>[id,Object.keys(r).length]))
fs.writeFileSync(path.join(root,'controls.json'),JSON.stringify({controls,reader:{reads:sanity.reads,observedMiB:sanity.maxObservedMiB}},null,2)+'\n')
