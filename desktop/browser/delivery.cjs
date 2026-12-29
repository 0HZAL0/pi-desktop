const {app,dialog}=require('electron')
const fs=require('node:fs/promises'),path=require('node:path')
const {randomUUID}=require('node:crypto')
const {seal,unseal,redact}=require('./state.cjs')
const {clean}=require('./page.cjs')
const escape=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
function report(job,records,frames,format){
  const summary=redact({goal:job?.task,criteria:job?.criteria,status:job?.status,summary:job?.summary,elapsed:job?.elapsed,requests:job?.requests,
    model:job?.model,remaining:job?.remaining,errors:job?.errors,evidence:job?.evidence,data:job?.data,records})
  if(format==='json')return JSON.stringify(summary,null,2)
  const html=format==='html'
  const lines=[]
  function heading(text){lines.push(html?'<h2>'+escape(text)+'</h2>':'## '+text)}
  function content(value){lines.push(html?'<pre>'+escape(value)+'</pre>':String(value).split('\n').map(x=>'    '+x).join('\n'))}
  heading('Pi · 浏览器任务报告')
  content([summary.goal,summary.criteria,summary.status,summary.model,Math.round((summary.elapsed||0)/1000)+' 秒 · '+(summary.requests||0)+' 次模型请求'].filter(Boolean).join('\n'))
  heading('结果与验收')
  content(summary.summary||'尚无最终结论')
  if(summary.remaining)content('待处理 · '+summary.remaining)
  heading('步骤与网页来源')
  for(const row of summary.evidence||summary.records||[])content([new Date(row.time).toLocaleString(),row.action,row.site||row.origin,row.excerpt].join(' '))
  heading('异常与恢复')
  content(summary.errors?.map(x=>x.reason).join('\n')||'无记录')
  if(summary.data?.length){heading('提取结果');content(summary.data.join('\n'))}
  const keys=frames.filter(x=>x.action!=='录像').slice(-6)
  if(keys.length)heading('关键画面 · 按时间顺序')
  for(const f of keys){content(new Date(f.time).toLocaleString()+' · '+clean(f.action));lines.push(html?'<img src="'+f.src+'">':'![网页截图]('+f.src+')')}
  return (html?'<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'"><style>body{font:15px system-ui;max-width:860px;margin:40px auto}pre{white-space:pre-wrap;overflow-wrap:anywhere}img{max-width:100%}</style>':'')+lines.join('\n\n')
}
function create(win,data,slot){
  const dir=path.join(app.getPath('userData'),'web-recordings-'+slot)
  let tail=Promise.resolve(),last=0,count=0
  async function prune(){
    const items=[]
    for(const name of await fs.readdir(dir).catch(()=>[])){
      if(!/^\d+-[\da-f-]+\.frame$/.test(name))continue
      const file=path.join(dir,name),s=await fs.lstat(file).catch(()=>null)
      if(s?.isFile())items.push({file,size:s.size,time:s.mtimeMs})
    }
    let bytes=0
    for(const x of items.sort((a,b)=>b.time-a.time)){
      bytes+=x.size
      if(bytes>data.disk*1048576||Date.now()-x.time>data.days*86400000)await fs.unlink(x.file).catch(()=>{})
    }
  }
  function keep(frame){
    if(!data.keepFilm||count>5)return
    count++
    tail=tail.then(async()=>{
      const encoded=seal(frame)
      if(!encoded)return
      await fs.mkdir(dir,{recursive:true})
      await fs.writeFile(path.join(dir,frame.time+'-'+randomUUID()+'.frame'),encoded,{flag:'wx'})
      if(Date.now()-last>15000){last=Date.now();await prune()}
    }).catch(()=>{}).finally(()=>count--)
  }
  async function archived(owner,remove=false){
    await tail;await prune()
    const out=[]
    let bytes=0
    for(const name of (await fs.readdir(dir).catch(()=>[])).sort().reverse()){
      if(!/^\d+-[\da-f-]+\.frame$/.test(name))continue
      const file=path.join(dir,name)
      const frame=unseal(await fs.readFile(file,'utf8').catch(()=>null))
      if(!owner||frame?.owner!==owner)continue
      if(remove){await fs.unlink(file).catch(()=>{});continue}
      bytes+=frame.src.length
      if(bytes>data.retention*1048576)break
      out.push(frame)
    }
    return out.reverse()
  }
  async function save(format,body){
    if(!['html','md','json','webm'].includes(format))throw Error('不支持该格式')
    if(format==='webm'&&(!(body instanceof Uint8Array)||body.length>128*1048576||Buffer.from(body.slice(0,4)).toString('hex')!=='1a45dfa3'))throw Error('录像格式或大小无效')
    const {filePath}=await dialog.showSaveDialog(win,{defaultPath:'pi-browser-'+Date.now()+'.'+format})
    if(!filePath)return
    if(!filePath.endsWith('.'+format))throw Error('请保留文件扩展名')
    await require('../save-file.cjs').destination(filePath,{exclusive:true})(body)
    return filePath
  }
  void prune()
  return {keep,archived,save,report}
}
module.exports={create,report}
