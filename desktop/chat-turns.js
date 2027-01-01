// Pi timestamps are request starts. Only the last response's duration completes the wall clock.
const chatTurns=(()=>{
  const valid=t=>Number.isFinite(t)&&t>=0&&t<=8640000000000000
  function clock(t){
    if(!valid(t))return ''
    const d=new Date(t)
    return [d.getHours(),d.getMinutes(),d.getSeconds()].map(n=>String(n).padStart(2,'0')).join(':')
  }
  function timing(user,answer){
    if(!valid(answer.timestamp)||!valid(answer.durationMs))return {}
    const end=answer.timestamp+answer.durationMs
    if(!valid(end)||valid(user?.timestamp)&&user.timestamp>answer.timestamp)return {}
    return {end,elapsed:valid(user?.timestamp)?end-user.timestamp:undefined}
  }
  function plan(messages,running,fallbacks={}){
    const turns=[]
    let turn,owners,previousFailure,attempt=0
    for(const m of messages){
      // Manual continuation, fallback markers and new questions break a retry chain.
      if(previousFailure&&m.role==='assistant')previousFailure.retryIndex=++attempt
      else attempt=0
      previousFailure=null
      if(m.role==='continuation'){
        if(turn&&m.end>=(turn.resumed??turn.user?.timestamp)&&m.resumed>=m.end){
          turn.wait=(turn.wait||0)+m.resumed-m.end
          turn.resumed=m.resumed
        }
        continue
      }
      const parts=Array.isArray(m.content)?m.content:[{type:'text',text:m.content}]
      const text=parts.filter(p=>p.type==='text').map(p=>p.text).join('\n')
      const fallback=m.role==='user'&&Object.hasOwn(fallbacks,text)
      if(!turn||m.role==='user'&&!fallback){
        turn={user:m.role==='user'&&!fallback?m:null,steps:[]}
        turns.push(turn)
        owners=new Map()
      }
      if(m.tool){
        // Results can arrive out of order. Never resolve an ID against an earlier turn.
        let group=owners.get(m.tool.id)
        if(!group){
          group=turn.last?.tools??new Map()
          if(!turn.last)turn.steps.push({m,tools:group})
          owners.set(m.tool.id,group)
        }
        const prev=group.get(m.tool.id)
        group.set(m.tool.id,{...prev,...m.tool,path:prev?.path||m.tool.path,command:prev?.command||m.tool.command,
          params:prev?.params||m.tool.params,target:prev?.target||m.tool.target})
        continue
      }
      const step={m,text,fallback,tools:new Map()}
      turn.steps.push(step)
      if(m.role==='interruption'){turn.last=step;continue}
      if(m.role!=='assistant')continue
      turn.last=step
      if(m.stopReason==='error')previousFailure=step
      for(const a of parts)if(a.type==='toolCall'){
        owners.set(a.id,step.tools)
        step.tools.set(a.id,{id:a.id,name:a.name,path:a.arguments?.path,command:a.arguments?.command,
          params:a.arguments?.params,target:a.arguments?.target})
      }
    }
    if(previousFailure&&running?.retryWait)previousFailure.retryIndex=attempt+1
    for(const t of turns){
      t.active=!!running&&t===turn
      const last=t.last
      if(!last||t.active||!last.text||last.tools.size||last.m.stopReason==='toolUse')continue
      t.final=last
      // A stopped stream can contain text and still be an incomplete reply.
      t.complete=!last.m.errorMessage&&!['error','aborted'].includes(last.m.stopReason)
      if(t.complete){
        t.time=timing(t.user,last.m)
        if(t.wait&&t.resumed<=last.m.timestamp&&t.time.elapsed>=t.wait)t.time.elapsed-=t.wait
      }
    }
    return turns
  }
  // IPC returns a fresh object graph. Match the actual messages, including
  // versions, attachments and resolved tool results, not just their entry IDs.
  function equal(a,b){
    if(a===b)return true
    if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false
    if(a instanceof Map||b instanceof Map){
      if(!(a instanceof Map&&b instanceof Map)||a.size!==b.size)return false
      const items=b.entries()
      for(const [key,value] of a){
        const [k,v]=items.next().value
        if(key!==k||!equal(value,v))return false
      }
      return true
    }
    const keys=Object.keys(a)
    return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]))
  }
  function reusable(a,b){
    return !!(a?.complete&&b?.complete&&equal(a.time,b.time)&&equal(a.steps,b.steps))
  }
  return {clock,timing,plan,reusable}
})()
if(typeof module!=='undefined')module.exports=chatTurns
