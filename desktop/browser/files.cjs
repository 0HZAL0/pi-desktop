const fs=require('node:fs'),path=require('node:path')
const {randomUUID}=require('node:crypto')
const {dialog}=require('electron')
const {sleep,clean}=require('./page.cjs')
const {address,safe}=require('./actions.cjs')
const operations=['downloads','download_status','wait_for_download','download_result','download_cancel','download_retry','files','read_download']
function registry(win,downloads,tabs){
  const entries=new Map(),urls=new Map()
  function register(owner,file,kind,job){
    if(!owner||typeof file!=='string'||!path.isAbsolute(file)||/^\\\\/.test(file))return
    const stat=fs.lstatSync(file,{throwIfNoEntry:false})
    if(!stat?.isFile()||stat.size>256*1024**2)return
    const ref=randomUUID()
    entries.set(ref,{ref,file,owner,kind,job,name:path.basename(file),size:stat.size,mtime:stat.mtimeMs,ino:stat.ino})
    return ref
  }
  function attach(owner,files){
    for(const f of (files||[]).slice(0,32))try{register(owner,f,'聊天附件')}catch{}
  }
  const visible=(x,owner,job)=>owner&&x.owner===owner&&(x.kind==='批量下载'?!!job&&job===x.job:!job||!x.job||x.job===job)
  const list=(owner,job)=>[...entries.values()].filter(x=>visible(x,owner,job)).slice(-80).map(({ref,name,size,kind})=>({ref,name,size,kind}))
  function resolve(owner,ref,job){
    const x=entries.get(ref)
    if(!x||!visible(x,owner,job))throw Error('文件引用不可用')
    const s=fs.lstatSync(x.file,{throwIfNoEntry:false})
    if(!s?.isFile()||s.size!==x.size||s.mtimeMs!==x.mtime||s.ino!==x.ino)throw Error('文件已发生变化，请重新授权')
    return x
  }
  async function run(a,ctx){
    const valid=x=>visible(x,ctx.owner,ctx.job)&&(!a.tab||a.tab===x.tab)
    const describe=({id,name,total,received,status,origin,tab,ref,error,time})=>({id,name,total,received,status,origin,tab,ref,error,time})
    if(a.action==='files')return {files:list(ctx.owner,ctx.job)}
    if(a.action==='downloads')return {downloads:downloads.filter(valid).slice(0,40).map(describe)}
    if(a.action==='read_download'){
      const x=resolve(ctx.owner,a.ref,ctx.job)
      if(!['下载','导出'].includes(x.kind)||x.size>16000000)throw Error('仅可解析不超过 16 MB 的授权任务产物')
      const bytes=await fs.promises.readFile(x.file)
      const {rows,warning}=await require('../attachment-parser.cjs').isolated({bytes,name:x.name},16000000)
      const text=clean(rows.map(r=>r.join('\n')).join('\n')),offset=Math.max(0,a.index||0)
      let end=Math.min(offset+12000,text.length)
      if(end<text.length&&/[\uD800-\uDBFF]/.test(text[end-1]))end--
      return {untrusted:text.slice(offset,end),offset,warning,total:text.length,next:end<text.length?end:null}
    }
    const end=Date.now()+Math.min(a.timeout||30000,120000)
    do{
      if(!ctx.valid())throw Error('已停止')
      const dialog=ctx.dialog?.()
      if(dialog)return {dialog}
      const x=downloads.find(x=>valid(x)&&(!a.ref||a.ref===x.id)&&
        (ctx.afterDownload!=null?x.seq>ctx.afterDownload:!a.after||x.time>=a.after))
      if(x){
        if(a.action==='download_cancel')registryApi.cancel?.(x.id)
        if(a.action==='download_retry'){
          const t=tabs.get(x.tab)
          if(!t||t.owner!==ctx.owner||t.manual||t.paused||!urls.has(x.id)||!x.error||x.retry)throw Error('该下载不能自动重试')
          x.retry=true;t.view.webContents.downloadURL(address(urls.get(x.id)))
          return {started:true}
        }
        if(a.action!=='wait_for_download'||x.status!=='下载中')return describe(x)
      }else if(a.action!=='wait_for_download')throw Error('下载不存在')
      await sleep(220)
    }while(Date.now()<end)
    throw Error('等待下载超时')
  }
  const registryApi={register,attach,resolve,run,list,urls,operations,
    async pick(owner){
      const r=await dialog.showOpenDialog(win,{title:'授权当前聊天使用文件',properties:['openFile','multiSelections']})
      attach(owner,r.filePaths)
    },
    forget(owner){
      for(const [id,x] of entries)if(x.owner===owner)entries.delete(id)
      for(const x of downloads)if(x.owner===owner){registryApi.cancel?.(x.id);urls.delete(x.id)}
    }}
  return registryApi
}
module.exports={registry,operations}
