import {initial,check,cases} from './suite.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {QuickJS} from 'quickjs-wasi'
const root=path.resolve('dist/context-coding/live')
const wasm=await WebAssembly.compile(fs.readFileSync(new URL(import.meta.resolve('quickjs-wasi/quickjs.wasm'))))
const get=file=>JSON.parse(fs.readFileSync(file,'utf8'))
const put=(f,obj)=>fs.writeFileSync(f,JSON.stringify(obj,null,2)+'\n')
const sum=(a,k)=>a.reduce((n,r)=>n+(r[k]||0),0)
const score=r=>r.passed+'/'+r.total
// 在宿主侧限定的目录读写真实文件，沙箱代码只获得 read/write 回调。
async function verifyIO(dir,src,p){
  const name=path.join(dir,'io-'+p)
  fs.mkdirSync(name,{recursive:true})
  const c=cases(p,true).find(c=>c.name==='multi-page stress')
  const input=path.join(name,'settlements.ndjson')
  fs.writeFileSync(input,c.input.join('\n')+'\n')
  const lines=fs.readFileSync(input,'utf8').split('\n').slice(0,-1)
  const reads=[],writes=[]
  let previousPage
  const deadline=Date.now()+4500
  const vm=await QuickJS.create({wasm,memoryLimit:96*1024*1024,interruptHandler:()=>Date.now()>deadline})
  try{
    vm.newFunction('readPage',(a,b)=>{
      previousPage?.dispose()
      const offset=a.toNumber(),limit=b.toNumber()
      if(reads.length>4000||!Number.isInteger(limit)||limit<1||limit>5000)throw Error('read limit')
      reads.push([offset,limit])
      previousPage=vm.hostToHandle(lines.slice(offset,offset+limit))
      return previousPage
    }).consume(h=>vm.setProp(vm.global,'readPage',h))
    vm.newFunction('writeResult',(a,b)=>{
      const file=a.toString(),text=b.toString()
      if(writes.length>2||text.length>300000)throw Error('output limit')
      writes.push([file,text])
      return vm.undefined
    }).consume(h=>vm.setProp(vm.global,'writeResult',h))
    vm.evalCode(Object.keys(initial).map(k=>src[k]).join('\n;\n')).dispose()
    const rc=vm.evalCode('runJob(readPage,writeResult)').consume(h=>h.toNumber())
    const correct=rc===0&&JSON.stringify(writes)===JSON.stringify(c.expected.files)
    if(correct)for(const [file,text] of c.expected.files){
      fs.writeFileSync(path.join(name,file),writes.find(w=>w[0]===file)[1])
      assert.equal(fs.readFileSync(path.join(name,file),'utf8'),text)
    }
    return {correct,rc,first:reads[0],last:reads.at(-1),readCount:reads.length,max:Math.max(...reads.map(r=>r[1])),writes:writes.map(([file,text])=>[file,text.split('\n').length-1])}
  }catch(e){return {correct:false,error:e.message}}
  finally{previousPage?.dispose();vm.dispose()}
}
const all=[]
for(const id of fs.readdirSync(root)){
  const dir=path.join(root,id)
  const trace=get(path.join(dir,'trace.json')),phases=[]
  const calls=trace.filter(r=>r.kind==='work'||r.kind==='summary')
  const summary=calls.filter(r=>r.kind==='summary')
  const count=k=>trace.filter(r=>r.kind===k).length
  for(let p=1;p<=6;p++){
    const file=path.join(dir,'phase-'+p+'.json')
    if(!fs.existsSync(file))break
    const {src,public:pub}=get(file)
    const observed=await check(src,p)
    assert.deepEqual(observed,pub)
    const hidden=await check(src,p,true)
    const result={p,public:score(pub),hidden:score(hidden),fail: hidden.fail,compile:hidden.compile}
    const a=trace.filter(r=>r.phase===p)
    result.files=a.filter(r=>r.kind==='write').map(r=>r.file)
    result.tests=a.filter(r=>r.kind==='test').map(r=>score(r.report))
    result.chars=a.find(r=>r.kind==='checkpoint')?.summaryChars
    if([3,4,6].includes(p))result.io=await verifyIO(dir,src,p)
    if(p===6){
      for(const [file,content] of Object.entries(src))assert.equal(fs.readFileSync(path.join(dir,'repo',file),'utf8'),content)
      const extra=await check(src,p,'differential')
      result.random=score(extra);result.randomFails=extra.fail
    }
    phases.push(result)
  }
  const r={id,phases,requests:calls.length,errors:calls.filter(x=>!['toolUse','stop'].includes(x.stop)),aliases:[...new Set(calls.map(r=>r.served).filter(Boolean))],tokens:sum(calls,'tokens'),output:sum(calls,'output'),summaryTokens:sum(summary,'tokens'),workTokens:sum(calls,'tokens')-sum(summary,'tokens'),workMs:sum(calls,'ms'),summaries:summary.filter(r=>r.stop==='stop').length,
    reads:count('read'),writes:count('write'),same:trace.filter(a=>a.same).length,tests:count('test'),testFailures:trace.filter(a=>a.kind==='test'&&a.report.total!==a.report.passed).length,final:trace.filter(a=>a.phase===6&&a.kind==='answer').at(-1)?.reply}
  put(path.join(dir,'evaluation.json'),r)
  console.log(id,r.requests,r.tokens,'tokens',phases.map(a=>a.hidden).join(' '),phases.at(-1)?.random||'',phases.at(-1)?.io||'')
  all.push(r)
}
if(all.length===3&&all.every(a=>a.phases.length===6))put(path.join(root,'..','results.json'),all)
