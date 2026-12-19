// Work only on the active path. A session file can also contain abandoned turns.
function messageBranch(entries,{role,timestamp,entryId,action,text}){
  const [header,...rows]=entries
  const byId=new Map(rows.map(e=>[e.id,e]))
  const path=[]
  for(let e=rows.at(-1);e;e=byId.get(e.parentId)){
    if(!byId.delete(e.id)||e.parentId&&!byId.has(e.parentId))throw Error('会话分支结构无效')
    path.push(e)
  }
  path.reverse()
  const hits=path.filter(e=>e.type==='message'&&e.message.role===role&&e.message.timestamp===timestamp&&(!entryId||e.id===entryId))
  if(hits.length!==1||!['assistant','user'].includes(role))throw Error('无法定位消息，请重新打开会话')
  const target=hits[0],index=path.indexOf(target)
  if(action==='edit'&&(typeof text!=='string'||!text.trim()))throw Error('消息不能为空')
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
  const images=parts.filter(p=>p.type==='image')
  if(!message.trim()&&!images.length)throw Error('原消息为空')
  return {entries:[header,...path.slice(0,path.indexOf(user))],replay:{message,images}}
}
module.exports=messageBranch
