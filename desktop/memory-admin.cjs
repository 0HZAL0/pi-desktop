// The management catalogue is separate from the active chat's retrieval scope.
const {createHash}=require('node:crypto')
const version=t=>createHash('sha256').update(JSON.stringify(t)).digest('hex')
function tags(values){
  if(!Array.isArray(values)||values.length>32||values.some(v=>typeof v!=='string'||!v.trim()||v.trim().length>32||/[\p{Cc}，,]/u.test(v)))
    throw Error('最多 32 个标签，每个标签不超过 32 字')
  return [...new Set(values.map(v=>v.trim()))]
}
function label(library,scope){
  if(scope==='global')return '全局'
  if(scope.startsWith('assistant:')){
    const id=scope.slice(10)
    return '聊天 · '+(!id?'默认助手':library.assistants?.find(a=>a.id===id)?.name||'已移除助手 '+id.slice(0,6))
  }
  const [,i,...path]=scope.split(':')
  return (['聊天','查阅','编程'][i]||'未关联')+(path.length?' · '+path.join(':'):'模式')
}
function catalog(library){
  return (library.notes||[]).filter(t=>!t.doc).map(t=>({
    id:t.id,title:t.title,body:t.body,scope:t.scope,scopeName:label(library,t.scope),
    tags:t.tags||[],on:t.on,recall:t.recall||'manual',deletedAt:t.deletedAt,
    revisionCount:t.revisions?.length||0,version:version(t)
  }))
}
function batch(list,{rows,action,values},persist,checked){
  if(!Array.isArray(rows)||!rows.length)throw Error('请选择记忆')
  const chosen=new Map(rows.map(t=>[t.id,t.version]))
  const matches=list.filter(t=>!t.doc&&chosen.has(t.id))
  const trash=['restore','purge'].includes(action)
  if(matches.length!==rows.length||chosen.size!==rows.length||matches.some(t=>!!t.deletedAt!==trash||chosen.get(t.id)!==version(t)))
    throw Error('所选记忆已变化，请刷新后重新选择')
  const bodies=new Set()
  if(action==='restore')for(const t of list)if(!t.deletedAt&&!t.doc)bodies.add(JSON.stringify([t.scope,t.body]))
  const at=Date.now()
  const next=list.flatMap(t=>{
    if(t.doc||!chosen.has(t.id))return [t]
    if(action==='purge')return []
    if(action==='restore'){
      const key=JSON.stringify([t.scope,t.body])
      if(bodies.has(key))throw Error('同一范围内存在相同内容，请分开恢复')
      bodies.add(key)
      return [{...t,deletedAt:undefined,removedWith:undefined}]
    }
    if(action==='trash')return [{...t,deletedAt:at,removedWith:undefined}]
    if(['enable','disable'].includes(action))return [{...t,on:action==='enable'}]
    if(['always','smart','manual'].includes(action))return [{...t,recall:action}]
    if(['tag','untag'].includes(action)){
      const input=tags(values)
      if(!input.length)throw Error('请输入要调整的标签')
      const old=t.tags||[]
      return [{...t,tags:action==='tag'?tags([...new Set([...old,...input])]):old.filter(v=>!input.includes(v))}]
    }
    throw Error('不支持的记忆操作')
  })
  persist('notes',checked(next))
  return matches.length
}
function snapshot(doc){
  return {number:doc.number||(doc.revisions?.length||0)+1,title:doc.title,body:doc.body,...(doc.sections?{sections:doc.sections}:{}),at:doc.updatedAt||doc.at||0}
}
function replace(doc,source){
  if(doc.body===source.body)return doc
  return {...doc,body:source.body,title:source.title,sections:source.sections,updatedAt:Date.now(),
    number:(doc.number||(doc.revisions?.length||0)+1)+1,revisions:[snapshot(doc),...doc.revisions||[]]}
}
function documentVersions(items,list,{key,action,stamp,left,right},persist,checked){
  const doc=items.find(t=>t.doc&&t.id===key)
  if(!doc)throw Error('文档已移除或不在本会话范围内')
  const versions=[snapshot(doc),...doc.revisions||[]]
  if(action==='list')return {stamp:version(doc),rows:versions.map(({title,at,body,number},i)=>({title,at,size:body.length,index:i,number:number||versions.length-i}))}
  if(version(doc)!==stamp)throw Error('文档已更新，请重新打开版本历史')
  const entry=i=>{
    if(!Number.isInteger(i)||i<0||i>=versions.length)throw Error('请选择有效版本')
    return versions[i]
  }
  const a=entry(left)
  if(action==='view')return a.body
  if(action==='diff'){
    const b=entry(right)
    const diff=require('diff').diffLines(a.body,b.body,{timeout:350,maxEditLength:3000})
    if(!diff)return [{removed:true,value:a.body},{added:true,value:b.body}]
    return diff.map(({added,removed,value})=>({added,removed,value}))
  }
  if(action!=='restore'||!left)throw Error('请选择历史版本')
  if(a.body===doc.body)throw Error('当前正文已与所选版本相同')
  if(items.some(t=>t.doc&&t.scope===doc.scope&&t.id!==key&&t.body===a.body))throw Error('同库已有相同正文')
  persist('notes',checked(list.map(t=>t===doc?replace(doc,a):t)))
}
module.exports={version,tags,catalog,batch,replace,documentVersions}
