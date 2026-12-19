// The timestamp is a display value. Pi entry IDs survive reload, fork and backup.
const messageIdentity=(()=>{
  const legacy=m=>m.role+':'+m.timestamp
  const key=m=>legacy(m)+(m.entryId?':'+encodeURIComponent(m.entryId):m.occurrence?'#'+m.occurrence:'')
  function prepare(messages){
    const counts=new Map()
    for(const m of messages){
      const base=legacy(m)
      counts.set(base,(counts.get(base)||0)+1)
    }
    const seen=new Map()
    for(const m of messages)if(!m.entryId&&counts.get(legacy(m))>1){
      const base=legacy(m)
      m.occurrence=(seen.get(base)||0)+1
      seen.set(base,m.occurrence)
    }
    return counts
  }
  function index(messages,rows=[]){
    const counts=prepare(messages)
    const exact=new Map(),single=new Map(),result=new Map()
    for(const r of rows){
      if(r.kind&&r.kind!=='assistant')continue
      const m={role:'assistant',timestamp:r.stamp,entryId:r.entryId}
      if(r.entryId)exact.set(key(m),r)
      single.set(r.stamp,single.has(r.stamp)?null:r)
    }
    for(const m of messages){
      if(m.role!=='assistant')continue
      const fallback=single.get(m.timestamp)
      const row=exact.get(key(m))||(counts.get(legacy(m))===1&&(!m.entryId||!fallback?.entryId)?fallback:null)
      if(row)result.set(key(m),row)
    }
    return result
  }
  return {key,legacy,prepare,index}
})()
if(typeof module!=='undefined')module.exports=messageIdentity
