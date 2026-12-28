// Version cleanup is opt-in. Check every persisted branch, including archived
// and trashed sessions. Fail closed if any session cannot be inspected.
const fs=require('node:fs/promises'),path=require('node:path')
const {createReadStream}=require('node:fs')
const {createInterface}=require('node:readline')
const {identity}=require('./document-links.cjs')
const {version}=require('./memory-admin.cjs')
const policies={all:'保留全部',last5:'最近 5 版',last10:'最近 10 版',days90:'最近 90 天',days365:'最近一年'}
const bytes=value=>Buffer.byteLength(JSON.stringify(value))
const docs=(db,scope)=>(db.notes||[]).filter(t=>t.doc&&t.scope===scope)
function usage(db){
  const items=(db.notes||[]).filter(t=>t.doc)
  return db.documentStore?require('./document-store.cjs').size(items):items.reduce((n,t)=>n+bytes(t),0)
}
function withinQuota(db,notes){
  const cap=db.documentQuota
  if(cap){
    const next=usage({notes,documentStore:db.documentStore})
    if(next>cap&&next>usage(db))throw Error('知识库已达到容量上限，请清理历史版本或调整上限后重试')
  }
  return notes
}
async function references(data){
  const refs=new Set(),root=path.join(data,'sessions')
  const read=async dir=>{
    for(const item of await fs.readdir(dir,{withFileTypes:true})){
      const file=path.join(dir,item.name)
      if(item.isSymbolicLink())throw Error('会话目录含链接，已暂停清理')
      if(item.isDirectory()){await read(file);continue}
      if(!item.name.endsWith('.jsonl'))continue
      if(!item.isFile())throw Error('会话记录不可读')
      const input=createReadStream(file,{encoding:'utf8'})
      try{
        const lines=createInterface({input,crlfDelay:Infinity})
        for await(const line of lines){
          if(!line.trim())continue
          const entry=JSON.parse(line)
          const map=entry?.data?.map
          if(!map||!require('./attachment-record.cjs').marker(entry))continue
          for(const list of [map.citations,...(map.files||[]).map(f=>f.citations)])
            for(const ref of list||[])if(ref?.stamp)refs.add(ref.key?JSON.stringify([ref.key,ref.stamp]):ref.stamp)
        }
      }finally{input.destroy()}
    }
  }
  const stat=await fs.lstat(root).catch(e=>{if(e.code!=='ENOENT')throw e})
  if(stat){
    if(stat.isSymbolicLink()||!stat.isDirectory())throw Error('无法校验会话目录')
    try{await read(root)}catch{throw Error('部分会话无法核对引用，已暂停清理')}
  }
  return refs
}
const policy=(db,scope)=>db.documentPolicies?.[scope]||'all'
function entries(db,scope,refs,rule=policy(db,scope),now=Date.now()){
  const items=[]
  for(const t of docs(db,scope)){
    const revisions=t.revisions||[]
    const overhead=(t.number?0:bytes({number:revisions.length+1})-1)+
      revisions.reduce((n,r,i)=>n+(r.number?0:bytes({number:revisions.length-i})-1),0)
    for(const [i,r] of revisions.entries()){
      const id=identity(r)
      const reason=r.keep?'手动保留':(refs.has(id)||refs.has(JSON.stringify([t.id,id])))?'消息引用':''
      const expired=rule.startsWith('last')?i+1>=Number(rule.slice(4)):
        rule.startsWith('days')&&r.at>0&&r.at<now-Number(rule.slice(4))*86400000
      items.push({key:t.id,index:i,tag:version([t.id,i,id]),title:r.title,at:r.at,reason,
        number:r.number||revisions.length-i,size:bytes(r),overhead,count:revisions.length,
        saved:bytes({...r,number:r.number||revisions.length-i})+1,expired:!!expired&&!reason})
    }
  }
  return items
}
function prune(db,scopes,refs,selection){
  const selected=new Set(selection),auto=selection===undefined,plan=new Map()
  for(const scope of scopes)for(const r of entries(db,scope,refs)){
    if(r.reason||!(auto?r.expired:selected.has(r.tag)))continue
    if(!plan.has(r.key))plan.set(r.key,new Set())
    plan.get(r.key).add(r.index)
    selected.delete(r.tag)
  }
  if(selected.size)throw Error('已选版本被引用或发生变化，请重新检查')
  return (db.notes||[]).map(t=>{
    if(!plan.has(t.id)||!t.doc||!scopes.includes(t.scope))return t
    const n=t.revisions.length
    const revisions=t.revisions.flatMap((r,i)=>plan.get(t.id).has(i)?[]:[{...r,number:r.number||n-i}])
    return {...t,number:t.number||n+1,revisions}
  })
}
function service({db,data,save,locked,writeLocked=locked,epoch=()=>0}){
  let working=false
  const available=scope=>db.knowledgeBases?.some(b=>'kb:'+b.id===scope)
  function change(patch){
    const old={...db}
    Object.assign(db,patch)
    try{save()}catch(e){
      for(const key of Object.keys(patch))if(!(key in old))delete db[key]
      Object.assign(db,old);throw e
    }
  }
  const stamp=scope=>version([policy(db,scope),docs(db,scope),db.documentQuota,db.documentStore])
  async function run({scope,action,expected,rule,selected,key,index,limit},active=()=>true){
    const scopes=action==='tick'?(db.knowledgeBases||[]).map(b=>'kb:'+b.id).filter(s=>Object.hasOwn(policies,policy(db,s))&&policy(db,s)!=='all'):[scope]
    if(!scopes.length)return
    if(!scopes.every(available))throw Error('知识库已移除')
    if(new Set((db.notes||[]).map(t=>t.id)).size!==(db.notes||[]).length)throw Error('资料标识重复，已暂停清理')
    if(working||locked())throw Error('请等待当前任务和备份结束后再清理')
    if(action!=='tick'&&action!=='list'&&stamp(scope)!==expected)throw Error('资料已变化，请刷新后再试')
    if(action==='quota'){
      if(!Number.isInteger(limit)||limit<0||limit>4096)throw Error('上限应为 0 至 4096 的整数')
      return change({documentQuota:limit*1048576})
    }
    if(action==='policy'){
      if(!Object.hasOwn(policies,rule))throw Error('无效的保留策略')
      return change({documentPolicies:{...db.documentPolicies,[scope]:rule}})
    }
    if(action==='keep'){
      const t=docs(db,scope).find(t=>t.id===key)
      if(!Number.isInteger(index)||!t?.revisions?.[index])throw Error('文档版本不存在')
      return change({notes:db.notes.map(doc=>doc!==t?doc:{...doc,revisions:doc.revisions.map((r,i)=>i===index?{...r,keep:!r.keep}:r)})})
    }
    if(action==='clean'&&(!Array.isArray(selected)||!selected.length))throw Error('请先选择要清理的版本')
    if(!['list','tick','clean','estimate'].includes(action))throw Error('未知清理操作')
    const start=epoch()
    const notes=db.notes,plans=db.documentPolicies,chats=db.chats,trash=db.trash
    working=true
    try{
      const refs=await references(data)
      if(!active()||locked()||epoch()!==start||db.notes!==notes||db.documentPolicies!==plans||db.chats!==chats||db.trash!==trash||!scopes.every(available))
        throw Error('检查期间资料已变化，请重试')
      if(action==='list')return {expected:stamp(scope),rule:policy(db,scope),policies,total:usage(db),limit:(db.documentQuota||0)/1048576,
        bytes:docs(db,scope).reduce((n,t)=>n+bytes(t),0),rows:entries(db,scope,refs)}
      const next=prune(db,scopes,refs,action==='tick'?undefined:selected)
      if(action==='estimate')return usage(db)-usage({...db,notes:next})
      if(next.some((t,i)=>notes[i]!==t))change({notes:next})
    }finally{working=false}
  }
  // Project authorized cleanup onto the pending write. Never delete anything
  // if the incoming batch would still exceed the cap or a concurrent edit wins.
  function admit(notes,commit,active=()=>true){
    if(writeLocked()||!active())throw Error('备份或会话状态已变化，请重试')
    const cap=db.documentQuota
    if(!cap)return commit(notes)
    const used=usage({notes,documentStore:db.documentStore})
    if(used<=cap||used<=usage(db))return commit(notes)
    const scopes=(db.knowledgeBases||[]).map(b=>'kb:'+b.id).filter(s=>Object.hasOwn(policies,policy(db,s))&&policy(db,s)!=='all')
    if(!scopes.length)return withinQuota(db,notes)
    if(working||locked()||new Set(notes.map(t=>t.id)).size!==notes.length)throw Error('无法安全清理，请稍后再试')
    const before=db.notes,plans=db.documentPolicies,start=epoch()
    working=true
    return references(data).then(refs=>{
      if(locked()||!active()||before!==db.notes||plans!==db.documentPolicies||start!==epoch()||cap!==db.documentQuota||!scopes.every(available))
        throw Error('检查期间资料已变化，请重试')
      const next=prune({...db,notes},scopes,refs)
      if(usage({notes:next,documentStore:db.documentStore})>cap)throw Error('按已授权策略清理后仍超出容量上限，未写入或删除资料')
      return commit(next)
    }).finally(()=>{working=false})
  }
  return {admit,run:(args,active)=>{if(args.action==='tick')throw Error('未知清理操作');return run(args,active)},tick:()=>run({action:'tick'})}
}
module.exports={service,usage,entries,references,withinQuota}
