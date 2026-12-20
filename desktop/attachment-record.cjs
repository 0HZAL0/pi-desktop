// A Pi custom entry is local session data. It never becomes a model message.
const {createHash}=require('node:crypto')
const {layout,split}=require('./ux-rules.js')
const type='pi-desktop.attachments.v1'
const marker=e=>e?.type==='custom'&&e.customType===type
const parts=m=>Array.isArray(m.content)?m.content:[{type:'text',text:m.content}]
const text=m=>parts(m).filter(p=>p.type==='text').map(p=>p.text).join('\n')
const count=m=>parts(m).filter(p=>p.type==='image').length
const digest=(s,map)=>createHash('sha256').update(JSON.stringify(map)).update('\0').update(s).digest('hex')
function prepare(message,images,map){
  map??=layout(message,images.map((image,i)=>({image,name:'图片 '+(i+1)})))
  const parsed=split(message,map)
  if(map.v!==1||!Array.isArray(map.files)||!Array.isArray(map.images)||map.images.length!==images.length||
    map.files.length+images.length>32||parsed.items.length!==map.files.length||map.question!==parsed.question.length||
    map.images.some(n=>typeof n!=='string'||!n.length||n.length>32768))throw Error('附件记录与消息不一致，请重新检查')
  return {hash:digest(message,map),map}
}
function matches(message,record){
  return record?.map?.images?.length===count(message)&&record.hash===digest(text(message),record.map)
}
function read(entry,parent){
  const m=entry.message
  if(m?.role!=='user'||!marker(parent)||entry.parentId!==parent.id||!parent.data?.map)return
  try{
    const checked=prepare(text(m),parts(m).filter(p=>p.type==='image'),parent.data.map)
    if(checked.hash===parent.data.hash)return checked.map
  }catch{} // Malformed imports keep the full original message.
}
module.exports={type,marker,prepare,matches,read,text}
