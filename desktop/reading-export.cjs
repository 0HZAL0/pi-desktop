const {createHash}=require('node:crypto')
const versions=require('./message-versions.cjs')
const attachments=require('./attachment-record.cjs')

function project(data,opts){
  const rows=[],chats=[],chosen=opts.selected?new Set(opts.selected):null
  let selectedCount=0,originalBytes=0
  for(const raw of data.chats){
    const chat=versions.readingChat(raw)
    const title=chat.title&&!/@(?:"?)(?:[a-z]:[\\/]|\/|\\\\)/i.test(chat.title)?chat.title:'会话'
    const byId=new Map(chat.entries.map(e=>[e.id,e])),entries=[]
    let all=true
    for(const [index,e] of chat.entries.entries()){
      const m=e.message
      if(!m||!['assistant','user','toolResult'].includes(m.role)||m.role==='toolResult'&&!opts.work)continue
      const parts=Array.isArray(m.content)?m.content:[{type:'text',text:String(m.content??'')}]
      const content=[],files=[],assets=[],originalNames=[]
      const map=attachments.read(e,byId.get(e.parentId))
      const question=map?.files.length&&!opts.attachments?(map.plain??attachments.text(m).slice(0,map.question)):null
      const local=opts.attachments&&map?.plain!=null?require('./ux-rules.js').split(attachments.text(m),map):null
      if(local)content.push({type:'text',text:local.question})
      if(question!==null)content.push({type:'text',text:question})
      for(const p of parts){
        if(p.type==='text'&&question===null&&!local)content.push({type:'text',text:p.text})
        else if(p.type==='image'&&opts.attachments&&opts.images&&/^image\/(png|jpeg|webp|gif)$/.test(p.mimeType))
          content.push({type:'image',mimeType:p.mimeType,data:p.data})
        else if(p.type==='toolCall'&&opts.work)content.push({type:'text',text:JSON.stringify({name:p.name,arguments:p.arguments})})
      }
      if(opts.attachments)for(const f of map?.files||[]){
        originalNames.push(f.name.split(/[\\/]/).pop())
        files.push(originalNames.at(-1)+(f.pathOnly?'（仅路径，无快照）':f.pdfOriginal?'（仅正文快照，无 PDF 原始字节）':''))
        if(local&&!f.path){
          const item=local.items[map.files.indexOf(f)]
          if(item)content.push({type:'text',text:'附件 '+item.name+'\n'+item.body})
        }
        if(f.path&&!f.pathOnly)content.push({type:'text',text:'附件 '+originalNames.at(-1)+'\n'+f.body})
      }
      if(opts.sources&&map){
        const citations=[...(Array.isArray(map.citations)?map.citations:[]),...map.files.flatMap(f=>Array.isArray(f.citations)?f.citations:[])]
        const refs=[...new Set(citations.filter(c=>typeof c?.title==='string').map(c=>[c.title,c.location].filter(Boolean).join(' · ')))]
        if(refs.length)content.push({type:'text',text:'引用来源\n'+refs.join('\n')})
      }
      if(!content.length){all=false;continue}
      const key=JSON.stringify([chat.id,index])
      const message={role:m.role,content}
      if(opts.models&&m.role==='assistant')message.model=m.modelName||m.model
      if(opts.time&&m.timestamp)message.timestamp=m.timestamp
      const text=content.filter(p=>p.type==='text').map(p=>p.text).join('\n')
      const images=content.filter(p=>p.type==='image').length
      rows.push({key,chat:chat.id,parent:chat.parentChat,title,role:m.role,files,images,originalNames,
        preview:text,length:text.length,sensitive:/密码|密钥|身份证|令牌|password|api.?key|secret|bearer\s|sk-[\w-]+|[\w.]+@[\w.-]+\.\w+/i.test(text)})
      if(chosen&&!chosen.has(key)){all=false;continue}
      if(opts.format==='zip'&&opts.attachments){
        if(map)for(const [i,item] of require('./ux-rules.js').split(attachments.text(m),map).items.entries()){
          const name=originalNames[i]
          const supplied=opts.originalFiles?.[key]?.[i]
          if(supplied){
            const extension=name.split('.').pop().toLowerCase()
            if(supplied.name!==name||!['pdf','csv','tsv','txt','md','json','docx','xlsx','pptx','odt','rtf'].includes(extension)||
              !(supplied.bytes instanceof Uint8Array)||(originalBytes+=supplied.bytes.length)>64*1024*1024)
              throw Error('原文件不匹配、格式不支持或总量超过 64 MB')
            assets.push({name,extension,bytes:Buffer.from(supplied.bytes)})
          }else if(!item.pathOnly)assets.push({name,extension:'txt',bytes:Buffer.from(item.body)})
        }
        let image=0
        for(const p of content)if(p.type==='image'){
          const name=map?.images?.[image++]||'图片'
          assets.push({name,extension:p.mimeType.slice(6),bytes:Buffer.from(p.data,'base64')})
        }
      }
      selectedCount++
      entries.push({id:String(index),message,...(assets.length?{assets}:{})})
    }
    if(entries.length)chats.push({id:chat.id,parentChat:chat.parentChat,title:all?title:'选中消息',entries})
  }
  if(chosen&&(!selectedCount||selectedCount!==chosen.size))throw Error('请重新选择消息')
  return {rows,chats}
}
function produce(data,opts,preview){
  const {rows,chats}=project(data,preview?{...opts,selected:null}:opts)
  const stamp=createHash('sha256').update(JSON.stringify([data.chats,opts.format,opts.attachments,opts.images,opts.models,opts.work,opts.time,opts.sources])).digest('hex')
  if(preview)return {rows,stamp}
  if(!Array.isArray(opts.selected)||!opts.stamp||opts.stamp!==stamp)throw Error('会话或选项已变化，请重新预览')
  const {readable}=require('./backup-format.cjs')
  const payload={chats,reading:true}
  if(opts.format!=='zip')return readable(payload,opts.format==='pdf'?'html':opts.format)
  const files={},manifest=[]
  for(const [i,chat] of chats.entries()){
    const file='chats/'+String(i+1).padStart(4,'0')+'.html'
    files[file]=Buffer.from(readable({reading:true,chats:[chat]},'html'))
    const snapshots=[]
    for(const entry of chat.entries)for(const asset of entry.assets||[]){
      const key='attachments/'+(i+1)+'/'+(snapshots.length+1)+'.'+asset.extension
      files[key]=asset.bytes
      snapshots.push({message:entry.id,name:asset.name,file:key})
    }
    manifest.push({id:chat.id,parentChat:chat.parentChat,title:chat.title,file,snapshots})
  }
  files['index.json']=Buffer.from(JSON.stringify(manifest,null,2))
  return require('fflate').zipSync(files,{level:5})
}
async function pdf(html){
  if(Buffer.byteLength(html)>12*1024*1024)throw Error('PDF 内容过大，请分批选择消息')
  const {BrowserWindow}=require('electron')
  const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,
    javascript:false,partition:'pi-reading-export'}})
  const wc=win.webContents
  wc.setWindowOpenHandler(()=>({action:'deny'}))
  wc.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','file://*/*']},(_,done)=>done({cancel:true}))
  const timeout=setTimeout(()=>{if(!win.isDestroyed())win.destroy()},45000)
  try{
    await wc.loadURL('data:text/html;charset=utf-8;base64,'+Buffer.from(html).toString('base64'))
    return await wc.printToPDF({pageSize:'A4',printBackground:true})
  }finally{clearTimeout(timeout);if(!win.isDestroyed())win.destroy()}
}
module.exports={produce,pdf}
