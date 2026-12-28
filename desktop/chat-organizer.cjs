const {randomUUID}=require('node:crypto')
const {tags}=require('./memory-admin.cjs')
function organize(library,mode,{action,ids,archived,values,group,name,order,expected},save,blocked){
  const groups=library.chatGroups?.[mode]||[]
  const groupRow=groups.find(t=>t.id===group)
  if(expected!==JSON.stringify(groups))throw Error('会话分组已变化，请刷新后重试')
  function commitGroups(next){
    const before=library.chatGroups
    library.chatGroups={...before,[mode]:next}
    try{save()}catch(error){library.chatGroups=before;throw error}
  }
  if(['create','rename','fold','order','dissolve'].includes(action)){
    if(action==='order'){
      if(!Array.isArray(order)||order.length!==groups.length||new Set(order).size!==order.length||!order.every(id=>groups.some(t=>t.id===id)))throw Error('分组顺序已变化')
      return commitGroups(order.map(id=>groups.find(t=>t.id===id)))
    }
    if(action!=='create'&&!groupRow)throw Error('分组不存在')
    if(action==='fold')return commitGroups(groups.map(t=>t===groupRow?{...t,folded:!t.folded}:t))
    if(action==='dissolve'){
      const rows=[...library.chats,...(library.trash||[]).flatMap(t=>t.chats)].filter(t=>(t.mode??0)===mode&&t.chatGroup===group)
      for(const t of rows)delete t.chatGroup
      try{return commitGroups(groups.filter(t=>t!==groupRow))}
      catch(e){for(const t of rows)t.chatGroup=group;throw e}
    }
    const label=typeof name==='string'?name.trim():''
    if(!label||label.length>36||/[\p{Cc}]/u.test(label)||groups.some(t=>(action==='create'||t!==groupRow)&&t.name===label))throw Error('请使用不重复的分组名，最多 36 字')
    if(action==='create')return commitGroups([...groups,{id:randomUUID(),name:label}])
    return commitGroups(groups.map(t=>t===groupRow?{...t,name:label}:t))
  }
  if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length)throw Error('请重新选择会话')
  const chosen=new Set(ids)
  const rows=library.chats.filter(c=>chosen.has(c.id)&&(c.mode??0)===mode&&!!c.archivedAt===archived)
  if(rows.length!==ids.length||new Set(rows.map(c=>c.id)).size!==ids.length)throw Error('所选会话已变化，请重新选择')
  if(['trash','archive','unarchive'].includes(action)){
    const active=rows.filter(c=>blocked(c.id,action))
    if(active.length)throw Error('以下会话正在使用，请先结束任务或退出对应会话 · '+active.map(t=>t.title).join('、'))
  }
  const now=Date.now()
  if(action==='trash'){
    const {chats,trash=[]}=library
    const removed=new Set(rows)
    library.chats=chats.filter(c=>!removed.has(c))
    library.trash=[...rows.map(c=>({id:randomUUID(),kind:'chat',folder:c.folder,chats:[c],mode,deletedAt:now})),...trash]
    try{save()}catch(error){library.chats=chats;library.trash=trash;throw error}
    return
  }
  const changes=rows.map((c,i)=>{
    if(action==='pin'||action==='unpin')return ['pinnedAt',action==='pin'?now-i:null]
    if(action==='archive'||action==='unarchive')return ['archivedAt',action==='archive'?now:undefined]
    if(action==='group'&&(!group||groupRow))return ['chatGroup',group||undefined]
    if(action==='tag'||action==='untag'){
      const v=tags(values)
      if(!v.length)throw Error('请填写标签')
      const prior=c.tags||[]
      return ['tags',action==='tag'?tags([...new Set([...prior,...v])]):prior.filter(s=>!v.includes(s))]
    }
    throw Error('会话操作无效')
  })
  const before=rows.map((c,i)=>c[changes[i][0]])
  const set=(c,k,v)=>{if(v===undefined)delete c[k];else c[k]=v}
  rows.forEach((c,i)=>set(c,...changes[i]))
  try{save()}catch(error){rows.forEach((c,i)=>set(c,changes[i][0],before[i]));throw error}
}
module.exports={organize}
