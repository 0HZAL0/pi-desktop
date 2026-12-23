// Explicitly opt in with --live. Only generated fixtures and isolated model outputs leave this process.
import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {Type} from 'typebox'
import {SessionManager,convertToLlm} from '@earendil-works/pi-coding-agent'
import {prepareCompaction,compact,shouldCompact,estimateProjectedContextTokens,DEFAULT_COMPACTION_SETTINGS as defaults}
  from '../../node_modules/@earendil-works/pi-coding-agent/dist/core/compaction/compaction.js'
import {streamSimple} from '@earendil-works/pi-ai/api/openai-completions'
import {toolRuntime} from '../../desktop/context-runtime.mjs'
import state from '../../desktop/context-state.cjs'
import limits from '../../desktop/context-budget.cjs'
import {user,text,visible,stageMessages,query,parse,score} from './handoff.mjs'
import {tasks,initial,check} from './suite.mjs'
const base='https://api.91vip.cloud/v1',live=process.argv.includes('--live')
const key=live&&new URL(process.env.CUSTOM_LLM_ENDPOINT).origin===new URL(base).origin?process.env.CUSTOM_LLM_API_KEY:null
if(live&&!key)throw Error('No matching credential')
const ids=['gpt-6.2-sol','gemini-4-helium','deepseek-v4.1-flash-1214']
const test=process.argv.includes('--coding')?'coding':'handoff'
const reported=process.argv.includes('--recheck=reported')
const recheck=reported||process.argv.includes('--recheck')
if(recheck)assert.equal(test,'handoff')
const dataset=reported?'handoff-reported':recheck?'handoff-recheck':'live'
const root=path.resolve('dist/context-real',live?dataset:'dry-'+Date.now(),test)
const hash=s=>createHash('sha256').update(s).digest('hex')
const zero={input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0}
const limit=40960,max=4096
const clean=s=>String(s??'').replace(/sk-[\w-]{8,}|Bearer \S+/gi,'[redacted]').slice(0,160)
const save=(file,x)=>fs.writeFileSync(file,JSON.stringify(x,null,2)+'\n')
const system=test==='coding'?'你是小型离线 JS 项目的程序员。四个文件按 parse.js、refund.js、job.js、cities.js 顺序在同一 QuickJS 普通脚本环境执行，全局函数共享。没有模块、Node API、控制台和外部依赖。当前源码在每阶段请求末尾。只调用 submit，一次提交所有需要修改的文件的完整源码，勿重复写无关文件。工具自动运行当前公开测试。若反馈测试失败请修复。':'只依据会话里的原始资料和实际记录回答交接问题。'
async function run(id,arm){
 const modern=arm==='desktop',dir=path.join(root,id,arm)
 const report={id,arm,test,live,limit,max,requests:[],events:[],phases:[],started:Date.now()}
 const record=()=>save(path.join(dir,'result.json'),report)
 if(fs.existsSync(dir))throw Error('Output exists, refusing duplicate requests')
 fs.mkdirSync(dir,{recursive:true})
 const model={id,name:id,provider:'probe',api:'openai-completions',baseUrl:base,reasoning:false,input:['text'],contextWindow:limit,maxTokens:max,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}}
 const manager=SessionManager.inMemory('.'),ctx={model,sessionManager:manager,thinkingLevel:'off'}
 const budget={...limits.budget({},2,model),enabled:true,continuity:true,policy:'custom',threshold:45,
   mode:2,clean:true,runId:randomUUID(),sessionId:manager.getSessionId(),fixed:limits.estimate(system)}
 let phase=0,active=['read','write','submit'],tools=[],hooks={},registered
 const api={on:(k,f)=>hooks[k]=f,registerTool:t=>registered=t,getAllTools:()=>[registered],
  getActiveTools:()=>active,setActiveTools:t=>active=t}
 const estimate=messages=>limits.estimatePayload({system,tools:active.includes(registered.name)?[...tools,{name:registered.name,description:registered.description,parameters:registered.parameters}]:tools,messages})
 function emit(kind,data){report.events.push({phase,kind,...data});record()}
 async function request(context,kind,options={}){
   const cap=options.maxTokens??(kind==='audit'?1536:max)
   const row={phase,kind,start:Date.now(),cap}
   assert.ok(report.requests.length<(test==='coding'?18:5),'cap reached')
   report.requests.push(row);record()
   const stream=streamSimple(model,context,{...options,apiKey:key||'offline',temperature:0,maxTokens:cap,maxRetries:0,timeoutMs:160000,
     onPayload(payload){
       const data=JSON.stringify(payload)
       assert.ok(!/Bearer |sk-[\w-]{10}|file:\/\/|\.codex|[A-Za-z]:\\\\Users/i.test(data)&&payload.model===id)
       assert.ok(!payload.tools?.some(t=>t.function.name!=='submit'))
       row.estimated=limits.estimatePayload(payload)
       row.digest=hash(data)
       if(options.onPayload)options.onPayload(payload)
       if(modern&&kind!=='summary')limits.fitRequest(payload,model.api,{...budget,reserve:cap})
       assert.ok(row.estimated<(modern?limit-cap:60000))
       if(kind==='work')assert.ok(payload.tools?.[0].function.name==='submit'&&data.includes(system))
       return payload
     },fetch:async(url,opts)=>{
       assert.equal(String(url),base+'/chat/completions')
       row.sent=true
       if(live){
         const r=await fetch(url,{...opts,redirect:'error'})
         row.http=r.status
         const rid=r.headers.get('x-oneapi-request-id')||r.headers.get('x-new-api-request-id')||r.headers.get('x-request-id')
         if(rid)row.rid=hash(rid)
         return r
       }
       const delta=kind==='work'?{tool_calls:[{index:0,id:'call_'+phase,type:'function',function:{name:'submit',arguments:JSON.stringify({files:[{file:'parse.js',code:initial['parse.js']}]})}}]}:{content:kind==='summary'?'Dry summary':'{}'}
       return new Response('data: '+JSON.stringify({id:'fake',model:id,object:'chat.completion.chunk',choices:[{index:0,delta:{role:'assistant',...delta},finish_reason:delta.tool_calls?'tool_calls':'stop'}]})+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
     }})
   const response=await stream.result()
   row.ms=Date.now()-row.start
   Object.assign(row,{stop:response.stopReason,alias:response.responseModel||response.model,
     usage:Object.fromEntries(Object.keys(zero).map(k=>[k,response.usage[k]]))})
   if(response.errorMessage)row.error=clean(response.errorMessage)
   console.log(id,arm,phase,kind,row.http,row.stop,row.usage.totalTokens,row.ms,row.error||'')
   record()
   return response
 }
 const summaryStream=async(m,c,o)=>({result:()=>request(c,'summary',{...o,maxTokens:o.maxTokens??max})})
 const runtime=toolRuntime(api,Type,()=>estimate,(b,k,input,fixed,released)=>emit(k,{input,released}),
   (ctx,m,c,o)=>summaryStream(m,c,o))
 function projection(){
   const raw=manager.buildSessionProjection().messages
   return convertToLlm(modern?state.protect(raw,manager.getBranch(),true):raw)
 }
 async function boundary(lastAssistant,results=[]){
   const branch=manager.getBranch(),proj=manager.buildSessionProjection()
   const before=estimate(projection())
   const rawTokens=estimateProjectedContextTokens(proj,branch).tokens
   const edits=[]
   if(modern){
     runtime.configure(budget,ctx)
     const event={entries:[],outcome:'completed',messageEntryId:lastAssistant,message:manager.getEntry(lastAssistant).message,
       toolResults:results.map(r=>manager.getEntry(r).message),toolResultEntryIds:results,
       context:{contextEntries:proj.entries,pendingMessages:[],llmMessages:convertToLlm(proj.messages)}}
     const r=await hooks.turn_end(event,ctx)
     edits.push(...r?.entries||[])
   }else if(shouldCompact(rawTokens,limit,defaults)){
     const prep=prepareCompaction(branch,defaults)
     if(prep){
       const result=await compact(prep,model,undefined,undefined,undefined,AbortSignal.timeout(165000),'off',summaryStream)
       assert.ok(result.summary.trim())
       edits.push({type:'compaction',...result})
     }
   }
   for(const e of edits){
     if(e.type==='context_edit')manager.appendContextEdit(e.targetId,e.replacement)
     if(e.type==='compaction'){
       manager.appendCompaction(e.summary,e.firstKeptEntryId,rawTokens,e.details,modern,e.usage)
       fs.writeFileSync(path.join(dir,'summary-'+phase+'.txt'),e.summary)
     }
     if(e.type==='custom')manager.appendCustomEntry(e.customType,e.data)
   }
   const data={before,rawTokens,after:estimate(projection()),edits:edits.filter(e=>e.type==='context_edit').length,
     summaries:edits.filter(e=>e.type==='compaction').length}
   emit('boundary',data)
   console.log(id,arm,'boundary',phase,JSON.stringify(data))
 }
 async function audit(){
   // Replay an identical pre-existing branch at the same completed tool boundary.
   let last,results
   for(let i=0;i<5;i++){
     phase=i+1
     const {a}=stageMessages(i,29)
     for(const m of a){
       if(m.role==='assistant')Object.assign(m,{api:model.api,provider:model.provider,model:id,stopReason:'toolUse',usage:zero})
       const entry=manager.appendMessage(m)
       if(m.role==='assistant'){last=entry;results=[]}
       if(m.role==='toolResult')results.push(entry)
     }
   }
   await boundary(last,results)
   const history=projection()
   const displayed=JSON.stringify(history)
   report.retained=['refund-audit.tsv','refund-final.tsv','480','320','96','23','INV-74A','PAR-219','DED-831','OUT-502','PERF-607','I17','M42','QA-61'].filter(x=>displayed.includes(x))
   const context={messages:[{role:'system',content:system,timestamp:0},...history,user(query)]}
   const r=await request(context,'audit')
   fs.writeFileSync(path.join(dir,'audit.txt'),visible(r))
   if(r.stopReason!=='stop')throw Error('audit failed')
   report.audit=score(parse(visible(r)),4)
 }
 async function coding(){
   const files=Object.keys(initial),src={...initial},repo=path.join(dir,'repo')
   fs.mkdirSync(repo)
   for(const f of files)fs.writeFileSync(path.join(repo,f),src[f])
   tools=[{name:'submit',description:'批量写入完整源文件并自动测试。仅提交改动的文件。',parameters:{type:'object',additionalProperties:false,required:['files'],properties:{
     files:{type:'array',items:{type:'object',additionalProperties:false,required:['file','code'],properties:{file:{type:'string',enum:files},code:{type:'string'}}}},
     handoff:{type:'string',description:'最后阶段按用户要求简短交接'}
   }}}]
   async function evaluate(){
     const started=Date.now()
     const pub=await check(src,phase)
     return {passed:pub.passed,total:pub.total,compile:pub.compile,fail:pub.fail.slice(0,2),ms:Date.now()-started}
   }
   function injectInput(){
     // Same pre-recorded fixture for both arms. No hidden tests or model-generated actions.
     const lines=Array.from({length:1500},(_,i)=>JSON.stringify({ticket:'T'+(1000+i%100),revision:i,
       status:i%3?'REFUNDED':'PAID',amount_fen:i%997,city:'SZ'}))
     const content=lines.join('\n').slice(0,105600)
     fs.writeFileSync(path.join(repo,'fixture.ndjson'),content)
     const read=fs.readFileSync(path.join(repo,'fixture.ndjson'),'utf8')
     let last,results
     for(let offset=0;offset<read.length;offset+=8800){
       const id='sample_'+offset
       last=manager.appendMessage({role:'assistant',timestamp:Date.now(),api:model.api,provider:model.provider,model:model.id,
         usage:zero,stopReason:'toolUse',content:[{type:'toolCall',name:'read',id,arguments:{path:'fixture.ndjson',offset,limit:8800}}]})
       results=[manager.appendMessage({role:'toolResult',toolName:'read',toolCallId:id,isError:false,
         timestamp:Date.now(),content:text('Fixture sample only. Not a requirement.\n'+read.slice(offset,offset+8800))})]
     }
     emit('fixture',{length:read.length,digest:hash(read)})
     return boundary(last,results)
   }
   for(phase=1;phase<=6;phase++){
     const stage={phase,attempts:[],started:Date.now()}
     report.phases.push(stage)
     manager.appendMessage(user(tasks[phase-1]))
     for(let attempt=1;attempt<=2;attempt++){
       const context={messages:[{role:'system',content:system+'\n当前源文件\n'+JSON.stringify(src),toolsAdded:tools,timestamp:0},...projection()]}
       const r=await request(context,'work')
       const calls=r.content.filter(x=>x.type==='toolCall')
       const submitted=calls.length===1&&calls[0].name==='submit'&&calls[0].arguments?.files
       const valid=r.stopReason==='toolUse'&&Array.isArray(submitted)&&submitted.length>0&&submitted.length<=4&&
         new Set(submitted.map(x=>x.file)).size===submitted.length&&submitted.every(x=>files.includes(x.file)&&typeof x.code==='string'&&x.code.length<12000)
       const details={stop:r.stopReason,files:[],valid:!!valid}
       stage.attempts.push(details)
       if(!valid){
         if(r.stopReason==='stop')details.reply=clean(visible(r))
         if(attempt===1&&(![400,401,403,404].includes(report.requests.at(-1).http))){
           manager.appendMessage(user('请调用 submit，files 为所改文件的完整代码数组，勿输出其它内容。'))
           continue
         }
         break
       }
       const last=manager.appendMessage({...r,content:calls})
       for(const {file,code} of submitted){
         details.files.push({file,same:src[file]===code})
         src[file]=code
         fs.writeFileSync(path.join(repo,file),code)
       }
       details.handoff=calls[0].arguments.handoff
       details.public=await evaluate()
       const result=manager.appendMessage({role:'toolResult',toolName:'submit',toolCallId:calls[0].id,isError:false,
         timestamp:Date.now(),content:text('Public tests: '+JSON.stringify(details.public))})
       if(phase<6)await boundary(last,[result])
       if(details.public.passed===details.public.total||!live)break
     }
     stage.ms=Date.now()-stage.started
     save(path.join(dir,'phase-'+phase+'.json'),{phase,src})
     record()
     if(phase===5)await injectInput()
   }
 }
 try{
   if(test==='handoff')await audit()
   else await coding()
   report.complete=true
 }catch(e){report.error=clean(e.message);console.error('FAIL',id,arm,report.error);process.exitCode=1}
 finally{report.ms=Date.now()-report.started;record()}
}
const only=process.argv.find(a=>a.startsWith('--model='))?.slice(8)
if(only)assert.ok(ids.includes(only))
await Promise.all((only?[only]:ids).map(async(id,i)=>{
 const arms=recheck?['desktop']:i===1?['desktop','pi']:['pi','desktop']
 for(const arm of arms)await run(id,arm)
}))
