// Only explicitly selected runs are scored. Never merge a retest into a pilot.
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const dir=fileURLToPath(new URL('../../dist/freefall-runs/',import.meta.url))
const ids=process.argv.slice(2)
if(!ids.length||!ids.every(id=>/^[\da-f-]{36}$/.test(id)))throw Error('请输入需要合并的批次 UUID')
const rows=ids.flatMap(id=>fs.readFileSync(path.join(dir,id+'.jsonl'),'utf8').trim().split(/\r?\n/).map(s=>JSON.parse(s)))
const engines=['freefall','computer_use']
const models=['gemini-4-helium','gpt-6.2-sol','deepseek-v4.1-flash-1214']
const names=['release','form','frame','dynamic','editor','cell','rectangle','ellipse','transfer','excel']
const remaining=new Set(engines.flatMap(e=>models.flatMap(m=>names.map(n=>[e,m,n].join('/')))))
for(const {engine,model,id} of rows){
  const key=[engine,model,id].join('/')
  if(!remaining.delete(key))throw Error('不在首轮内或重复计分 '+key)
}
const passed=group=>group.filter(r=>r.verified).length+'/'+group.length
const sum=(group,fn)=>group.reduce((s,r)=>s+fn(r),0)
console.log('已测 '+rows.length+'/60，待复核 '+rows.filter(r=>r.review).length)
for(const engine of engines){
  const group=rows.filter(r=>r.engine===engine)
  if(!group.length)continue
  const times=group.map(r=>r.elapsed).sort((a,b)=>a-b)
  const per=p=>times[Math.ceil(p*times.length)-1]/1000
  const mid=times.length>>1
  const median=(times[mid]+times[(times.length-1)>>1])/2000
  console.log(engine,passed(group),{median,p95:per(.95),requests:sum(group,r=>r.requests??r.usage.length),
    tokens:sum(group,r=>sum(r.usage,u=>u.totalTokens)),denials:sum(group,r=>r.denials.length),cost:null})
  for(const category of new Set(group.map(r=>r.group))){
    const entries=group.filter(r=>r.group===category)
    console.log(category,passed(entries),...models.map(m=>passed(entries.filter(r=>r.model===m))))
  }
  for(const r of group.filter(r=>!r.verified))console.log(r.id,r.model,r.reason,r.review||'',r.denials.map(d=>d.target+'-'+d.reason))
}
if(remaining.size)console.log('未测',...remaining)
