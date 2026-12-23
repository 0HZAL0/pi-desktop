// Isolated synthetic projects only. No access to a real provider unless --live is explicit.
import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {EventEmitter} from 'node:events'
import assert from 'node:assert/strict'
import {SessionManager,convertToLlm} from '@earendil-works/pi-coding-agent'
import {Type} from 'typebox'
import {streamSimple} from '@earendil-works/pi-ai/api/openai-completions'
import {shouldCompact,compact,prepareCompaction,estimateProjectedContextTokens,DEFAULT_COMPACTION_SETTINGS as defaults} from '../../node_modules/@earendil-works/pi-coding-agent/dist/core/compaction/compaction.js'
import {toolRuntime} from '../../desktop/context-runtime.mjs'
import state from '../../desktop/context-state.cjs'
import limits from '../../desktop/context-budget.cjs'
import {estimatedQuota} from './pricing.mjs'
export const models=['gpt-6.2-sol','gemini-4-helium','deepseek-v4.1-flash-1214']
export const live=process.argv.includes('--live')
export const hash=data=>createHash('sha256').update(data).digest('hex')
export const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
export const save=(file,x)=>{fs.writeFileSync(file+'.tmp',JSON.stringify(x));fs.renameSync(file+'.tmp',file)}
export const base='https://api.91vip.cloud/v1'
const key=live&&new URL(process.env.CUSTOM_LLM_ENDPOINT).origin===new URL(base).origin?process.env.CUSTOM_LLM_API_KEY:null
if(live)assert.ok(key,'Gateway configuration missing')
export const zero={input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0}
export function trial({id,arm='desktop',threshold=10,trialNative=false,limit=32768,system,tools=[],entries,record=()=>{},requests=[],cap=112,dry,timeout=110000}){
 assert.ok(models.includes(id))
 const modern=arm==='desktop'
 const manager=SessionManager.inMemory('.',undefined,entries)
 const model={id,name:id,provider:'probe',api:'openai-completions',baseUrl:base,reasoning:false,input:['text'],contextWindow:limit,maxTokens:4096,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}}
 const ctx={model,sessionManager:manager,thinkingLevel:'off'}
 const budget={...limits.budget({},2,model),continuity:true,enabled:true,clean:true,mode:2,threshold,trialNative,policy:trialNative?'native':'custom',
   sessionId:manager.getSessionId(),runId:randomUUID(),fixed:limits.estimate(system)}
 let active=[...new Set(['read',...tools.map(t=>t.name)])],reader,phase=0
 const hooks={},events=new EventEmitter()
 const api={on:(k,fn)=>hooks[k]=fn,getActiveTools:()=>active,setActiveTools:xs=>active=xs,registerTool:x=>reader=x,getAllTools:()=>[...tools,reader]}
 const available=()=>active.includes(reader.name)?[...tools,{name:reader.name,description:reader.description,parameters:reader.parameters}]:tools
 const estimate=messages=>limits.estimatePayload({system,tools:available(),messages})
 const history=()=>{
   const raw=manager.buildSessionProjection().messages
   return convertToLlm(modern?state.protect(raw,manager.getBranch(),true):raw)
 }
 async function request(context,kind,opts={}){
   assert.ok(requests.length<cap,'request limit')
   const maxTokens=opts.maxTokens??4096
   const row={phase,kind,started:Date.now(),maxTokens}
   requests.push(row)
   const result=streamSimple(model,context,{...opts,apiKey:key||'dry',temperature:0,maxTokens,maxRetries:0,timeoutMs:timeout,
    onPayload(payload){
      if(opts.onPayload)opts.onPayload(payload)
      if(modern&&kind!=='summary')limits.fitRequest(payload,model.api,{...budget,reserve:maxTokens})
      const data=JSON.stringify(payload)
      assert.ok(!/Bearer |sk-[\w-]{10}|file:\/\/|\.codex|[A-Za-z]:\\\\Users/i.test(data)&&payload.model===id)
      assert.ok(!payload.tools?.some(t=>!available().some(a=>a.name===t.function.name)))
      if(kind==='work'){
        assert.equal(payload.tools?.length,available().length)
        assert.ok(data.includes(system))
      }
      row.digest=hash(data)
      row.estimate=limits.estimatePayload(payload)
      row.incremental=data.includes('<previous-summary>')
      return payload
    },fetch:async(url,options)=>{
      assert.equal(String(url),base+'/chat/completions')
      assert.ok(!row.sent)
      row.sent=true
      if(live){
        record()
        const res=await fetch(url,{...options,redirect:'error'})
        row.http=res.status
        const rid=res.headers.get('x-oneapi-request-id')||res.headers.get('x-new-api-request-id')||res.headers.get('x-request-id')
        if(rid)row.rid=hash(rid)
        return res
      }
      const delta=dry?.(kind,phase,context)??{content:'压缩记录 '+phase+'。依据用户原文继续。'}
      return new Response('data: '+JSON.stringify({id:'dry',model:id,object:'chat.completion.chunk',choices:[{index:0,delta:{role:'assistant',...delta},finish_reason:delta.tool_calls?'tool_calls':'stop'}]})+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
    }})
   const response=await result.result()
   row.ms=Date.now()-row.started
   row.stop=response.stopReason
   if(row.stop==='error'){
     const s=response.errorMessage||''
     row.reason=/temporarily reserved/i.test(s)?'reserved':/quota|balance|余额|额度/i.test(s)?'quota':
       /permission|denied|forbidden|权限/i.test(s)?'permission':/rate.limit/i.test(s)?'rate-limit':'other'
   }
   row.alias=response.responseModel||response.model
   row.usage=Object.fromEntries(Object.keys(zero).map(k=>[k,response.usage[k]]))
   const {totalTokens,output,cacheRead}=row.usage
   row.estimatedQuota=estimatedQuota(id,{input:totalTokens-output,output,cacheRead})
   if(live)record()
   return response
 }
 const stream=async(m,c,o)=>({result:()=>request(c,'summary',o)})
 const runtime=toolRuntime(api,Type,()=>estimate,()=>{},(_,m,c,o)=>stream(m,c,o),events)
 const begin=p=>{phase=p;budget.runId=randomUUID();if(modern)runtime.configure(budget,ctx)}
 async function boundary(last,results=[]){
   const branch=manager.getBranch(),proj=manager.buildSessionProjection(),start=requests.length
   const raw=estimateProjectedContextTokens(proj,branch).tokens
   const before=estimate(history())
   let drafts=[]
   if(modern){
     const event={entries:[],outcome:'completed',messageEntryId:last,message:manager.getEntry(last).message,
       toolResults:results.map(r=>manager.getEntry(r).message),toolResultEntryIds:results,
       context:{contextEntries:proj.entries,pendingMessages:[],llmMessages:convertToLlm(proj.messages)}}
     drafts=(await hooks.turn_end(event,ctx))?.entries??[]
   }else if(shouldCompact(raw,limit,defaults)){
     const prep=prepareCompaction(branch,defaults)
     if(prep){
       const result=await compact(prep,model,undefined,undefined,undefined,AbortSignal.timeout(timeout),'off',stream)
       assert.ok(result.summary.trim())
       drafts=[{type:'compaction',...result}]
     }
   }
   for(const e of drafts){
     if(e.type==='context_edit')manager.appendContextEdit(e.targetId,e.replacement)
     if(e.type==='compaction')manager.appendCompaction(e.summary,e.firstKeptEntryId,raw,e.details,modern,e.usage)
     if(e.type==='custom')manager.appendCustomEntry(e.customType,e.data)
   }
   const after=estimate(history())
   return {before,after,raw,sent:requests.slice(start).filter(t=>t.sent).length,edits:drafts.filter(e=>e.type==='context_edit').length,
     committed:drafts.filter(e=>e.type==='compaction').length}
 }
 const work=async()=>{
   const messages=history()
   if(modern)runtime.measured(estimate(messages))
   return request({messages:[{role:'system',content:system,toolsAdded:available(),timestamp:0},...messages]},'work')
 }
 return {begin,advance:p=>{phase=p},boundary,manager,model,history,work,request,requests,events,
   page:args=>reader.execute('read-page',args,undefined,undefined,ctx)}
}
export const root=(name)=>path.resolve('dist/context-real',live?name:'dry-'+name+'-'+Date.now())
