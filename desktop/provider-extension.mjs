import {providerConfig} from './provider-runtime.mjs'
// Receive credentials once over the private IPC pipe, outside CLI args and tool environments.
import limits from './context-budget.cjs'
import policy from './context-policy.cjs'
import windows from './context-window.js'
import attachments from './attachment-record.cjs'
import contextTools from './context-tools.cjs'
import state from './context-state.cjs'
import continuation from './continuation.cjs'
import {toolRuntime} from './context-runtime.mjs'
export default async function(pi){
  const providers=await new Promise((resolve,reject)=>{
    process.once('message',resolve)
    process.once('disconnect',()=>reject(Error('模型配置连接已断开')))
    process.send('providers')
  })
  const {Type}=await import('typebox')
  let services=[]
  const requests=new Map()
  pi.registerTool({
    name:'desktop_resource',label:'工作工具',description:'List enabled resources with operation list, then use the exact operation. argument is a query, URL, or MCP JSON string.',
    defaultActive:false,
    parameters:Type.Object({operation:Type.String(),argument:Type.Optional(Type.String())}),
    async execute(id,input){
      if(input.operation==='list')return {content:[{type:'text',text:services.join('\n')}],details:{}}
      if(!process.connected)throw Error('桌面端连接不可用')
      const result=await new Promise((resolve,reject)=>{
        requests.set(id,{resolve,reject})
        process.send({type:'resource',id,input},e=>{if(e){requests.delete(id);reject(e)}})
      })
      if(result.error)throw Error(result.error)
      return {content:[{type:'text',text:result.text}],details:{}}
    }
  })
  const gates=new Map()
  process.on('disconnect',()=>{
    for(const done of gates.values())done({block:true,reason:'审批连接已关闭'})
    gates.clear()
    for(const job of requests.values())job.reject(Error('连接已中断'))
    requests.clear()
  })
  pi.on('tool_call',event=>{
    if(['desktop_resource','read','find','ls','grep',contextTools.name,attachments.reader].includes(event.toolName))return
    if(!process.connected||!event.toolCallId)return {block:true,reason:'缺少审批连接'}
    return new Promise(resolve=>{
      const id=event.toolCallId
      gates.set(id,resolve)
      process.send({type:'authorize',id,name:event.toolName,input:event.input},error=>{
        if(error){gates.delete(id);resolve({block:true,reason:'无法请求审批'})}
      })
    })
  })
  let generation={}
  let attachmentRecord
  pi.registerTool({
    ...attachments.readerSpec(Type),label:'读取引用文件',defaultActive:false,
    async execute(_id,args,signal,_update,ctx){
      if(signal?.aborted||generation.budget?.automated)throw Error('当前任务无法读取附件')
      return attachments.lookup(state.effectiveUsers(ctx.sessionManager.getBranch()),args)
    }
  })
  function enableReader(record){
    const active=pi.getActiveTools()
    const enabled=!generation.budget?.automated&&(attachments.hasPaths(record)||
      session?.sessionManager.getBranch().some(e=>attachments.marker(e)&&attachments.hasPaths(e.data)))
    if(!!enabled!==active.includes(attachments.reader))
      pi.setActiveTools(enabled?[...active,attachments.reader]:active.filter(t=>t!==attachments.reader))
  }
  // Pi appends the user entry immediately after the message_end extension hook.
  // The direct parent and digest identify the turn even across branch copies.
  pi.on('message_end',({message})=>{
    if(message.role!=='user')return
    const pending=attachmentRecord
    attachmentRecord=undefined
    pi.appendEntry(attachments.type,attachments.bind(message,pending))
  })
  let prompt='',session,nativeCompact=true
  const visible=state.visible
  const projected=messages=>messages.filter(visible).map(({role,content,summary,toolCallId,toolName})=>
    ({role,content,summary,toolCallId,toolName}))
  function workEstimator(ctx,preview){
    const active=new Set(pi.getActiveTools())
    if(preview&&[1,2].includes(preview.mode)){
      if(preview.reader===false)active.delete(contextTools.name)
      else active.add(contextTools.name)
    }
    const tools=pi.getAllTools().filter(t=>active.has(t.name)).map(({name,description,parameters})=>({name,description,parameters}))
    const system=preview?(preview.nativePrompt?ctx.getSystemPrompt():undefined):prompt??ctx.getSystemPrompt()
    return messages=>limits.estimatePayload({system,tools,params:preview?undefined:generation.params,
      messages:projected(messages.filter(m=>m.role!=='system'))})
  }
  function contextStats({modelKey,fallback,resumeAnchor,acceptsImages,continuity,preview}){
    const manager=session.sessionManager
    const sessionId=manager.getSessionId(),leafId=manager.getLeafId()
    const branch=manager.getBranch()
    const pendingUser=!fallback&&!resumeAnchor
    const {dropsAttachments,requiresImage}=state.inputPolicy(branch,!resumeAnchor)
    if(resumeAnchor&&requiresImage&&!acceptsImages)return {unsupportedImage:true}
    const last=branch.findLast(e=>e.message?.role==='assistant'&&!['error','aborted'].includes(e.message.stopReason))
    let tokens=!fallback&&!dropsAttachments&&(!last||windows.key({provider:last.message.provider,id:last.message.model})===modelKey)
      ?session.getContextUsage()?.tokens:null
    let overhead,projectedTokens
    if(tokens==null||continuity){
      // The UI's sanitized transcript is never a budget source.
      let messages=state.protect(manager.buildSessionProjection().messages.filter(visible),branch,continuity,pendingUser)
      if(fallback){
        messages=continuation.fallbackHistory(messages,resumeAnchor,acceptsImages)
        if(!messages)return null
      }
      projectedTokens=messages.length?limits.estimatePayload(projected(messages)):0
      tokens=Math.max(tokens??0,projectedTokens)
      if(preview)overhead=workEstimator(session,{...preview,reader:runtime.needsTool(branch,preview)})([])
    }
    return {tokens,projected:projectedTokens,overhead,sessionId,leafId,revision:JSON.stringify([sessionId,leafId])}
  }
  function requestBudget(ctx){
    const b=generation.budget
    if(!b?.floorRevision)return b
    // Appends preserve the lower bound. A different branch, replacement or
    // compaction invalidates it even when the SDK continues within this run.
    const manager=ctx.sessionManager
    let id=manager.getLeafId()
    while(id&&id!==b.leafId){
      const entry=manager.getEntry(id)
      if(!entry||entry.type==='context_edit'||entry.type==='compaction')return {...b,revision:null}
      id=entry.parentId
    }
    return {...b,modelKey:windows.key(ctx.model),revision:JSON.stringify([manager.getSessionId(),id])}
  }
  function observe(b,phase,input,fixed,reclaimable=0){
    if(!b?.observe||!process.connected)return
    const data={phase,input,fixed,...policy.decide(b,{input,fixed,reclaimable})}
    process.send({type:'context-observation',data},()=>{})
  }
  const runtime=toolRuntime(pi,Type,workEstimator,observe,(ctx,m,context,options)=>
    ctx.modelRegistry.streamSimple(m,context,{...options,headers:generation.headers,
      transformHeaders:headers=>applyHeaders(headers,ctx)}))
  let summaryError
  pi.on('session_before_compact',async(e,ctx)=>{
    summaryError=''
    if(!nativeCompact&&e.reason!=='manual')return {cancel:true}
    const b=generation.budget
    if(b?.continuity&&e.willRetry)return {cancel:true}
    if(b?.continuity&&!b.automated){
      try{return await runtime.compact(e,ctx)}
      catch(error){summaryError=error.message;return {cancel:true}}
    }
    const extract=b?.clean&&!b.automated&&[1,2].includes(b.mode)&&e.reason==='manual'
    if(!b?.reduced&&!extract)return
    // Pi's default summarizer bypasses before_provider_request. Keep its
    // preparation, cut point, history and usage, but guard its own transport.
    try{
      const {compact,convertToLlm}=await import('@earendil-works/pi-coding-agent')
      const entries=ctx.sessionManager.buildSessionProjection().entries
      const cut=entries.findIndex(item=>item.sourceEntry.id===e.preparation.firstKeptEntryId)
      if(cut<0)throw Error('无法确定上下文保留区，请重新打开会话')
      const kept=entries.slice(cut).flatMap(item=>item.messages).filter(visible)
      const estimateWork=workEstimator(ctx)
      const workSize=summary=>estimateWork(convertToLlm([{role:'compactionSummary',summary},...kept]))
      const retained=workSize('')
      const {isSplitTurn,messagesToSummarize,turnPrefixMessages}=e.preparation
      const split=isSplitTurn&&turnPrefixMessages.length&&messagesToSummarize.length
      // SDK split turns can generate two summaries. Both share one work window.
      const summaryBudget=limits.summaryBudget(b,retained,split?2:1)
      if(!summaryBudget)throw Error('保留区和输出预留已占满可用窗口，请调大窗口')
      const stream=(model,context,options)=>ctx.modelRegistry.streamSimple(model,context,{
        ...options,maxTokens:summaryBudget.max,headers:generation.headers,
        onPayload(payload){
          limits.fitRequest(payload,model.api,summaryBudget,input=>
            observe({...summaryBudget,observe:b.observe},'summary',input,input))
          return payload
        },
        transformHeaders:headers=>applyHeaders(headers,ctx)
      })
      const preparation=extract?{...e.preparation,
        messagesToSummarize:contextTools.summaryMessages(messagesToSummarize),
        turnPrefixMessages:contextTools.summaryMessages(turnPrefixMessages)}:e.preparation
      const compaction=await compact(preparation,ctx.model,undefined,undefined,e.customInstructions,e.signal,ctx.thinkingLevel,stream)
      if(!compaction.summary?.trim())throw Error('未生成有效的历史摘要')
      const after=workSize(compaction.summary)
      observe(b,'after-summary',after,retained)
      if(after>policy.bounds(b).safe)throw Error('摘要和保留区超过可用窗口，已保留原历史')
      return {compaction}
    }catch(error){
      summaryError=error.message
      return {cancel:true}
    }
  })
  // Only the public Responses summary event is forwarded. Ignore reasoning_text and thinking_delta.
  pi.on('provider_stream_event',({data})=>{
    if(process.connected&&data?.type==='response.reasoning_summary_text.delta'&&typeof data.delta==='string')
      process.send({type:'public-summary',delta:data.delta})
  })
  let projectionError,budgetError
  pi.on('context',({messages},ctx)=>{
    projectionError=false
    // The retry marker continues the previous user prompt without sending a second copy.
    const filtered=messages.filter(visible)
    try{
      const protectedMessages=state.protect(filtered,ctx.sessionManager.getBranch(),generation.budget?.continuity)
      if(protectedMessages.some(m=>m.customType===continuation.type))
        return {messages:continuation.project(protectedMessages)}
      if(filtered.length!==messages.length||protectedMessages!==filtered)return {messages:protectedMessages}
    }catch{projectionError=true}
  })
  pi.on('session_start',(_event,ctx)=>{session=ctx})
  pi.on('before_agent_start',()=>prompt===null?undefined:{systemPrompt:prompt})
  // Pi's Anthropic OAuth adapter prepends its own identity after before_agent_start.
  // Keep the native path intact and preserve identical text explicitly set by the user.
  pi.on('before_provider_request',({payload},ctx)=>{
    const api=ctx.model?.api
    const gemini=api?.startsWith('google-')
    const target=gemini?(payload.config??={}):payload
    if(generation.topK!=null)target[gemini?'topK':'top_k']=generation.topK
    if(generation.stop)target[gemini?'stopSequences':api==='anthropic-messages'?'stop_sequences':'stop']=generation.stop
    for(const k of ['frequency','presence'])if(generation[k]!=null)target[k+(gemini?'Penalty':'_penalty')]=generation[k]
    if(generation.usage&&payload.stream)payload.stream_options={...payload.stream_options,include_usage:true}
    if(generation.params)Object.assign(target,generation.params)
    if(generation.temperature!=null)target.temperature=generation.temperature
    if(generation.topP!=null)target[gemini?'topP':'top_p']=generation.topP
    if(generation.output!=null){
      const field=gemini?'maxOutputTokens':api?.includes('responses')?'max_output_tokens':
        'max_completion_tokens' in payload?'max_completion_tokens':'max_tokens'
      target[field]=Math.min(generation.output,ctx.model?.maxTokens||generation.output)
    }
    try{
      if(projectionError)throw Error('无法从当前分支还原用户原文，请检查会话或恢复备份')
      const b=requestBudget(ctx)
      limits.fitRequest(payload,api,b,input=>{
        runtime.measured(input)
        observe(b,'provider',input,b.fixed??0)
      })
    }catch(e){
      // Pi catches exceptions thrown by extension handlers and would keep the
      // original payload. Cancel the run and prevent adapter serialization too.
      budgetError=e.message
      if(process.connected)process.send({type:'budget-error',runId:generation.budget?.runId,error:budgetError})
      ctx.abort()
      return {get model(){throw e},toJSON(){throw e}}
    }
    const identity="You are Claude Code, Anthropic's official CLI for Claude."
    if(prompt===null||payload?.system?.[0]?.text!==identity)return payload
    const {system,...request}=payload
    if(system.length>1)request.system=system.slice(1)
    else if(prompt===identity)return
    return request
  })
  process.on('message',({id,type,prompt:next,text,error})=>{
    if(type==='resource-result'){
      requests.get(id)?.resolve({text,error});requests.delete(id);return
    }
    if(type==='authorization'){
      gates.get(id)?.(next===true?undefined:{block:true,reason:next||'未获授权'})
      gates.delete(id)
      return
    }
    if(type==='resources'){
      const active=pi.getActiveTools()
      if(!!next.length!==active.includes('desktop_resource'))
        pi.setActiveTools(next.length?[...active,'desktop_resource']:active.filter(t=>t!=='desktop_resource'))
      services=next
    }
    else if(type==='generation'){
      budgetError=undefined
      generation=next
      runtime.configure(next.budget,session)
    }
    else if(type==='continue-task'){
      // Only the desktop IPC pipe can initiate this run. Do not register a slash
      // command that could turn pasted user text into a continuation.
      const idle=session?.isIdle()
      if(idle)pi.sendMessage(next,{triggerTurn:true})
      if(process.connected)process.send({type:'prompt-response',id,value:idle})
      return
    }
    else if(type==='attachment-record'){
      attachmentRecord=next
      enableReader(next)
    }
    else if(type==='compaction-policy')nativeCompact=next
    else if(type==='last-budget-error'){
      const value=generation.budget?.runId===next?budgetError:undefined
      if(process.connected)process.send({type:'prompt-response',id,value})
      return
    }
    else if(type==='context-preview'){
      let value
      try{value=runtime.prepare(next,session)}catch{value=null}
      if(process.connected)process.send({type:'prompt-response',id,value})
      return
    }
    else if(type==='context-stats'){
      let value
      try{value=contextStats(next)}catch{value=null}
      if(process.connected)process.send({type:'prompt-response',id,value})
      return
    }
    else if(type==='set')prompt=next
    else if(type!=='preview'&&type!=='summary-error')return
    const value=type==='preview'?session?.getSystemPrompt():type==='summary-error'?summaryError:undefined
    if(process.connected)process.send({type:'prompt-response',id,value})
  })
  for(const item of providers)pi.registerProvider(item.provider,await providerConfig(item))
  // Pi requires a non-empty credential for registration. Remove the placeholder on the wire.
  function applyHeaders(headers,ctx){
    if(generation.headers)Object.assign(headers,generation.headers)
    if(providers.some(p=>p.anonymous&&p.provider===ctx.model?.provider))
      for(const name of ['authorization','x-api-key','x-goog-api-key'])headers[name]=null
    return headers
  }
  pi.on('before_provider_headers',({headers},ctx)=>{applyHeaders(headers,ctx)})
}
