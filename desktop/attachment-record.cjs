// A Pi custom entry is local session data. It never becomes a model message.
const {createHash}=require('node:crypto')
const {layout,split,imageHints}=require('./ux-rules.js')
const type='pi-desktop.attachments.v1'
const marker=e=>e?.type==='custom'&&e.customType===type
const parts=m=>Array.isArray(m.content)?m.content:[{type:'text',text:m.content}]
const text=m=>parts(m).filter(p=>p.type==='text').map(p=>p.text).join('\n')
const digest=(s,map)=>createHash('sha256').update(JSON.stringify(map)).update('\0').update(s).digest('hex')
function prepare(message,images,map){
  map??=layout(message,images.map((image,i)=>({image,name:'图片 '+(i+1)})))
  const parsed=split(message,map)
  if(map.v!==1||!Array.isArray(map.files)||!Array.isArray(map.images)||map.images.length!==images.length||
    map.files.length+images.length>32||parsed.items.length!==map.files.length||(map.plain?.length??map.question)!==parsed.question.length||
    map.images.some(n=>typeof n!=='string'||!n.length||n.length>32768))throw Error('附件记录与消息不一致，请重新检查')
  return {hash:digest(message,map),map}
}
function bind(message,record){
  const s=text(message),images=parts(message).filter(p=>p.type==='image')
  if(record?.map?.images?.length===images.length){
    const {map,hash}=record
    if(hash===digest(s,map))return record
    // Match the exact pre-normalization message before binding the new digest.
    const at=s.lastIndexOf('\n\n')
    if(at>=0&&imageHints(s.slice(at),images.length)&&hash===digest(s.slice(0,at),map))
      return prepare(s,images,map)
  }
  return prepare(s,images)
}
function read(entry,parent){
  const m=entry.message
  if(m?.role!=='user'||!marker(parent)||entry.parentId!==parent.id||!parent.data?.map)return
  try{
    const checked=prepare(text(m),parts(m).filter(p=>p.type==='image'),parent.data.map)
    if(checked.hash===parent.data.hash)return checked.map
  }catch{} // Malformed imports keep the full original message.
}
const reader='read_attachment'
function readerSpec(Type){
  return {name:reader,
    description:'Use this tool to read @path or @"path with spaces" attachments only when needed, including PDF, Office and pi-attachment:/ paths. Pass the exact path without @ or quotes. It returns the latest attached snapshot, limited to the selected content. Offset and limit count UTF-16 units. Use nextOffset to continue.',
    parameters:Type.Object({path:Type.String(),offset:Type.Optional(Type.Integer({minimum:0})),
      limit:Type.Optional(Type.Integer({minimum:1,maximum:16384}))},{additionalProperties:false})}
}
function hasPaths(record){
  return Array.isArray(record?.map?.files)&&record.map.files.some(f=>typeof f?.path==='string'&&!f.pathOnly)
}
// Paths are lookup keys only. An imported record or a tool argument must
// never turn into permission to open an arbitrary file on this machine.
function page(files,{path,offset=0,limit=8192}){
  if(typeof path!=='string'||!path||!Number.isSafeInteger(offset)||offset<0||
    !Number.isSafeInteger(limit)||limit<1||limit>16384)throw Error('附件路径或读取范围无效')
  const entry=files.find(f=>f.path===path)
  if(!entry)throw Error('找不到当前会话中已引用的附件，请使用文件引用的原始路径')
  if(entry.pathOnly)throw Error('此文件仅提供了路径，没有可读取的附件内容')
  const {body}=entry
  if(offset>=body.length)throw Error('超出附件内容范围')
  let end=Math.min(offset+limit,body.length)
  if(end<body.length&&/[\uD800-\uDBFF]/.test(body[end-1]))end+=end-offset===1?1:-1
  const nextOffset=end<body.length?end:null
  const header=JSON.stringify({nextOffset,total:body.length})
  return {content:[{type:'text',text:header+'\n'+body.slice(offset,end)}],details:{nextOffset}}
}
function lookup(branch,args){
  for(let i=branch.length-1;i>0;i--){
    const parent=branch[i-1]
    if(!marker(parent)||!Array.isArray(parent.data?.map?.files)||!parent.data.map.files.some(f=>f?.path===args.path))continue
    const map=read(branch[i],parent)
    if(map)return page(map.files,args)
  }
  throw Error('找不到当前会话中已引用的附件，请使用文件引用的原始路径')
}
module.exports={type,marker,prepare,bind,read,text,reader,readerSpec,hasPaths,page,lookup}
