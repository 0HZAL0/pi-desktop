// Read only the active branch's verified attachment snapshots. Never reopen a mentioned path.
const {split,orderedParts}=require('./ux-rules.js')
const {createHash}=require('node:crypto')
const scope=c=>c.mode?['project',c.mode,c.folder]:['assistant',c.assistantId||'']
const same=(a,b)=>JSON.stringify(scope(a))===JSON.stringify(scope(b))
function* snapshots(messages){
  for(let i=messages.length-1;i>=0;i--){
    const m=messages[i],map=m.attachmentLayout
    if(m.role!=='user'||!m.entryId||!Array.isArray(map?.reuse))continue
    const content=Array.isArray(m.content)?m.content:[{type:'text',text:m.content}]
    const text=content.filter(p=>p.type==='text').map(p=>p.text).join('\n')
    const pictures=content.filter(p=>p.type==='image').map((image,i)=>({name:map.images[i],image}))
    const parts=orderedParts(split(text,map).items,pictures,map.order)
    if(parts.length!==map.reuse.length)continue
    for(const [index,p] of parts.entries()){
      if(map.reuse[index]!==true||p.pathOnly||p.pdfOriginal||p.citations?.length)continue
      const type=p.image?.mimeType,body=p.image?p.image.data:p.body
      if(typeof body!=='string'||!body||body.length>(p.image?4*Math.ceil(100*1024**2/3):4_000_000))continue
      if(p.image&&(!/^image\/(png|jpeg|gif|webp)$/.test(type)||!/^[a-zA-Z0-9+/]+={0,2}$/.test(body)))continue
      const name=p.name.split(/[\\/]/).pop().replace(/[\u0000-\u001f]/g,'_')
      const key=createHash('sha256').update(JSON.stringify([m.entryId,index,name,type])).update(body).digest('hex')
      yield {key,name,type,body,at:Number(m.timestamp)||Date.parse(m.timestamp)||0}
    }
  }
}
function history({current,chats,read},args){
  if(!current||args.id!==current.id)throw Error('会话已切换')
  const allowed=c=>!c.archivedAt&&(same(c,current)||args.all===true)
  if(args.op==='sessions')return chats.filter(allowed).map(c=>({id:c.id,mode:c.mode||0,title:c.title}))
  const owner=chats.find(c=>c.id===args.owner&&allowed(c))
  if(!owner)throw Error('原会话不可用')
  const items=snapshots(read(owner))
  if(args.op==='list')return Array.from(items,({key,name,type,at})=>({key,name,type,at}))
  if(args.op==='preview')for(const t of items)if(t.key===args.key)return t
  throw Error('附件已变化，请重新选择')
}
module.exports={history,snapshots,same}
