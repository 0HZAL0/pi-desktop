// Receive credentials once over the private IPC pipe, outside CLI args and tool environments.
import limits from './context-budget.cjs'
import attachments from './attachment-record.cjs'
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
    if(['desktop_resource','read','find','ls','grep'].includes(event.toolName))return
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
  // Pi appends the user entry immediately after the message_end extension hook.
  // The direct parent and digest identify the turn even across branch copies.
  pi.on('message_end',({message})=>{
    if(message.role!=='user')return
    const pending=attachmentRecord
    attachmentRecord=undefined
    const record=attachments.matches(message,pending)?pending:
      attachments.prepare(attachments.text(message),Array.isArray(message.content)?message.content.filter(p=>p.type==='image'):[])
    pi.appendEntry(attachments.type,record)
  })
  let prompt='',session,nativeCompact=true
  let summaryError
  pi.on('session_before_compact',async(e,ctx)=>{
    summaryError=''
    if(!nativeCompact&&e.reason!=='manual')return {cancel:true}
    const b=generation.budget
    if(!b?.reduced)return
    // Pi's default summarizer bypasses before_provider_request. Keep its
    // preparation, cut point, history and usage, but guard its own transport.
    try{
      const {compact}=await import('@earendil-works/pi-coding-agent')
      const stream=(model,context,options)=>ctx.modelRegistry.streamSimple(model,context,{
        ...options,headers:generation.headers,
        onPayload(payload){limits.fitRequest(payload,model.api,b);return payload},
        transformHeaders:headers=>applyHeaders(headers,ctx)
      })
      const compaction=await compact(e.preparation,ctx.model,undefined,undefined,e.customInstructions,e.signal,ctx.thinkingLevel,stream)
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
  pi.on('context',({messages})=>{
    // The retry marker continues the previous user prompt without sending a second copy.
    const filtered=messages.filter(m=>!(m.role==='user'&&/^\[Pi Desktop · 备用重试 [a-f0-9-]{36}\]$/.test(
      typeof m.content==='string'?m.content:m.content?.[0]?.text)))
    if(filtered.length!==messages.length)return {messages:filtered}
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
      limits.fitRequest(payload,api,generation.budget)
    }catch(e){
      // Pi catches exceptions thrown by extension handlers and would keep the
      // original payload. Cancel the run and prevent adapter serialization too.
      if(process.connected)process.send({type:'budget-error',error:e.message})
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
    else if(type==='generation')generation=next
    else if(type==='attachment-record')attachmentRecord=next
    else if(type==='compaction-policy')nativeCompact=next
    else if(type==='set')prompt=next
    else if(type!=='preview'&&type!=='summary-error')return
    const value=type==='preview'?session?.getSystemPrompt():type==='summary-error'?summaryError:undefined
    if(process.connected)process.send({type:'prompt-response',id,value})
  })
  for(const {provider,config,manualAnthropic} of providers){
    if(manualAnthropic){
      // Anthropic's SDK adds /v1 even when the gateway uses an unversioned path.
      const {streamSimple}=await import('@earendil-works/pi-ai/api/anthropic-messages')
      config.streamSimple=(model,context,options)=>streamSimple(model,context,{
        ...options,fetch:(url,init)=>{
          const endpoint=String(url).replace(/\/v1\/messages(?=\?|$)/,'/messages')
          return (options.fetch??fetch)(endpoint,init)
        }
      })
    }
    pi.registerProvider(provider,config)
  }
  // Pi requires a non-empty credential for registration. Remove the placeholder on the wire.
  function applyHeaders(headers,ctx){
    if(generation.headers)Object.assign(headers,generation.headers)
    if(providers.some(p=>p.anonymous&&p.provider===ctx.model?.provider))
      for(const name of ['authorization','x-api-key','x-goog-api-key'])headers[name]=null
    return headers
  }
  pi.on('before_provider_headers',({headers},ctx)=>{applyHeaders(headers,ctx)})
}
