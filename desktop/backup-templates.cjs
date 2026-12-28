// Only transport the fields used by the local template editor.
function clean(items){
  if(!Array.isArray(items)||items.length>2000)throw Error('模板列表无效或超过 2000 条')
  const seen=new Set()
  const result=items.map(row=>{
    const {id,body,category='',scope=null,pinned=false,shortcut='',tools=[]}=row||{}
    if(typeof id!=='string'||!/^[\p{L}\p{N}_-]{1,32}$/u.test(id)||typeof body!=='string'||!body.trim()||body.length>4000||
      typeof category!=='string'||category.length>32||![null,0,1,2].includes(scope)||typeof pinned!=='boolean'||
      typeof shortcut!=='string'||!/^([1-9]|)$/.test(shortcut)||!Array.isArray(tools)||tools.some(i=>![0,1,2].includes(i)||scope!=null&&scope!==i))
      throw Error('提示词模板格式无效')
    for(const i of scope==null?[0,1,2]:[scope]){
      const key=i+':'+id.toLowerCase()
      if(seen.has(key))throw Error('模板名称重复，请检查适用范围')
      seen.add(key)
    }
    return {id,body,category,scope,pinned,shortcut,tools:[...new Set(tools)]}
  })
  if(Buffer.byteLength(JSON.stringify(result))>4*1024*1024)throw Error('模板超过 4 MB，请减少本次导出内容')
  return result
}
const overlap=(a,b)=>a.scope==null||b.scope==null||a.scope===b.scope
function merge(before,incoming,overwrite=false){
  return apply(before,incoming,overwrite).templates
}
function selected(items,modes){
  return clean(items).filter(t=>t.scope==null||modes.includes(t.scope))
    .map(t=>({...t,tools:t.tools.filter(i=>modes.includes(i))}))
}
function apply(before,incoming,overwrite,modes=[0,1,2]){
  const source=selected(incoming,modes),local=clean(before)
  const skipped=[]
  const result=local.slice()
  for(const item of source){
    const matches=result.filter(t=>overlap(t,item)&&t.id.toLowerCase()===item.id.toLowerCase())
    if(matches.length&&(!overwrite||matches.some(t=>t.scope!==item.scope))){
      skipped.push(item.id)
      continue
    }
    const current=matches[0]
    if(item.scope===null&&current){
      item.tools.push(...current.tools.filter(i=>!modes.includes(i)))
      if(modes.length<3)item.shortcut=current.shortcut
    }
    if(item.shortcut&&result.some(t=>t!==current&&overlap(t,item)&&t.shortcut===item.shortcut)){
      skipped.push(item.id)
      continue
    }
    if(current)result[result.indexOf(current)]=item
    else result.push(item)
  }
  return {templates:clean(result),skipped}
}
module.exports={clean,selected,apply,merge}
