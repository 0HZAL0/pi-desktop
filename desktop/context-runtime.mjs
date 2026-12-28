import tools from './context-tools.cjs'
import limits from './context-budget.cjs'
import policy from './context-policy.cjs'
import windows from './context-window.js'

import {randomUUID} from 'node:crypto'
import state from './context-state.cjs'
import {checkpoint,UnfitSummary} from './context-compaction.mjs'

export function toolRuntime(pi,Type,workEstimator,observe,stream,events=process){
  let controller,confirmation,blocked,saved,queueVersion=0
  function send(message){
    if(process.connected)process.send({...message,runId:budget?.runId},()=>{})
  }
  function confirm(operationId,summary,hard,release,signal){
    if(signal.aborted||!process.connected)return false
    return new Promise(resolve=>{
      const cancel=()=>finish(false)
      function finish(accepted){
        confirmation=null
        signal.removeEventListener('abort',cancel)
        resolve(accepted)
      }
      confirmation={operationId,finish}
      signal.addEventListener('abort',cancel,{once:true})
      send({type:'context-confirm',operationId,summary,hard,release})
    })
  }
  events.on('disconnect',()=>controller?.abort())
  events.on('message',msg=>{
    if(!budget?.runId||msg?.runId!==budget.runId)return
    if(msg.type==='context-queue')queueVersion++
    if(msg.type==='context-stop')controller?.abort()
    if(msg.type==='context-decision'&&confirmation?.operationId===msg.operationId)
      confirmation?.finish(msg.accepted===true)
  })
  async function recover(ctx,options,{ask,hard,release,summary=true}){
    const operationId=randomUUID()
    const run=controller.signal,version=queueVersion
    const cancel=AbortSignal.any([run,options.signal].filter(Boolean))
    if(ask&&!await confirm(operationId,summary,hard,release,cancel)){
      throw Error('未同意压缩，已保留原历史')
    }
    cancel.throwIfAborted()
    if(version!==queueVersion)throw Error('排队消息已变化，已保留原历史')
    if(!summary)return
    const signal=AbortSignal.any([cancel,AbortSignal.timeout(60000)])
    const phase=(phase,error,category)=>send({type:'context-phase',phase,error,operationId,category,
      interrupted:cancel.aborted||version!==queueVersion})
    try{
      const result=await checkpoint({...options,ctx,budget,valid:()=>!signal.aborted&&version===queueVersion,estimate:workEstimator(ctx),signal,operationId,stream:
        (m,context,opts)=>stream(ctx,m,context,opts),phase,
        usage:data=>send({type:'context-usage',data})})
      if(version!==queueVersion)throw Error('排队消息已变化，已丢弃过期摘要')
      const {before,after}=result.compaction.details.desktop
      observe(budget,'after-summary',after,0,before-after)
      send({type:'context-phase',phase:'compaction_end',operationId,before,after})
      return result
    }catch(error){
      const reason=signal.reason?.name==='TimeoutError'?'摘要超时，已保留原历史':error.message
      phase('compaction_end',reason,signal.reason?.name==='TimeoutError'?'timeouts':error instanceof UnfitSummary?'unfit':undefined)
      if(error instanceof UnfitSummary&&!signal.aborted&&version===queueVersion)throw error
      throw Error(reason)
    }
  }
  async function compact(e,ctx){
    const manager=ctx.sessionManager
    saved=null
    const result=await recover(ctx,{entries:manager.buildSessionProjection().entries,branch:manager.getBranch(),
      signal:e.signal,extra:budget.pendingCost??0,focus:e.customInstructions},
      {ask:budget.preflight&&budget.policy==='ask',hard:true,release:budget.release})
    saved=result
    return {compaction:{...result.compaction,tokensBefore:e.preparation.tokensBefore}}
  }
  pi.on('session_compact',(_,ctx)=>{
    if(!saved)return
    const entry=ctx.sessionManager.getBranch().at(-1)
    if(entry?.type==='compaction'&&entry.details?.desktop?.operationId===saved.compaction.details.desktop.operationId)
      pi.appendEntry(state.type,saved.state)
    saved=null
  })
  let budget,room=0,prepared,temporary
  const pages=new Set()
  const access=ctx=>({mode:budget.mode,allowBash:budget.allowBash,sessionId:ctx.sessionManager.getSessionId(),active:pi.getActiveTools()})
  const current=ctx=>budget?.runId&&!budget.automated&&budget.sessionId===ctx.sessionManager.getSessionId()&&
    budget.modelKey===windows.key(ctx.model)&&!ctx.signal?.aborted
  function prepare(b,ctx){
    const manager=ctx.sessionManager
    if(!tools.enabled(b)||manager.getSessionId()!==b.sessionId||manager.getLeafId()!==b.leafId||
      !pi.getAllTools().some(t=>t.name===tools.name))return
    const measure=workEstimator(ctx,b)
    const branch=manager.getBranch()
    const estimate=messages=>measure(state.protect(messages,branch,b.continuity,b.pendingUser))+b.fixed+b.paramsCost
    const result=tools.plan({branch,entries:manager.buildSessionProjection().entries,
      budget:b,estimate,access:{...b,active:[...pi.getActiveTools(),tools.name]}})
    if(!result.edits.length||result.after>policy.bounds(b).safe)return
    if(b.runId)prepared={runId:b.runId,edits:result.edits,leaf:b.leafId}
    return {input:result.after,revision:JSON.stringify([b.sessionId,b.leafId])}
  }
  function needsRead(message){
    if(message?.role!=='toolResult'||message.isError||!['read','grep','find','ls','bash'].includes(message.toolName))return false
    const text=tools.contentText(message.content)
    return !!text&&(tools.referenceIn(text)||limits.estimatePayload(text)>=500)
  }
  function largeGroup(messages,b){
    if(messages.length<2||!policy.managed(b)||!b.clean)return false
    const target=policy.decide(b,{input:0,fixed:b.fixed??0}).target
    return messages.reduce((n,m)=>n+(m?.role==='toolResult'&&!m.isError&&!m.nestedCalls&&
      ['read','grep','find','ls','bash'].includes(m.toolName)?limits.estimatePayload(tools.contentText(m.content)??''):0),0)>target
  }
  const needsTool=(branch,b=budget)=>branch.some(e=>e.type==='context_edit'&&tools.referenceIn(tools.contentText(e.replacement?.content))||needsRead(e.message))||
    policy.managed(b)&&tools.groups(branch).some(g=>largeGroup(g.items.map(i=>i.entry.message),b))
  function configure(b,session){
    controller?.abort()
    controller=new AbortController()
    blocked=saved=null
    budget=b
    temporary=b?.recover&&prepared?.runId===b.runId&&prepared?.leaf===b.leafId?prepared:null
    prepared=null
    pages.clear()
    room=0
    const active=pi.getActiveTools()
    const available=!!b&&!b.automated&&[1,2].includes(b.mode)&&
      (temporary||!b.continuity&&tools.enabled(b)||(policy.managed(b)?needsTool(session.sessionManager.getBranch()):
        session?.sessionManager.getBranch().some(e=>e.type==='context_edit'&&tools.referenceIn(tools.contentText(e.replacement?.content)))))
    if(!!available!==active.includes(tools.name))
      pi.setActiveTools(available?[...active,tools.name]:active.filter(t=>t!==tools.name))
  }
  // The SDK supplies cloned messages without entry IDs to this hook. Match
  // against the exact projected occurrence, never by a path or a tool name.
  pi.on('context',({messages},ctx)=>{
    if(!temporary||!current(ctx))return
    temporary.applied=false
    const manager=ctx.sessionManager,branch=manager.getBranch()
    const index=branch.findIndex(e=>e.id===temporary.leaf)
    if(index<0||branch.slice(index+1).some(e=>['context_edit','compaction'].includes(e.type)))return
    const updated=messages.slice()
    for(const edit of temporary.edits){
      const raw=manager.getEntry(edit.targetId)?.message
      if(!raw||!pi.getActiveTools().includes(raw.toolName)||!pi.getActiveTools().includes(tools.name))return
      const hits=messages.flatMap((m,i)=>m.role==='toolResult'&&m.timestamp===raw.timestamp&&m.toolCallId===raw.toolCallId&&
        m.toolName===raw.toolName&&tools.contentText(m.content)===tools.contentText(raw.content)?[i]:[])
      if(hits.length!==1)return
      updated[hits[0]]={...messages[hits[0]],content:[{type:'text',text:edit.replacement.content}]}
    }
    temporary.applied=true
    return {messages:updated}
  })
  // Parallel tool calls share the remaining room of the same provider step.
  function measured(input){
    if(blocked&&input>policy.bounds(budget).capacity)throw Error(blocked+'。当前上下文不足，请手动压缩或调大窗口')
    if(budget?.recover&&!temporary?.applied)throw Error('上下文已变化，无法安全回读，请重新打开会话')
    if(budget)room=Math.max(0,policy.bounds(budget).safe-input)
  }
  pi.registerTool({
    name:tools.name,label:'回读历史工具结果',defaultActive:false,
    description:'Only if a necessary detail is missing from an excerpt, read that specific range by its exact ctx1_ reference. Do not page through the entire record. Offset is zero-based UTF-16, limit at most 4096. Never executes a command or reads a current file.',
    parameters:Type.Object({ref:Type.String(),offset:Type.Optional(Type.Integer({minimum:0})),
      limit:Type.Optional(Type.Integer({minimum:1,maximum:4096}))},{additionalProperties:false}),
    async execute(id,args,signal,update,ctx){
      if(!current(ctx)||signal?.aborted)throw Error('回读已取消或引用不可用')
      const key=JSON.stringify([args.ref,args.offset??0])
      if(pages.has(key))throw Error('本轮已经回读该位置，请使用下一页偏移量')
      const allowance=Math.min(room,Math.floor(policy.bounds(budget).capacity/10))
      const result=tools.page(ctx.sessionManager.getBranch(),access(ctx),args,allowance,temporary?.applied?temporary.edits:[])
      const text='[历史工具结果，全文 '+result.total+'，下一偏移 '+(result.next??'无')+']\n'+result.text
      room-=limits.estimatePayload(text)+64
      pages.add(key)
      return {content:[{type:'text',text}],details:{next:result.next}}
    }
  })
  pi.on('turn_end',async(event,ctx)=>{
    const b=budget,managed=policy.managed(b)&&current(ctx)
    if(!b||event.outcome!=='completed'||event.message?.stopReason==='length'||
      (!managed&&!event.toolResults.length&&!temporary))return
    const {llmMessages,pendingMessages,contextEntries}=event.context
    if(managed&&[1,2].includes(b.mode)&&(event.toolResults.some(needsRead)||largeGroup(event.toolResults,b))&&
      !pi.getActiveTools().includes(tools.name)&&pi.getAllTools().some(t=>t.name===tools.name))
      pi.setActiveTools([...pi.getActiveTools(),tools.name])
    const active=tools.enabled(b)&&current(ctx)&&pi.getActiveTools().includes(tools.name)
    if(!active&&!managed&&!b.observe)return
    const measure=workEstimator(ctx)
    if(!active&&!managed){
      observe(b,'tools',measure([...llmMessages,...pendingMessages]),b.fixed??0)
      return
    }
    const manager=ctx.sessionManager,leaf=manager.getLeafId(),branch=manager.getBranch()
    if(event.entries.length)return
    if(event.toolResults.length){
      const ids=new Set(event.toolResultEntryIds)
      const complete=tools.groups(branch).find(g=>g.entry.id===event.messageEntryId)
      if(!complete||ids.size!==event.toolResults.length||complete.items.length!==ids.size||
        !complete.items.every(i=>ids.has(i.entry.id)))return
    }
    const prior=temporary?.applied?temporary.edits:[]
    const entries=prior.length?tools.applyEdits(contextEntries,prior):contextEntries
    const estimate=messages=>measure([...state.protect(messages,branch,b.continuity),...pendingMessages])
    const candidate=managed&&b.policy==='ask'?{...b,policy:'custom'}:b
    if(managed&&event.toolResults.length)send({type:'context-phase',phase:'context_clean'})
    const result=tools.plan({branch:[...branch,...prior],entries,budget:candidate,access:access(ctx),estimate})
    const fixed=b.fixed??0
    observe(b,'tools',result.before,fixed,result.before-result.after)
    const valid=()=>budget===b&&current(ctx)&&manager.getLeafId()===leaf&&!controller.signal.aborted
    if(!valid())return
    const nextToolTokens=event.toolResults.reduce((sum,m)=>sum+limits.estimatePayload(m.content||[]),0)
    const decision=policy.decide({...candidate,nextToolTokens},{input:result.after,fixed})
    const summary=managed&&decision.action==='summarize'
    const edits=[...prior,...result.edits]
    const drafts=[...edits]
    if(managed&&(edits.length||summary)){
      if(blocked)return
      try{
        const point=await recover(ctx,{entries:tools.applyEdits(entries,result.edits),branch:[...branch,...edits],
          signal:ctx.signal,pending:pendingMessages},{summary,ask:b.policy==='ask'&&(summary||result.edits.length>0||!b.approvedCleanup),
          hard:result.before>decision.capacity,release:result.before-result.after+decision.expectedRelease})
        if(point)drafts.push({type:'compaction',...point.compaction},state.draft(point.state))
      }catch(error){
        blocked=error.message
        // Only a complete but oversized summary may fall back to the already
        // approved cleanup. Never retry the model or publish a partial checkpoint.
        if(error instanceof UnfitSummary&&result.edits.length&&result.after<=policy.bounds(b).safe){
          observe(b,'cleanup-fallback',result.after,fixed,result.before-result.after)
        }else{
          if(!prior.length)return
          drafts.splice(prior.length)
        }
      }
    }
    if(!drafts.length||!valid())return
    const activeTools=pi.getActiveTools()
    const sources=new Map(branch.map(e=>[e.id,e.message?.toolName]))
    if(drafts.some(e=>e.type==='context_edit'&&(!activeTools.includes(tools.name)||!activeTools.includes(sources.get(e.targetId)))))return
    if(prior.length){
      temporary=null
      budget={...b,recover:false}
    }
    if(edits.length)observe(b,'after-clean',result.after,fixed)
    return {entries:drafts}
  })
  return {configure,measured,prepare,compact,needsTool}
}
