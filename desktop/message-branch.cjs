// Work only on the active path. A session file can also contain abandoned turns.
function messageBranch(entries,{role,timestamp,entryId,action,text,images:editedImages,attachmentLayout}){
  const versions=require('./message-versions.cjs')
  const header=entries[0],path=versions.pathOf(entries)
  if(action==='continue'){
    const index=path.findIndex(e=>e.id===entryId)
    if(index<0)throw Error('找不到中断位置，请重新打开会话')
    return {entries:[header,...path.slice(0,index+1)]}
  }
  if(action==='restore-context'){
    const recovery=require('./context-recovery.cjs'),state=require('./context-state.cjs'),tools=require('./context-tools.cjs')
    const stop=path.findIndex(e=>e.id===entryId&&e.timestamp===timestamp&&
      e.type==='compaction'&&e.details?.desktop?.version===1)
    if(stop<0||role!=='compaction')throw Error('当前分支找不到该检查点')
    const source=[header,...path.slice(0,stop+1)]
    recovery.validate(source)
    // Never undo unrelated SDK edits or import removed content into a branch.
    const isExcerpt=tools.excerptCheck(source),keep=new Set()
    const byId=new Map(source.map(e=>[e.id,e]))
    for(const e of source){
      if(versions.edited(e)&&byId.get(e.targetId)?.message?.role==='assistant'&&versions.marker(byId.get(e.parentId))){
        keep.add(e.id)
        continue
      }
      if(e.type==='context_edit'&&!isExcerpt(e)||
        e.type==='compaction'&&e.details?.desktop?.version!==1||
        e.type==='custom'&&e.customType===state.type&&e.data?.version!==1)
        throw Error('存在其他类型的历史编辑或摘要，请从原消息创建分支')
    }
    const restored=recovery.withoutDerived(source,keep)
    recovery.validate(restored)
    return {entries:restored}
  }
  const hits=path.filter(e=>e.type==='message'&&e.message.role===role&&e.message.timestamp===timestamp&&(!entryId||e.id===entryId))
  if(hits.length!==1||!['assistant','user'].includes(role))throw Error('无法定位消息，请重新打开会话')
  const target=hits[0],index=path.indexOf(target)
  if(action==='edit'&&(typeof text!=='string'||!text.trim()&&!(role==='user'&&editedImages?.length)))throw Error('消息不能为空')
  if(role==='assistant'&&['edit','branch'].includes(action)){
    const message=target.message
    const parts=Array.isArray(message.content)?message.content:[]
    const calls=new Set(parts.filter(p=>p.type==='toolCall').map(p=>p.id))
    let end=index+1
    // A tool request and its results must stay together for the next prompt.
    while(calls.size&&end<path.length){
      const next=path[end++].message
      if(!next)continue
      if(next.role!=='toolResult'||!calls.delete(next.toolCallId))throw Error('工具记录不完整，无法创建分支')
    }
    if(calls.size)throw Error('工具记录不完整，无法创建分支')
    if(action==='branch'){
      const latest=path.slice(end).findLast(e=>versions.edited(e)&&e.targetId===target.id)
      if(latest)path[index]={...target,message:{...message,content:latest.replacement.content}}
    }
    if(action==='edit'){
      const content=[{type:'text',text},...parts.filter(p=>p.type!=='text'&&p.type!=='thinking')]
      path[index]={...target,message:{...message,content}}
    }
    return {entries:[header,...path.slice(0,end)]}
  }
  if(action!=='retry'&&!(action==='edit'&&role==='user'))throw Error('无效的消息操作')
  const user=path.slice(0,index+1).findLast(e=>e.message?.role==='user')
  if(!user)throw Error('找不到对应的用户消息')
  const content=user.message.content
  const parts=Array.isArray(content)?content:[{type:'text',text:content}]
  const message=action==='edit'?text:parts.filter(p=>p.type==='text').map(p=>p.text).join('\n')
  const images=action==='edit'&&editedImages!==undefined?editedImages:parts.filter(p=>p.type==='image')
  if(!Array.isArray(images)||images.some(p=>p?.type!=='image'||typeof p.data!=='string'||!/^image\/(png|jpeg|gif|webp)$/.test(p.mimeType)))throw Error('图片内容无效')
  if(!message.trim()&&!images.length)throw Error('原消息为空')
  const records=require('./attachment-record.cjs')
  const i=path.indexOf(user),parent=path[i-1]
  const original=records.read(user,parent)
  if(original?.selectedOnly)throw Error('原提问限定了资料范围，请重新选择资料后发送新提问')
  const map=action==='edit'?attachmentLayout:original
  const replay={message,images}
  if(map)replay.attachmentLayout=records.prepare(message,images,map).map
  return {entries:[header,...path.slice(0,records.marker(parent)?i-1:i)],replay}
}
module.exports=messageBranch
