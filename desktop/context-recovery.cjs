const {type}=require('./context-state.cjs')
// Validate ancestry, not just file order. A sibling entry must never become
// visible via a pasted edit, checkpoint, or desktop state record.
function validate(entries){
  const seen=new Map()
  for(const e of entries.slice(1)){
    if(!e.id||seen.has(e.id)||e.parentId&&!seen.has(e.parentId))throw Error('会话分支结构无效')
    const refs=[]
    if(e.type==='context_edit')refs.push(e.targetId)
    if(e.type==='compaction'){
      // Pi uses the new checkpoint's own ID when no prior entries survive.
      if(e.firstKeptEntryId!==e.id)refs.push(e.firstKeptEntryId)
      if(e.details?.desktop?.throughEntryId)refs.push(e.details.desktop.throughEntryId)
    }
    if(e.type==='custom'&&e.customType===type&&e.data){
      const d=e.data
      if(d.throughEntryId)refs.push(d.throughEntryId)
      if(d.taskStartId)refs.push(d.taskStartId)
      for(const name of ['intentRefs','changedFiles','checks','failedAttempts','openIssues','notes']){
        for(const item of d[name]??[]){
          refs.push(item.entryId)
          for(const prior of item.supersedes??[])refs.push(prior.entryId)
        }
      }
    }
    const remaining=new Set(refs)
    for(let id=e.parentId;id&&remaining.size;id=seen.get(id).parentId)remaining.delete(id)
    if(remaining.size)throw Error('上下文引用不在当前祖先分支，请恢复有效的备份')
    seen.set(e.id,e)
  }
}
function parse(text){
  let rows
  try{rows=text.split(/\r?\n/).filter(s=>s.trim()).map(s=>JSON.parse(s))}
  catch{throw Error('会话记录损坏，已停止写入，请保留原文件并恢复备份')}
  if(rows[0]?.type!=='session')throw Error('会话头损坏，请恢复备份')
  if(rows[0].version>=3)validate(rows)
  return rows
}
// When attachments are omitted, rebuild from redacted raw messages only.
// Omitted replacement bodies may themselves contain attachment bytes. Keep
// the suppression of the original message on that exact branch.
// Keep all surviving branch links without rewriting the source session.
function withoutDerived(entries,keepAnswerEdits){
  const parents=new Map(),out=[]
  const isExcerpt=require('./context-tools.cjs').excerptCheck(entries)
  for(const e of entries){
    const parent=parents.has(e.parentId)?parents.get(e.parentId):e.parentId
    if(e.type==='context_edit'&&keepAnswerEdits?.has(e.id))
      out.push(parent===e.parentId?e:{...e,parentId:parent})
    else if(e.type==='context_edit'&&!isExcerpt(e))
      out.push({type:e.type,id:e.id,parentId:parent,timestamp:e.timestamp,targetId:e.targetId,replacement:null})
    else if(e.type==='context_edit'||e.type==='compaction'||e.type==='custom'&&e.customType===type)
      parents.set(e.id,parent)
    else out.push(parent===e.parentId?e:{...e,parentId:parent})
  }
  return out
}
module.exports={validate,parse,withoutDerived}
