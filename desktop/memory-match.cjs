// Deliberately narrow local matches. Similar wording may prompt a review but never replaces a note automatically.
function phrase(text){
  return text.trim().replace(/^(?:请)?记住[：:，, ]*/,'').replace(/[。！!]+$/,'')
    .replace(/^(?:请)?(?:使用|用)(简体中文|繁体中文|英文)(?:回复|回答)$/,'$1回答')
}
function subject(text){
  const s=phrase(text)
  if(/^(?:我的名字是|请叫我|我叫)\S{1,32}$/.test(s))return 'name'
  if(/^(?:请|以后|始终|都|默认|用|使用)*(?:简体中文|繁体中文|英文|英语|中文|日语|日文)(?:回复|回答)$/.test(s))return 'language'
  if(/^(回答|回复)(尽量|请|要|需)?(精简|简短|简洁|简明|详细|详尽)$/.test(s))return 'length'
  return ''
}
function match(items,scope,title,body){
  const rows=items.filter(t=>!t.doc&&!t.deletedAt&&t.scope===scope)
  const text=phrase(body),topic=subject(body)
  const duplicate=rows.find(t=>phrase(t.body)===text)
  if(duplicate)return {duplicate:true,key:duplicate.id}
  const old=rows.find(t=>topic&&subject(t.body)===topic)||
    rows.find(t=>title&&title!=='对话偏好'&&t.title===title)||
    rows.find(t=>text.length>=6&&phrase(t.body).slice(0,6)===text.slice(0,6))
  if(old)return {key:old.id,stamp:require('./memory-admin.cjs').version(old),body:old.body,title:old.title}
  return null
}
function history(t){
  const rows=t.revisions||[]
  if(!t.origin||t.origin.change||!rows.length)return rows
  // An old editor left the original message reference on the edited record.
  return rows.map((r,i)=>i===rows.length-1?{...r,origin:t.origin}:r)
}
function current(t){return !t.origin?.change&&t.revisions?.length?undefined:t.origin}
function revise(t,title,body,origin){
  const revisions=[{title:t.title,body:t.body,at:Date.now(),origin:current(t)},...history(t)]
  return {...t,title,body,origin,revisions}
}
function receipts(items,id,choices){
  const rows=[]
  for(const t of items){
    if(t.doc)continue
    const seen=new Set()
    const changes=[{...t,origin:current(t)},...history(t)]
    for(const [i,r] of changes.entries()){
      const source=r.origin?.source
      if(r.origin?.chat!==id||!source||seen.has(source))continue
      seen.add(source)
      rows.push({key:t.id,source,scope:choices[t.scope],title:r.title,body:r.body,change:r.origin.change,
        latest:i===0,stamp:i===0?require('./memory-admin.cjs').version(t):undefined})
    }
  }
  return rows
}
module.exports={subject,match,revise,current,receipts}
