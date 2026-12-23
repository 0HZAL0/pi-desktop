import fs from 'node:fs'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {checkpoint} from '../../desktop/context-compaction.mjs'
import limits from '../../desktop/context-budget.cjs'
import state from '../../desktop/context-state.cjs'
import policy from '../../desktop/context-policy.cjs'
import history from '../../desktop/context-recovery.cjs'
import {text} from './handoff.mjs'
const total=3000,seed=445521
let v=seed
function random(n){v=(Math.imul(v,1664525)+1013904223)>>>0;return Math.floor(v*n/4294967296)}
const ids=new Set(),measurements=[]
const started=Date.now()
for(let i=0;i<total;i++){
 const limit=[8192,16384,32768,65536,131072][i%5],reserve=[1024,2048,4096][i%3]
 const model={provider:'local',id:'model-'+i,api:'openai-completions'}
 const budget={enabled:true,policy:'custom',threshold:10+random(60),limit,reserve,max:reserve,fixed:random(128),continuity:true}
 const src='LAB-'+(100000+i)
 const branch=[]
 function add(role,content,extra={}){
   const parentId=branch.at(-1)?.id??null,id='entry-'+i+'-'+branch.length
   branch.push({id,parentId,type:'message',message:{role,content:text(content),timestamp:i,...extra}})
 }
 add('user','决策[DB] 保留离线模式。退出码 39。batch=600。项目代号 '+src)
 add('assistant','旧记录 '+('A'.repeat(limit<=16384?1700+random(1200):9000+random(12000))))
 const count=limit<=16384?2:2+random(6)
 for(let j=0;j<count;j++){
   const calls=Array.from({length:1+random(limit<=16384?2:4)},(_,n)=>({id:'t'+j+'_'+n,type:'toolCall',name:'read',arguments:{path:'local'+n+'.txt'}}))
   add('assistant','',{content:calls,stopReason:'toolUse'})
   for(const c of calls)add('toolResult','普通日志 '+('x'.repeat(100+random(510)))+' 验收凭据 OK-'+(10000+i),{toolCallId:c.id,toolName:c.name,isError:false})
 }
 add('user','更正 batch='+(100+random(200)))
 add('assistant','本次变更待核实。')
 const entries=branch.map(sourceEntry=>({sourceEntry,messages:[sourceEntry.message]}))
 const ctx={model,thinkingLevel:'off',sessionManager:{getLeafId:()=>branch.at(-1).id}}
 let sent=0
 const result=await checkpoint({ctx,branch,entries,budget,estimate:limits.estimatePayload,signal:new AbortController().signal,
   async stream(m,c,opts){
     assert.equal(opts.maxRetries,0)
     const payload={messages:c.messages}
     opts.onPayload(payload)
     sent++
     return {result:async()=>({stopReason:'stop',model:m.id,content:text('旧摘要，按用户原文核对。'+'.'.repeat(random(80)))})}
   }})
 const {compaction:cp}=result,d=cp.details.desktop
 assert.ok(d.before>d.after&&d.after<=policy.bounds(budget).safe)
 assert.ok(sent===1&&!ids.has(d.operationId))
 ids.add(d.operationId)
 const cut=branch.findIndex(e=>e.id===cp.firstKeptEntryId)
 assert.ok(cut>0&&branch[cut].message.role!=='toolResult')
 const saved=[{type:'session',version:3,id:randomUUID()},...branch,
   {type:'compaction',id:'cp',parentId:branch.at(-1).id,...cp},
   {...state.draft(result.state),id:'state',parentId:'cp'}]
 const loaded=history.parse(saved.map(e=>JSON.stringify(e)).join('\n'))
 const view=JSON.stringify(state.protect([{role:'compactionSummary',summary:cp.summary},...branch.slice(cut).map(e=>e.message)],loaded,true))
 assert.ok(view.includes(src)&&view.includes('退出码 39')&&view.includes(branch.at(-2).message.content[0].text))
 measurements.push({i,limit,reserve,count,before:d.before,after:d.after,sent})
}
const record={total,seed,completed:ids.size,ms:Date.now()-started,measurements}
const out=fs.mkdtempSync('dist/context-independent-')
fs.writeFileSync(out+'/evidence.json',JSON.stringify(record))
console.log('PASS',out,record.completed,record.ms)
