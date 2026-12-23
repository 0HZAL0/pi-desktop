// Only loaded by the isolated RPC and Electron probes. No production registration.
import {generateSummaryWithUsage} from '@earendil-works/pi-coding-agent'
import limits from '../desktop/context-budget.cjs'

export default function probe(pi){
  const mode=process.env.PI_CONTEXT_PROBE
  if(!mode||!process.send)throw Error('Missing isolated context probe')
  const report=(step,extra={})=>process.send({type:'probe',step,...extra})
  const replace=m=>m.role==='toolResult'&&!m.isError&&m.content[0]?.text?.includes('RAW_SAMPLE')
  const ref=m=>m.content[0].text.split(' ',2).join(' ').replace('RAW_SAMPLE','REF_SAMPLE')
  pi.on('session_before_compact',()=>{report('manual-hook')})
  pi.on('context',({messages})=>{
    if(mode==='cold'&&messages.some(replace)){
      report('temporary')
      return {messages:messages.map(m=>replace(m)?{...m,content:[{type:'text',text:ref(m)}]}:m)}
    }
  })
  pi.on('turn_end',async(e,ctx)=>{
    report('boundary',{count:e.toolResults.length,errors:e.toolResults.filter(m=>m.isError).length})
    if(e.outcome!=='completed'||!e.toolResults.length)return
    const entries=[...e.entries]
    if(mode==='edit'||mode==='both'){
      for(const id of e.toolResultEntryIds){
        const m=ctx.sessionManager.getEntry(id)?.message
        if(m&&replace(m))entries.push({type:'context_edit',targetId:id,replacement:{content:ref(m)}})
      }
    }
    if(mode==='summary'||mode==='both'){
      const projected=e.context.contextEntries
      const cut=projected.findLastIndex(p=>p.messages.some(m=>m.role==='user'))
      const prefix=projected.slice(0,cut).flatMap(p=>p.messages).filter(m=>['assistant','user','toolResult'].includes(m.role))
      if(cut<1||!prefix.length)throw Error('No synthetic prefix')
      const leaf=ctx.sessionManager.getLeafId()
      const stream=(model,context,options)=>ctx.modelRegistry.streamSimple(model,context,{
        ...options,maxTokens:768,onPayload(payload){
          limits.fitRequest(payload,model.api,{limit:8192,reserve:768,max:768})
          return payload
        }
      })
      report('summary-start')
      try{
        const result=await generateSummaryWithUsage(prefix,ctx.model,undefined,undefined,undefined,ctx.signal,
          'Preserve the exact project code and keep the summary under 100 words.',undefined,'off',stream)
        if(ctx.signal?.aborted||ctx.sessionManager.getLeafId()!==leaf||!result.text.trim()){
          report('discard')
          return
        }
        entries.push({type:'compaction',summary:result.text,usage:result.usage,
          firstKeptEntryId:projected[cut].sourceEntry.id,details:{probe:true}})
        report('summary-ready')
      }catch{
        report(ctx.signal?.aborted?'cancelled':'summary-failure')
        return
      }
    }
    if(entries.length>e.entries.length)return {entries}
  })
}
