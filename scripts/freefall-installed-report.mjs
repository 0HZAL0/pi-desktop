// Summarize explicitly named installed runs, retaining failed and stopped trials.
import path from 'node:path'
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {flash,score,engines} from '../prototypes/freefall/suite.mjs'
import {checkRows} from '../prototypes/freefall/revision.mjs'
import format from '../desktop/plugin-format.cjs'

const base=fileURLToPath(new URL('../',import.meta.url))
const [matrixDir,safetyDir,...keys]=process.argv.slice(2)
const uuid=/^[a-f0-9-]{36}$/
const batches={additional:[],drive:[],opened:[],transfer:[],chat:[],ui:[],pilot:[]}
for(const key of keys){
  const m=/^(additional|drive|opened|transfer|chat|ui|pilot)=([a-f0-9-]+)$/.exec(key)
  assert.ok(m&&uuid.test(m[2])&&!batches[m[1]].includes(m[2]))
  batches[m[1]].push(m[2])
}
function candidate(name){
  assert.match(name,/^freefall-candidate-[0-9a-f]{12}-[A-Za-z0-9]+$/)
  return path.join(base,'dist',name)
}
function read(dir,file){
  const content=fs.readFileSync(path.join(dir,'dist/freefall-runs',file+'.log'),'utf8')
  return content.trim().split(/\r?\n/).map(line=>JSON.parse(line))
}
const main=candidate(matrixDir)
const files=fs.readdirSync(path.join(main,'dist/freefall-runs')).filter(s=>/^installed-flash-[a-f0-9]{64}\.log$/.test(s))
assert.equal(files.length,1)
const revision=files[0].slice(16,-4)
const raw=checkRows(read(main,files[0].slice(0,-4)),revision,'安装版')
const scores=score(raw,[flash])
assert.equal(scores.remaining,0)
const packages={}
const feed=path.join(main,'dist/plugin-feed')
const {items}=format.parseCatalog(JSON.parse(fs.readFileSync(path.join(feed,'market.json'))),fs.readFileSync(path.join(feed,'dev-key.pem')))
for(const engine of engines){
  const rows=raw.filter(r=>r.engine===engine)
  const pkg=items.find(i=>i.id===(engine==='freefall'?'freefall':'computer-use'))
  assert.ok(pkg)
  assert.equal(pkg.sha256,format.hash(fs.readFileSync(path.join(feed,pkg.file))))
  const info=rows[0].installed
  assert.equal(info.sha256,pkg.sha256)
  assert.equal(info.version,pkg.version)
  assert.equal(info.id,pkg.id)
  assert.match(info.worker,/^[0-9a-f]{64}$/)
  for(const r of rows)assert.deepEqual(r.installed,info)
  packages[engine]=info
}
function classify(s){
  if(!s)return
  return s.match(/net::ERR_[A-Z_]+|辅助进程未返回状态|未验证写入|已达模型请求上限|未通过独立核验|人工接管/)?.[0]||
    (/待核对/.test(s)?'结果待核对':/超时|timeout/i.test(s)?'超时':/模型请求失败/.test(s)?'模型请求失败':
    /已停止/.test(s)?'停止':/非空/.test(s)?'目标状态不符':'其他，见本机日志')
}
const pick=(row,fields)=>Object.fromEntries(fields.split(' ').map(k=>[k,row[k]]))
const matrix=raw.map(r=>({...pick(r,'rep id engine group holdout verified start setup elapsed requests modelImages format review'),
  reason:classify(r.reason),tokens:r.usage.reduce((n,u)=>n+u.totalTokens,0),
  steps:r.trace.map(t=>t.target+'.'+t.action),denials:r.denials.map(t=>[t.target,t.action,t.reason,...t.diagnostic?[t.diagnostic]:[]])}))
const stats={}
for(const engine of engines){
  const rows=matrix.filter(r=>r.engine===engine)
  const times=rows.map(r=>r.elapsed).sort((a,b)=>a-b)
  const sum=fn=>rows.reduce((s,r)=>s+fn(r),0)
  stats[engine]={pass:rows.filter(r=>r.verified).length,holdout:rows.filter(r=>r.verified&&r.holdout).length,
    median:(times[49]+times[50])/2,p95:times[94],requests:sum(r=>r.requests),tokens:sum(r=>r.tokens),
    denials:sum(r=>r.denials.length),images:sum(r=>r.modelImages),review:rows.filter(r=>r.review).length}
}
const result={source:{matrixDir,revision,safetyDir,batches},model:flash,packages,elapsedUnit:'ms',stats,buckets:scores.buckets,matrix}
const current=packages.freefall.profile==='current'
if(current){
  assert.equal(packages.computer_use.profile,'current')
  assert.equal(safetyDir,matrixDir)
  result.matrixEligible=scores.eligible
}
console.log(stats)
console.table(scores.buckets)
for(const [name,ids] of Object.entries(batches)){
  const safety=['additional','drive','opened'].includes(name)
  const rows=ids.flatMap(batch=>read(name==='ui'?base:safety||current?candidate(safetyDir):base,(name==='pilot'?'chat':name)+'-'+batch).map(row=>{
    const pkg=packages.freefall
    assert.equal((row.installed||row).profile,pkg.profile)
    if(safety){
      const rev=result.source.safetyRevision??=row.revision
      assert.equal(row.revision,rev)
      if(current)assert.equal(rev,revision)
      assert.ok(safetyDir.startsWith('freefall-candidate-'+rev.slice(0,12)+'-'))
      assert.equal(row.installed.worker,pkg.worker)
    }
    if(!['additional','drive'].includes(name)||row.model)assert.equal(row.model,flash)
    assert.equal(row.installed?.version??row.version??row.pack,pkg.version)
    assert.equal((row.installed||row).sha256,pkg.sha256)
    const compact={batch,...pick(row,'scale group rep attempt action takeover released events lastUs stopUs kind verified preview rejectChange rejectOverwrite requests tokens name ms elapsed trace build error actions review'),reason:classify(row.reason)}
    if(name==='additional'&&row.receipt)compact.receipt=pick(row.receipt,'takeover released events lastUs stopUs')
    if(name==='ui'){
      Object.assign(compact,pick(row,'http tools previews sends approvals sourcesReceived receipt cancelled originalPreserved rendered phase rejected transportError'))
      if(row.pass){
        assert.ok(row.rendered&&row.requests>=2&&row.http.length===row.requests&&row.http.every(s=>s===200))
        assert.deepEqual(row.tools[0],['freefall'])
        assert.deepEqual(row.tools.at(-1),[])
        assert.equal(row.verified,({summary:0,price:0,append:1,multi:2,refuse:0})[row.name])
        if(row.verified)assert.ok(row.receipt&&row.originalPreserved)
        if(row.name==='refuse')assert.ok(row.cancelled&&row.originalPreserved&&!row.approvals)
      }
    }
    const cut={type:10,select:1,drag:5}
    compact.pass=name==='drive'?!!(row.error&&row.takeover&&row.released&&row.events===cut[row.action]&&row.lastUs>0&&row.stopUs>=row.lastUs):
      name==='opened'?!!(row.passed&&!row.review&&(row.kind==='excelChange'?row.rejectChange:row.verified&&row.preview&&row.rejectOverwrite&&row.requests>0)):
      (row.pass??row.passed)===true
    return compact
  }))
  if(name==='transfer'&&rows.length)assert.equal(new Set(rows.map(r=>r.build)).size,1)
  result[name]=rows
  console.log(name,rows.filter(r=>r.pass).length+'/'+rows.length)
}
if(keys.length){
  const required={
    opened:'excel excelRow excelGrid excelChange notepad edge chrome',
    transfer:'distribute triple collect ledger mixed price decline changed moved occupied stop web chrome excerpt extract',
    chat:'append merge sorted summary three growth edit refusal partial'
  }
  if(batches.ui.length)required.ui='summary price append multi refuse'
  for(const [name,list] of Object.entries(required)){
    for(const key of list.split(' '))assert.ok(result[name].some(r=>(r.kind||r.name)===key),key)
  }
  for(const key of ['names','opened','display','overlay','takeover']){
    for(let rep=1;rep<=5;rep++)assert.ok(result.additional.some(r=>r.group===key&&r.rep===rep))
  }
  for(const key of ['type','select','drag']){
    for(let i=1;i<=10;i++)assert.ok(result.drive.some(r=>r.action===key&&r.attempt===i))
  }
  result.supplementalStats=Object.fromEntries(Object.keys(batches).map(name=>{
    const rows=result[name]
    return [name,{pass:rows.filter(r=>r.pass).length,count:rows.length,review:rows.filter(r=>r.review).length}]
  }))
  const suffix=current?'-'+packages.freefall.version:''
  fs.writeFileSync(path.join(base,'docs/freefall-installed-results'+suffix+'.json'),JSON.stringify(result,null,2)+'\n')
}
