import {check,initial} from './suite.mjs'
import {stress} from './load.mjs'
import patches from './replay.cjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
const folder=process.argv[2]
const src={...initial}
for(const [i,patch] of patches.entries()){
  const stage=i+1
  Object.assign(src,patch)
  if(folder){
    const actual=JSON.parse(fs.readFileSync(path.join(folder,'stage-'+stage+'.json')))
    for(const [file,text] of Object.entries(actual))assert.equal(text,src[file],file)
    assert.deepEqual(Object.keys(actual).sort(),Object.keys(Object.assign({},...patches.slice(0,stage))).sort())
    Object.assign(src,actual)
  }
  const counts=[]
  for(const mode of [false,true,...(stage===6?['differential']:[])]){
    const result=await check(src,stage,mode)
    assert.equal(result.passed,result.total,JSON.stringify(result.fail.slice(0,2)))
    counts.push(result.total)
  }
  console.log('PASS T17',stage,counts)
}
const reader={...initial,'job.js':'function runJob(read){let i=0;for(;;){const p=read(i,320);if(!p.length)break;i+=p.length}return 0}'}
const baseline={...src,'job.js':src['job.js'].replace('const winners=new Map()','const winners=new Map(),all=[]').replace('if(!winners.has','all.push(r);if(!winners.has')}
const control=await stress(reader,90000),old=await stress(baseline,90000),fixed=await stress(src,90000)
assert.ok(control.valid&&control.reads===90000&&control.rc===0&&control.maxObservedMiB<5)
assert.ok(!old.ok&&old.files===0)
assert.ok(fixed.ok)
console.log('PASS T18',JSON.stringify({control,old,fixed}))
