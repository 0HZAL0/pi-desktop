const fs=require('node:fs'),path=require('node:path')
const {createHash,randomUUID}=require('node:crypto')
const {address}=require('./actions.cjs')
const max=16*1024**2
const hash=data=>createHash('sha256').update(data).digest('hex')
const text=name=>/\.(txt|md|json|csv|tsv)$/i.test(name)
function plan(origin,links,after){
  if(!['notice','draft','analyze'].includes(after))throw Error('请选择下载完成后的操作')
  if(!Array.isArray(links)||!links.length||links.length>16)throw Error('每批请选择 1–16 个链接')
  const seen=new Set()
  return links.map(link=>{
    if(typeof link!=='string'||link.length>4096)throw Error('下载链接无效')
    const url=new URL(address(link))
    url.hash=''
    if(url.origin!==origin)throw Error('请按当前网页的站点分批下载')
    if(seen.has(url.href))throw Error('清单有重复链接')
    seen.add(url.href)
    const name=decodeURIComponent(url.pathname.split('/').at(-1))
    if(!name||name.length>128||/[\\/:*?"<>|\p{Cc}\p{Cf}]/u.test(name)||/^[. ]|^(con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(name)||
      !text(name)&&!/\.(pdf|png|jpg|jpeg|webp|gif|xlsx|docx|pptx)$/i.test(name))throw Error('仅支持以常用文档、文本或图片文件名结尾的直链')
    if(after==='analyze'&&!text(name))throw Error('自动分析只支持 UTF-8 文本、Markdown、JSON、CSV 和 TSV')
    return {url:url.href,name,id:randomUUID(),status:'等待中'}
  })
}
async function fetchFile(session,row,signal,limit){
  const response=await session.fetch(row.url,{signal,redirect:'error',cache:'no-store'})
  if(!response.ok||!response.body||response.redirected||response.status!==200||
    /text\/html|application\/xhtml/i.test(response.headers.get('content-type')||''))throw Error('未取得文件，请检查链接和登录状态')
  if(Number(response.headers.get('content-length'))>limit)throw Error('文件过大')
  let size=0
  const chunks=[]
  for await(const chunk of response.body){
    size+=chunk.byteLength
    if(size>limit)throw Error('超过文件或批次大小限制')
    chunks.push(Buffer.from(chunk))
  }
  if(!size)throw Error('文件为空')
  return Buffer.concat(chunks)
}
async function store(dir,name,data,signal){
  const {name:stem,ext}=path.parse(name)
  const temp=path.join(dir,'.pi-'+randomUUID()+'.tmp')
  const fd=await fs.promises.open(temp,'wx',0o600)
  try{
    try{await fd.writeFile(data);await fd.sync()}finally{await fd.close()}
    for(let i=0;i<1000;i++){
      signal?.throwIfAborted()
      const file=path.join(dir,i?stem+' ('+i+')'+ext:name)
      try{await fs.promises.link(temp,file);return file}
      catch(e){if(e.code!=='EEXIST')throw e}
    }
    throw Error('同名文件过多')
  }finally{await fs.promises.unlink(temp)}
}
function batches({files,policy,directory,notify,choose,enabled}){
  const jobs=new Map(),pending=new Map()
  function requestingTab(session,d){
    if(d.method!=='GET'||d.webContents||d.webContentsId>0)return
    for(const [row,{job,tab}] of pending){
      if(tab.session!==session||row.url!==d.url)continue
      pending.delete(row)
      valid(job,tab)
      return tab
    }
  }
  function list(owner){
    return [...jobs.values()].filter(j=>j.owner===owner).reverse().map(j=>({
      id:j.id,origin:j.origin,after:j.after,running:j.running,delivered:j.delivered,time:j.time,
      rows:j.rows.map(({id,name,status,bytes,error})=>({id,name,status,bytes,error}))
    }))
  }
  function valid(job,tab){
    if(!enabled()||!tab||tab.id!==job.tab||tab.space!==job.owner||tab.owner&&tab.owner!==job.owner||
      tab.session!==job.session||tab.view.webContents.isDestroyed()||tab.job?.running||
      new URL(address(tab.view.webContents.getURL())).origin!==job.origin)throw Error('请返回原会话和原站点标签页后重试')
  }
  async function run(job,tab,rows){
    job.running=true
    const controller=job.controller=new AbortController()
    let total=job.rows.reduce((sum,r)=>sum+(r.bytes||0),0)
    for(const row of rows){
      if(!jobs.has(job.id))return
      try{
        controller.signal.throwIfAborted()
        valid(job,tab)
        row.status='下载中';delete row.error
        policy.check(tab,'download',row.url,row.name)
        pending.set(row,{job,tab})
        let data
        try{data=await fetchFile(tab.session,row,AbortSignal.any([controller.signal,AbortSignal.timeout(60000)]),Math.min(max,4*max-total))}
        finally{pending.delete(row)}
        controller.signal.throwIfAborted()
        valid(job,tab)
        const saved=await store(job.dir,row.name,data,controller.signal)
        if(!jobs.has(job.id))return
        row.ref=files.register(job.owner,saved,'批量下载',job.id)
        if(!row.ref)throw Error('文件已保存，请从下载目录打开')
        row.name=path.basename(saved);row.bytes=data.length;total+=data.length
        row.digest=hash(data);row.status='已保存'
      }catch(e){row.status='失败';row.error=controller.signal.aborted?'已取消':e?.message?.startsWith('请')?e.message:'请检查下载权限、文件类型、大小或网络'}
    }
    job.running=false
    if(!jobs.has(job.id))return
    if(job.rows.some(r=>r.error))job.after='notice'
    notify(job.owner,job.id,job.after,job.rows.filter(r=>!r.error).length,job.rows.length)
  }
  function get(owner,id){
    const job=jobs.get(id)
    if(!owner||!job||job.owner!==owner)throw Error('当前会话中找不到下载任务')
    return job
  }
  function read(job,ids,limit){
    if(!Array.isArray(ids)||ids.length>16)throw Error('无效的文件选择')
    const rows=job.rows.filter(r=>ids.includes(r.id))
    if(!rows.length||rows.some(r=>r.status!=='已保存')||rows.length!==ids.length||rows.reduce((n,r)=>n+r.bytes,0)>limit)throw Error('选区无效或超过大小限制')
    return rows.map(r=>{
      const file=files.resolve(job.owner,r.ref,job.id)
      const data=fs.readFileSync(file.file)
      if(hash(data)!==r.digest)throw Error('下载文件已变化，请重新选择')
      return {name:r.name,data}
    })
  }
  function consume(owner,id,model){
    const j=get(owner,id)
    if(!enabled()||j.after!=='analyze'||j.running||j.delivered||!model||model!==j.model)throw Error('分析授权已失效或模型已更改')
    const items=read(j,j.rows.map(r=>r.id),64000)
    const decoder=new TextDecoder('utf-8',{fatal:true})
    const docs=items.map(({name,data})=>{
      if(data.includes(0))throw Error('不支持二进制内容')
      return {name,text:decoder.decode(data)}
    })
    j.delivered=true
    return JSON.stringify(docs)
  }
  async function ui(owner,tab,a,model){
    if(!owner||a.owner!==owner)throw Error('请返回原聊天或编程会话')
    if(a.op==='batch-list')return list(owner)
    if(a.op==='batch-start'){
      if(!tab||policy.data.saveAs)throw Error('请选择网页标签并使用固定下载目录')
      if([...jobs.values()].some(j=>j.owner===owner&&j.running))throw Error('当前会话有下载任务进行中')
      const origin=new URL(address(tab.view.webContents.getURL())).origin
      if(a.origin!==origin)throw Error('站点已变化，请重新核对清单')
      if(a.after==='analyze'&&(!model||model!==a.model))throw Error('模型已变化，请重新授权')
      const job={id:randomUUID(),tab:tab.id,session:tab.session,owner,origin,model,dir:directory(),after:a.after,
        time:Date.now(),rows:plan(origin,a.links,a.after)}
      valid(job,tab)
      jobs.set(job.id,job)
      void run(job,tab,job.rows)
      return job.id
    }
    const j=get(owner,a.job)
    if(a.op==='batch-cancel'){j.controller.abort();j.after='notice';return true}
    if(a.op==='batch-stop-auto'){j.after='notice';return true}
    if(j.running)throw Error('请等待批次结束')
    if(a.op==='batch-retry'){
      if([...jobs.values()].some(x=>x.owner===owner&&x.running))throw Error('当前会话有下载任务进行中')
      valid(j,tab)
      if(policy.data.saveAs||j.dir!==directory())throw Error('下载位置已变化，请重新确认清单')
      const rows=j.rows.filter(r=>r.error)
      if(!rows.length)throw Error('没有失败项')
      void run(j,tab,rows)
      return true
    }
    if(a.op==='batch-locate'){
      const row=j.rows.find(r=>r.id===a.row)
      return files.resolve(owner,row?.ref,j.id).file
    }
    if(a.op==='batch-zip'){
      const dest=await choose()
      if(!dest)return
      if(!/\.zip$/i.test(dest))throw Error('请选择 ZIP 文件名')
      const write=require('../save-file.cjs').destination(dest,{exclusive:true})
      const items=read(get(owner,j.id),a.ids,4*max)
      const entries=Object.fromEntries(items.map(({name,data},i)=>[(i+1)+'-'+name,data]))
      const zip=await new Promise((resolve,reject)=>require('fflate').zip(entries,{level:0},(e,v)=>e?reject(e):resolve(v)))
      await write(zip)
      return true
    }
    if(a.op==='batch-files')return read(j,a.ids,max)
    throw Error('未知下载操作')
  }
  function forget(owner){
    for(const [id,j] of jobs)if(!owner||owner===j.owner){j.controller.abort();jobs.delete(id)}
  }
  return {ui,consume,forget,requestingTab}
}
module.exports={batches,plan,store}
