// Original PDF bytes are scoped to one manually submitted turn. They must
// never enter the session map, memory, summaries, background tasks or retries
// against a different endpoint.
const key=model=>JSON.stringify([model?.provider,model?.id,model?.baseUrl])
const supported=model=>model?.api==='openai-responses'&&model.input?.includes('image')&&model.baseUrl

function prepare(items,layout,model,limit){
  const marked=layout?.files?.filter(f=>f.pdfOriginal)||[]
  if(!items&&!marked.length)return
  if(!Array.isArray(items)||!items.length||items.length>32||items.length!==marked.length)
    throw Error('历史记录未保留 PDF 原件，请重新添加后再发送')
  let size=0,cost=0
  const files=items.map(({name,path,data,target,cost:tokens},i)=>{
    const entry=marked[i]
    if(!supported(model)||key(model)!==target)throw Error('PDF 原文件的目标模型已改变')
    if(!(data instanceof Uint8Array)||!Number.isSafeInteger(tokens)||tokens<2048||
      typeof path!=='string'||!path.startsWith('pi-attachment:/')||entry.path!==path||entry.name!==name||
      !/^[^/\\\x00-\x1f]+\.pdf$/i.test(name)||entry.size!==data.byteLength)
      throw Error('原文件与附件记录不一致，请重新添加')
    size+=data.byteLength
    cost+=tokens
    if(size>Math.min(limit,50000000)||!Number.isSafeInteger(cost))throw Error('PDF 原文件合计超过发送限制')
    const buffer=Buffer.from(data.buffer,data.byteOffset,data.byteLength)
    if(!buffer.subarray(0,1024).includes('%PDF-'))throw Error('PDF 文件头无效')
    return {path,part:{type:'input_file',filename:name,file_data:'data:application/pdf;base64,'+buffer.toString('base64')}}
  })
  return {target:key(model),files,cost}
}
function apply(delivery,model,payload){
  if(!delivery)return
  if(!supported(model)||delivery.target!==key(model)||payload.model!==model.id||!Array.isArray(payload.input))
    throw Error('无法核对 PDF 原文件的接收模型，本轮已停止')
  const content=m=>typeof m.content==='string'?[{type:'input_text',text:m.content}]:m.content
  const matches=payload.input.filter(m=>m?.role==='user'&&Array.isArray(content(m))&&
    delivery.files.every(({path})=>content(m).some(t=>t.type==='input_text'&&typeof t.text==='string'&&t.text.includes(path))))
  if(matches.length!==1)
    throw Error('PDF 与本轮用户消息不一致，已停止发送')
  const user=matches[0]
  user.content=[...content(user),...delivery.files.map(f=>f.part)]
  delivery.sent=true
}
module.exports={prepare,apply}
