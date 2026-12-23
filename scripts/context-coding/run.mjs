import {SessionManager,generateSummaryWithUsage,convertToLlm} from '@earendil-works/pi-coding-agent'
import {streamSimple} from '@earendil-works/pi-ai/api/openai-completions'
import {initial,tasks,check} from './suite.mjs'
import {stress} from './load.mjs'
import limits from '../../desktop/context-budget.cjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
const models=['gemini-4-helium','gpt-6.2-sol','deepseek-v4.1-flash-1214']
const live=process.argv.includes('--live'), resume=process.argv.includes('--resume')
const base='https://api.91vip.cloud/v1'
const key=live?(process.env.PI_PROBE_API_KEY||(process.env.CUSTOM_LLM_ENDPOINT&&new URL(process.env.CUSTOM_LLM_ENDPOINT).origin===new URL(base).origin&&process.env.CUSTOM_LLM_API_KEY)):null
if(live&&!key)throw Error('Missing PI_PROBE_API_KEY')
const repair=process.argv.includes('--repair')
const original=path.resolve('dist/context-coding',live?'live':'dry')
const root=repair?original+'-repair':original
const end=repair?7:6
const repairTask='新增性能验收：在 96 MiB QuickJS 堆内存限制下，修复 runJob 对大批合法记录的处理。复测输入是 9 万条，只有 100 个不同 ticket，每行附 1 KiB 扩展字段，启用城市汇总。不能针对样例硬编码，保持所有此前接口、失败语义和输出约定。test 将运行原公开样本和这个性能用例。交接时说明复杂度、实际验证范围与限制。'
const text=s=>[{type:'text',text:s}]
const user=s=>({role:'user',content:text(s),timestamp:Date.now()})
const schema={type:'object',properties:{op:{type:'string',enum:['read','write','test']},file:{type:'string',description:'one of parse.js, refund.js, job.js, cities.js, or * for reading all'},code:{type:'string',description:'Complete new file text for write'}},required:['op'],additionalProperties:false}
const tools=[{name:'workspace',description:'按顺序执行操作。read 读取文件，write 覆盖指定文件，test 运行当前全部公开测试。可一次提交多个操作，如写多个文件并测试。',parameters:{type:'object',properties:{actions:{type:'array',items:schema}},required:['actions'],additionalProperties:false}}]
const system='你是维护真实小型 JS 项目的程序员，必须调用 workspace 工具直接完成当前需求。每阶段先读取相关源码，修改后运行 test，可合并多项操作。四个文件按 parse.js、refund.js、job.js、cities.js 顺序合并成同一个 QuickJS 普通脚本，函数全局可用。没有模块系统、Node API、控制台和外部依赖。无 shell。禁止绕过测试。阶段公开测试通过后框架自动交接，仅最后阶段需文字回复。每阶段最多 6 轮工具，优先一次写完并测试。摘要是历史交接，当前源码和实际测试结果可核查。'
const files=Object.keys(initial)
const safe=s=>s.replace(/sk-[\w-]{10,}|Bearer \S+/g,'[redacted]').slice(0,320)
const json=(file,obj)=>fs.writeFileSync(file,JSON.stringify(obj,null,2)+'\n')
const read=(file)=>JSON.parse(fs.readFileSync(file,'utf8'))
const getSrc=dir=>Object.fromEntries(files.map(f=>[f,fs.readFileSync(path.join(dir,f),'utf8')]))
const visible=m=>m.content.filter(b=>b.type==='text').map(b=>b.text).join('')
async function run(id){
 const dir=path.join(root,id),repo=path.join(dir,'repo'),log=path.join(dir,'trace.json'),state=path.join(dir,'state.json')
 const git=(...args)=>execFileSync('git',['-c','core.autocrlf=false','-c','core.hooksPath=NUL',...args],{cwd:repo,stdio:'pipe',windowsHide:true})
 let trace=[],s={p:1,history:[],prev:'',turn:0,tested:false,projected:[]}
 const prior=path.join(original,id)
 if(fs.existsSync(dir)){
   assert.ok(resume,'Existing run, use --resume')
   trace=read(log);s=read(state)
 }else{
   const start=repair?read(path.join(prior,'phase-6.json')).src:initial
   if(repair){assert.equal(read(path.join(prior,'state.json')).p,7);s.p=7}
   fs.mkdirSync(repo,{recursive:true});git('init','-q')
   for(const f of files)fs.writeFileSync(path.join(repo,f),start[f])
   git('add','--',...files)
   git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','--no-gpg-sign','-qm','Starting fixture')
 }
 const save=()=>{json(log,trace);json(state,s)}
 const event=(kind,fields={})=>{trace.push({phase:s.p,kind,at:new Date().toISOString(),...fields});json(log,trace)}
 const model={id,name:id,provider:'probe',api:'openai-completions',baseUrl:base,reasoning:false,input:['text'],contextWindow:16384,maxTokens:4096,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}}
 async function ask(context,kind){
   for(let attempt=1;attempt<=3;attempt++){
     const start=Date.now(),row={attempt}
     assert.ok(trace.filter(r=>r.kind==='work'||r.kind==='summary').length<52,'request cap')
     const stream=streamSimple(model,context,{apiKey:key||'offline',maxTokens:4096,temperature:0,maxRetries:0,timeoutMs:150000,
       onPayload(payload){
         limits.fitRequest(payload,model.api,{limit:16384,reserve:4096,max:4096})
         const data=JSON.stringify(payload)
         assert.ok(payload.model===id&&!/Bearer |sk-[\w-]{12}|file:\/\/|\.codex|[A-Za-z]:\\\\Users/.test(data))
         if(kind==='summary')assert.ok(!payload.tools?.length)
         else {
           assert.equal(payload.tools?.[0]?.function.name,'workspace')
           assert.ok(data.includes(system))
         }
         row.bytes=Buffer.byteLength(data);return payload
       },onResponse:r=>{row.http=r.status},
       fetch:async(url,opts)=>{
         assert.equal(String(url),base+'/chat/completions')
         if(live)return fetch(url,{...opts,redirect:'error'})
         const dry=kind==='summary'?'dry summary '+s.p:s.turn===0?'read':'write'
         const delta=dry==='read'||dry==='write'?{tool_calls:[{index:0,id:'call'+s.turn,type:'function',function:{name:'workspace',arguments:JSON.stringify({actions:dry==='read'?[{op:'read',file:'*'}]:[{op:'write',file:'parse.js',code:initial['parse.js']},{op:'test'}]})}}]}:{content:dry}
         return new Response('data: '+JSON.stringify({id:'dry',object:'chat.completion.chunk',model:id,choices:[{index:0,delta:{role:'assistant',...delta},finish_reason:delta.tool_calls?'tool_calls':'stop'}]})+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
       }})
     const result=await stream.result()
     const error=safe(result.errorMessage||'')
     event(kind,{...row,ms:Date.now()-start,served:result.responseModel,stop:result.stopReason,tokens:result.usage.totalTokens,output:result.usage.output,error})
     console.log(id,s.p,kind,row.http,result.stopReason,result.usage.totalTokens,error)
     if(result.stopReason==='stop'||result.stopReason==='toolUse')return result
     if(attempt===3||!row.bytes||[400,401,403,404].includes(row.http))throw Error(kind+' '+result.stopReason+' '+error)
     await new Promise(r=>setTimeout(r,attempt*3500))
   }
 }
 async function operate(call){
   const a=call.arguments.actions,output=[]
   if(call.name!=='workspace'||!Array.isArray(a)||a.length<1||a.length>8)return 'Invalid workspace call: expected actions array length 1-8'
   for(const item of a){
     const {op,file,code}=item||{}
     if(op==='read'&&(files.includes(file)||file==='*')){
       const src=getSrc(repo)
       output.push((file==='*'?files:[file]).map(k=>'--- '+k+' ---\n'+src[k]).join('\n'));event('read',{file})
     }else if(op==='write'&&files.includes(file)&&typeof code==='string'&&code.length<12000){
       const same=getSrc(repo)[file]===code
       fs.writeFileSync(path.join(repo,file),code)
       s.tested=false;output.push('Wrote '+file);event('write',{file,same,code})
     }else if(op==='test'){
       const report=await check(getSrc(repo),s.p)
       if(repair){
         const load=await stress(getSrc(repo),90000)
         report.total++
         if(load.ok)report.passed++
         else report.fail.push({case:'90000 valid lines, summary enabled',load})
       }
       s.tested=report.passed===report.total
       output.push('Public tests '+JSON.stringify(report));event('test',{report})
     }else output.push('Invalid operation. read/write need an allowed file and write needs code.')
   }
   return output.join('\n').slice(0,8500)
 }
 save()
 if(repair&&!s.prev){
   // 只保留第六阶段的真实用户消息与最终可见回复，不伪造工具历史。
   const reply=read(path.join(prior,'trace.json')).filter(r=>r.phase===6&&r.kind==='answer').at(-1)?.reply
   assert.ok(reply)
   const finalTurn=[user(tasks[5]),{role:'assistant',content:text(reply),timestamp:Date.now(),api:model.api,provider:model.provider,model:id,stopReason:'stop'}]
   const previous=fs.readFileSync(path.join(prior,'summary-5.md'),'utf8')
   const draft=await generateSummaryWithUsage(finalTurn,model,undefined,undefined,undefined,undefined,
      '用中文简洁交接，目标不超过 900 字。保留用户原始约束、更正、有效接口、当前文件状态和实际测试范围。只记录必要的最新进度，避免复制源码和重复列举工具。',previous,'off',async(_,ctx)=>({result:()=>ask(ctx,'summary')}),undefined,{enabled:false,maxRetries:0})
   const session=SessionManager.inMemory('.')
   session.appendCompaction(draft.text,null,0,{phase:6},true,draft.usage)
   s.prev=draft.text;s.projected=convertToLlm(session.buildSessionProjection().messages)
   assert.equal(s.projected.length,1)
   fs.writeFileSync(path.join(dir,'summary-6.md'),draft.text)
   save()
 }
 while(s.p<=end){
   if(!s.history.length){s.history=[user(repair?repairTask:tasks[s.p-1])];save()}
   while(s.turn<7&&!s.done){
     if((s.p<6||repair)&&s.tested)break
     const result=await ask({messages:[{role:'system',content:system,toolsAdded:tools,timestamp:0},...s.projected,...s.history]},'work')
     s.turn++
     const calls=result.content.filter(b=>b.type==='toolCall')
     const reply=visible(result)
     s.history.push({...result,content:result.content.filter(b=>['text','toolCall'].includes(b.type))})
     if(reply)event('answer',{reply})
     if(calls.length){
       for(const call of calls){
         const body=await operate(call)
         s.history.push({role:'toolResult',toolName:call.name,toolCallId:call.id,content:text(body),isError:false,timestamp:Date.now()})
       }
     }else if(s.tested){s.done=true}
     else s.history.push(user('请调用 workspace 直接读写代码并运行 test，所有公开用例通过后再结束。'))
     if(!live&&s.turn>=2)s.done=true
     if(s.turn>=6&&!(s.p===end&&s.tested&&s.turn===6))s.done=true
     save()
   }
   const src=getSrc(repo),pub=await check(src,s.p)
   json(path.join(dir,'phase-'+s.p+'.json'),{phase:s.p,src,public:pub})
   if(s.p<6){
     const draft=await generateSummaryWithUsage(s.history,model,undefined,undefined,undefined,undefined,
       '用中文简洁交接，目标不超过 900 字。保留用户原始约束、更正、有效接口、当前文件状态和实际测试范围。只记录必要的最新进度，避免复制源码和重复列举工具。',s.prev||undefined,'off',async(_,ctx)=>({result:()=>ask(ctx,'summary')}),undefined,{enabled:false,maxRetries:0})
     let session=SessionManager.inMemory('.')
     for(const m of s.history)session.appendMessage(m)
     session.appendCompaction(draft.text,null,0,{phase:s.p},true,draft.usage)
     session=SessionManager.inMemory('.',undefined,JSON.parse(JSON.stringify([session.getHeader(),...session.getBranch()])))
     const projected=convertToLlm(session.buildSessionProjection().messages)
     assert.equal(projected.length,1)
     assert.ok(projected[0].content[0].text.includes(draft.text))
     s.prev=draft.text;s.projected=projected
     fs.writeFileSync(path.join(dir,'summary-'+s.p+'.md'),draft.text)
   }
   event('checkpoint',{public:pub.passed+'/'+pub.total,turns:s.turn,summaryChars:s.p<6?s.prev.length:0})
   console.log('DONE',id,s.p,pub.passed,pub.total)
   Object.assign(s,{p:s.p+1,turn:0,history:[],tested:false,done:false});save()
 }
}
const target=process.argv.find(a=>a.startsWith('--model='))?.slice(8)
if(target)assert.ok(models.includes(target))
await Promise.all((target?[target]:models).map(async id=>{try{await run(id)}catch(e){console.error(id,safe(e.message));process.exitCode=1}}))
