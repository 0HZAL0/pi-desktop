const kinds=['steering','followUp']
const empty=()=>({steering:[],followUp:[]})
const map=(q,fn)=>Object.fromEntries(kinds.map(k=>[k,(q?.[k]||[]).map((v,i)=>fn(v,i,k))]))
const copy=q=>map(q,v=>v)
const any=q=>kinds.some(k=>q?.[k]?.length)
const merge=(a,b)=>Object.fromEntries(kinds.map(k=>[k,[...(a?.[k]||[]),...(b?.[k]||[])]]))
const states=(q,s)=>map(q,(_,i,k)=>s?.[k]?.[i]||'uncertain')
// A changed queue can contain a consumed prefix or an extra message. Retain
// the proposed order, match returned occurrences once, and keep unexpected rows.
function reconcile(next,actual){
  const items=copy(next),flags=map(next,()=> 'unsent')
  for(const k of kinds){
    const positions=new Map()
    for(let i=items[k].length-1;i>=0;i--){
      const text=items[k][i]
      if(!positions.has(text))positions.set(text,[])
      positions.get(text).push(i)
    }
    for(const text of actual[k]){
      const index=positions.get(text)?.pop()
      if(index!=null)flags[k][index]='returned'
      else{items[k].push(text);flags[k].push('returned')}
    }
  }
  return {items,flags}
}
// All windows and background runtimes share the same library in the main process.
const owners=new WeakMap()
function journal(library,save,isRunning){
  if(!owners.has(library))owners.set(library,new Map())
  const ops=owners.get(library)
  const get=id=>library.queueJournal?.[id]||{}
  function write(id,live,progress,held=get(id).held,status=get(id).status){
    const before=library.queueJournal,next={...before}
    if(any(live)||any(held))next[id]={live:copy(live),progress:states(live,progress),held:copy(held),status:states(held,status)}
    else delete next[id]
    library.queueJournal=next
    try{save()}catch(e){library.queueJournal=before;throw e}
  }
  const saved=id=>merge(get(id).held,get(id).live)
  const details=(id,heldOnly=false)=>{
    const {live,progress,held,status}=get(id)
    return merge(states(held,status),heldOnly?null:states(live,progress))
  }
  function hold(id){
    if(any(get(id).live))write(id,null,null,saved(id),details(id))
  }
  function begin(id,kind){
    if(ops.has(id))throw Error('正在操作队列')
    const op={kind}
    ops.set(id,op)
    return op
  }
  function finish(id,op){if(ops.get(id)===op)ops.delete(id)}
  function clear(id,rpc){
    const op=begin(id,'clear')
    if(!rpc){try{write(id,null,null,null)}finally{finish(id,op)};return}
    op.done=(async()=>{
      try{
        await rpc('clear_queue')
        write(id,null,null,null)
      }finally{finish(id,op)}
    })()
    return op.done
  }
  function update(id,q){
    if(!id||ops.has(id))return false
    write(id,q,map(q,()=> 'queued'))
    return true
  }
  function stop(id,rpc){
    const pending=ops.get(id)
    if(pending?.kind==='stop')return pending.done
    const op={kind:'stop'}
    ops.set(id,op)
    const {held,status,live,progress}=get(id)
    // Invalidate the editor before either RPC. The cleared queue can contain only a
    // prefix of the intended replacement. Never replace that intent by the prefix.
    const invoke=async type=>rpc(type)
    if(pending?.kind==='clear'){
      // The user has confirmed deletion. Abort immediately, but keep ownership
      // until the outstanding clear has either committed or failed.
      op.done=Promise.allSettled([pending.done,invoke('abort')]).then(([clear,end])=>{
        if(clear.status==='rejected'){hold(id);throw clear.reason}
        if(end.status==='rejected')throw end.reason
      }).finally(()=>finish(id,op))
      return op.done
    }
    const cleared=invoke('clear_queue'),aborted=invoke('abort')
    op.done=(async()=>{
      let storageError
      try{hold(id)}catch(e){storageError=e}
      const [result,end]=await Promise.allSettled([cleared,aborted])
      const actual=result.value
      if(actual&&ops.get(id)===op){
        const intent=pending?copy(live):copy(any(live)||!any(held)?actual:null)
        const flags=pending?states(intent,progress):map(intent,()=> 'returned')
        if(pending)for(const k of kinds){
          const sent=flags[k].filter(v=>v!=='unsent').length
          const returned=actual[k]||[],offset=sent-returned.length
          if(offset>=0&&returned.every((v,i)=>intent[k][offset+i]===v)){
            for(let i=0;i<offset;i++)if(flags[k][i]==='queued')flags[k][i]='delivered'
            returned.forEach((_,i)=>{flags[k][offset+i]='returned'})
          }
        }
        write(id,null,null,merge(held,intent),merge(states(held,status),flags))
      }else if(storageError)throw storageError
      if(end.status==='rejected')throw end.reason
      if(result.status==='rejected')throw result.reason
    })().finally(()=>finish(id,op))
    return op.done
  }
  async function replace(id,current,next,rpc,addedKind){
    const op=begin(id,'edit')
    const check=()=>{
      if(ops.get(id)!==op||!isRunning(id))throw Error('本轮已结束，未重新发送')
    }
    try{
      const flags=map(next,(_,i,k)=>addedKind&&i<current[k].length?'queued':'unsent')
      check()
      write(id,next,flags)
      if(!addedKind){
        const actual=copy(await rpc('clear_queue'))
        check()
        if(JSON.stringify(actual)!==JSON.stringify(copy(current))){
          const {items,flags}=reconcile(next,actual)
          write(id,items,flags)
          throw Error('队列已变化，未重新发送')
        }
      }
      for(const key of kinds)for(let i=0;i<next[key].length;i++){
        if(flags[key][i]!=='unsent')continue
        check()
        flags[key][i]='uncertain'
        write(id,next,flags)
        await rpc(key==='steering'?'steer':'follow_up',{message:next[key][i]})
        check()
        flags[key][i]='queued'
        write(id,next,flags)
      }
      return copy(next)
    }catch(e){
      if(ops.get(id)===op)hold(id)
      throw Error(e.message+'。请核对已送达消息，队列副本已保留。')
    }finally{finish(id,op)}
  }
  return {saved,details,clear,update,stop,replace,hold,busy:id=>ops.has(id),held:id=>copy(get(id).held),empty,any}
}
module.exports={journal,any,empty}
