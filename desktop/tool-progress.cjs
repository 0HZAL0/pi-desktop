// Authorization travels over IPC, while assistant messages and execution events
// share stdout. Only the status line waits for its call, never the approval UI.
function createToolProgress(approvals,deliver){
  const tools=new Map(),early=new Map()
  function update(t){
    const prev=tools.get(t.id)
    let phase=t.phase
    if(phase!=='end'){
      if(approvals.has(t.id))phase='waiting'
      else if(prev?.phase==='denied')phase='denied'
      else if(phase==='start'&&!prev?.phase&&['write','edit','bash','desktop_resource'].includes(t.name))phase='checking'
    }
    const tool={...t,phase,...(prev?.phase==='denied'&&{denied:true}),
      command:t.command||prev?.command,path:t.path||prev?.path,
      params:t.params||prev?.params,target:t.target||prev?.target,
      startedAt:prev?.startedAt??t.startedAt??Date.now()}
    tools.set(t.id,tool)
    deliver({type:'tool-progress',tool})
  }
  function permission(id,name,phase,standalone=false){
    const prev=tools.get(id)
    // A completed call with the same ID belongs to a previous answer. Do
    // not reuse its command or output, even momentarily, for a new request.
    if(!standalone&&(!prev||prev.phase==='end')){
      early.set(id,{phase,startedAt:early.get(id)?.startedAt??Date.now()})
      return
    }
    update({...prev,id,name,phase})
  }
  function declare(calls,interrupted){
    for(const call of calls){
      const pending=early.get(call.id)
      early.delete(call.id)
      tools.delete(call.id)
      if(interrupted)continue
      // Use only the redacted arguments from the ordered answer-end event.
      tools.set(call.id,call)
      if(pending)update({...call,...pending})
      else if(approvals.has(call.id))update({...call,phase:'waiting'})
    }
  }
  function clear(){early.clear();tools.clear()}
  function snapshot(){return [...tools.values()].filter(t=>t.phase)}
  return {declare,permission,update,snapshot,clear}
}
module.exports={createToolProgress}
