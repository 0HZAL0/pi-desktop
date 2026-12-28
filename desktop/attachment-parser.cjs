const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads')
const {kind,ext}=require('./attachment-types.js')
const {book,html,decode,rtf,zippedText}=require('./attachment-docs.cjs')
async function parse({name,bytes}){
  const type=ext(name),file={name,bytes:Buffer.from(bytes)}
  let rows,unit='',warning='',tables
  if(['pdf','docx','xlsx','pptx'].includes(type)){
    rows=type==='xlsx'?require('./attachment-docs.cjs').office(file,true):await require('./knowledge.cjs').pages(file)
    if(type==='docx'){
      rows=[['正文',rows.map(r=>r[1]).join('\n')]]
      warning='提取正文和表格文字，不含图片、页眉与批注。'
    }
    if(type==='xlsx'){
      const sheets=new Map()
      for(const [label,text,cells] of rows){
        const at=label.lastIndexOf(' · 行 '),sheet=label.slice(0,at)
        if(!sheets.has(sheet))sheets.set(sheet,[])
        sheets.get(sheet).push({n:Number(label.slice(at+5)),cells,text:label.slice(at+3)+'\t'+text})
      }
      tables=Array.from(sheets.values(),lines=>lines.map(({n,cells})=>({n,cells})))
      rows=Array.from(sheets,([name,lines])=>[name,lines.map(r=>r.text).join('\n')])
      warning='包含行号和单元格文本，可能含隐藏内容。公式使用缓存值，不执行计算。'
      unit='张表'
    }
    if(type==='pdf'||type==='pptx'){
      unit='页'
      warning=type==='pdf'?'默认提取文字。支持图片的模型可逐页选择图片或图文，扫描页可先识别。':'仅发送所选页的可提取文字，图表和扫描内容需另行识别。'
    }
  }else if(type==='epub'){rows=book(file);unit='章'}
  else if(type==='zip'){
    rows=zippedText(file);unit='个文件'
    warning='只列出支持的文本和源码，跳过隐藏文件、依赖和构建目录。请勾选要发送的文件。'
  }else if(type==='rtf'){rows=[['正文',rtf(bytes)]];warning='仅提取基础 RTF 文本，请核对编码和排版。'}
  else if(kind(name)==='text'){
    const source=decode(bytes)
    if(/^x?html?$/.test(type)){
      rows=[['网页正文',html(source)],['HTML 源码',source]];unit='种视图'
      warning='本地提取静态文本，不请求网页资源。可改选源码。'
    }else rows=[['正文',source]]
  }else throw Error('不支持此格式')
  if(rows.length>2000||rows.reduce((n,t)=>n+t[1].length,0)>4_000_000)throw Error('内容超过 400 万字或 2000 项，请先拆分')
  if(!rows.length||type!=='pdf'&&!rows.some(t=>t[1].trim()))throw Error('未提取到文字，请检查格式或改用图片')
  return {rows,unit,warning,...(tables?{tables}:{})}
}
if(!isMainThread&&workerData?.attachment){
  parse(workerData.attachment).then(result=>parentPort.postMessage({result}),err=>parentPort.postMessage({error:err.name==='PasswordException'?'PDF 已加密，请先解锁':err.message.slice(0,180)}))
}
let active=0
async function isolated(file,limit){
  if(!(file?.bytes instanceof Uint8Array)||file.bytes.length>limit||typeof file.name!=='string'||file.name.length>1024)throw Error('文件超限或无效')
  if(active>=4)throw Error('正在解析其他文件，请稍后重试')
  active++
  try{
    return await new Promise((resolve,reject)=>{
      const worker=new Worker(__filename,{workerData:{attachment:file},resourceLimits:{maxOldGenerationSizeMb:256}})
      const timeout=setTimeout(()=>end(Error('解析超时，请拆分文件')),30000)
      function end(err,value){
        clearTimeout(timeout)
        if(err)worker.terminate()
        if(err)reject(err)
        else resolve(value)
      }
      worker.once('message',({result,error})=>end(error?Error(error):null,result))
      worker.once('error',e=>end(e))
      worker.once('exit',()=>{clearTimeout(timeout);reject(Error('解析中断，请拆分或检查文件'))})
    })
  }finally{active--}
}
module.exports={parse,isolated}
