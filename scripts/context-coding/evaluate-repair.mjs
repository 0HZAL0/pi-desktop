import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {check} from './suite.mjs'
import {stress} from './load.mjs'
const root=path.resolve('dist/context-coding')
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
const total=(list,field)=>list.reduce((n,r)=>n+(r[field]||0),0)
const all=[]
for(const id of fs.readdirSync(path.join(root,'live'))){
  if(process.argv[2]&&id!==process.argv[2])continue
  const dir=path.join(root,'live-repair',id),file=path.join(dir,'trace.json')
  if(!fs.existsSync(file))continue
  const {src}=read(path.join(root,'live',id,'phase-6.json'))
  const raw=read(file)
  const firstWrite=raw.findIndex(r=>r.kind==='write')
  const cut=raw.findIndex((r,i)=>i>firstWrite&&r.kind==='test')
  if(firstWrite<0||cut<0)continue
  const trace=raw.slice(0,cut+1)
  for(const e of trace.filter(r=>r.kind==='write')){
    assert.ok(Object.hasOwn(src,e.file))
    src[e.file]=e.code
  }
  const version=path.join(dir,'first-submission')
  fs.mkdirSync(version,{recursive:true})
  for(const [f,s] of Object.entries(src))fs.writeFileSync(path.join(version,f),s)
  const suite={}
  for(const [label,mode] of [['public',false],['hidden',true],['random','differential']]){
    const r=await check(src,6,mode)
    suite[label]={score:r.passed+'/'+r.total,fail:r.fail,compile:r.compile}
  }
  const load=await stress(src,90000)
  const calls=trace.filter(r=>r.kind==='work'||r.kind==='summary')
  const audit={id,suite,load,requests:calls.length,tokens:total(calls,'tokens'),summaryTokens:total(calls.filter(r=>r.kind==='summary'),'tokens'),
    summaryChars:fs.readFileSync(path.join(dir,'summary-6.md'),'utf8').length,
    errors:calls.filter(r=>r.error),workMs:total(calls,'ms'),
    files:trace.filter(r=>r.kind==='write').map(t=>t.file),additionalTokens:total(raw.slice(cut+1),'tokens')}
  fs.writeFileSync(path.join(dir,'evaluation.json'),JSON.stringify(audit,null,2)+'\n')
  all.push(audit)
  console.log(id,audit.tokens,Object.values(suite).map(s=>s.score),load)
}
if(all.length===3)fs.writeFileSync(path.join(root,'repairs.json'),JSON.stringify(all,null,2)+'\n')
