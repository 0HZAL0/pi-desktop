// Limited to the approved gateway and model IDs. Record status and token counts only.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import path from 'node:path'
import {base,models,live,root,save,hash,zero} from './trial.mjs'
import {user,text,visible} from './handoff.mjs'
import {checkpoint} from '../../desktop/context-compaction.mjs'
import state from '../../desktop/context-state.cjs'
import limits from '../../desktop/context-budget.cjs'
import {convertToLlm} from '@earendil-works/pi-coding-agent'
const output=root('protocols-k')
fs.mkdirSync(output)
const origin=new URL(base).origin
const key=live?process.env.CUSTOM_LLM_API_KEY:'offline'
const samples=[['openai-completions',models[2],base],['openai-responses',models[0],base],
 ['anthropic-messages',models[2],origin],['google-generative-ai',models[1],origin+'/v1beta']]
async function run([api,id,baseUrl]){
 const model={id,api,name:id,provider:'probe',reasoning:false,baseUrl,input:['text'],contextWindow:32768,maxTokens:2048,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}}
 const {streamSimple}=await import('../../node_modules/@earendil-works/pi-ai/dist/api/'+api+'.js')
 const report={api,id,requests:[],ok:false}
 const record=()=>save(path.join(output,api+'.json'),report)
 const budget={...limits.budget({},2,model),continuity:true,enabled:true,policy:'custom',threshold:10}
 const a=(content,reason='stop')=>({role:'assistant',content,model:id,api,provider:'probe',stopReason:reason,usage:zero,timestamp:Date.now()})
 const rows=[user('首要约束，项目验收代号是 PINE84。'),a(text('归档的常规进度记录。'.repeat(350))),
   user('查看报告。'),a([{type:'toolCall',id:'call_R88',name:'read',arguments:{path:'audit.txt'}}],'toolUse'),
   {role:'toolResult',toolName:'read',toolCallId:'call_R88',content:text('编号 ZINC72'),isError:false,timestamp:Date.now()}]
 const branch=rows.map((message,i)=>({type:'message',message,id:'m'+i,parentId:i?'m'+(i-1):null}))
 const entries=branch.map(sourceEntry=>({sourceEntry,messages:[sourceEntry.message]}))
 async function send(kind,context,options={}){
   const row={kind,started:Date.now()}
   report.requests.push(row)
   record()
   const answer=await streamSimple(model,context,{...options,apiKey:key,temperature:0,maxRetries:0,timeoutMs:60000,maxTokens:options.maxTokens??1024,
    onPayload(p){
      if(options.onPayload)options.onPayload(p)
      else limits.fitRequest(p,api,{...budget,reserve:1024})
      const raw=JSON.stringify(p)
      if(kind==='resume')assert.ok(raw.includes('PINE84')&&raw.includes('ZINC72'))
      assert.ok(!/Bearer |sk-[\w-]{10}|file:\/\/|\.codex|[A-Za-z]:\\\\Users/i.test(raw))
      row.estimate=limits.estimatePayload(p)
      return p
    },fetch:async(url,opts)=>{
      const dest=new URL(url.url??url)
      assert.ok(dest.origin===origin&&!row.sent)
      if(!live)throw Error('dry run')
      row.sent=true
      record()
      const r=await fetch(url,{...opts,redirect:'error'})
      row.http=r.status
      const rid=r.headers.get('x-oneapi-request-id')||r.headers.get('x-new-api-request-id')||r.headers.get('x-request-id')
      if(rid)row.rid=hash(rid)
      return r
    }}).result()
   Object.assign(row,{ms:Date.now()-row.started,stop:answer.stopReason,usage:Object.fromEntries(Object.keys(zero).map(k=>[k,answer.usage[k]]))})
   record()
   if(live)assert.ok(row.sent&&row.http===200&&answer.stopReason==='stop')
   return answer
 }
 try{
   const first=await send('plain',{messages:[user('请只答 PINE84')]})
   assert.ok(visible(first).includes('PINE84'))
   const ctx={sessionManager:{getLeafId:()=>branch.at(-1).id},model,thinkingLevel:'off'}
   const {compaction}=await checkpoint({entries,branch,ctx,budget,signal:AbortSignal.timeout(62000),estimate:limits.estimatePayload,
     stream:async(m,c,opts)=>({result:()=>send('summary',c,opts)})})
   const kept=branch.findIndex(e=>e.id===compaction.firstKeptEntryId)
   assert.ok(kept>0)
   const messages=state.protect([{role:'compactionSummary',summary:compaction.summary,timestamp:Date.now()},...rows.slice(kept)],
    [...branch,{type:'compaction',...compaction}],true)
   const reply=await send('resume',{messages:[...convertToLlm(messages),user('只回答项目验收代号和报告的编号，用空格分隔。')]})
   report.ok=['PINE84','ZINC72'].every(s=>visible(reply).includes(s))
 }catch{report.failedAt=report.requests.at(-1)?.kind}
 record()
 console.log(api,report.ok,report.requests.map(t=>[t.kind,t.http,t.stop].join('/')).join(' '))
}
await Promise.all(samples.map(run))
