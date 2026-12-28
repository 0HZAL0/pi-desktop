const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {fork}=require('node:child_process')
const {parseCatalog,validId,validate,unpack,directory,compare}=require('./plugin-format.cjs')
const api=1
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'))
function write(file,value){
  const temp=file+'.'+crypto.randomUUID()+'.tmp'
  try{
    fs.writeFileSync(temp,JSON.stringify(value),{flag:'wx',flush:true})
    fs.renameSync(temp,file)
  }finally{fs.rmSync(temp,{force:true})}
}
function folder(parent,name){
  directory(parent)
  const dest=path.join(parent,name)
  if(!fs.existsSync(dest))fs.mkdirSync(dest)
  return directory(dest)
}
function removeOwned(root,child){
  if(path.dirname(child)!==root)throw Error('插件清理范围不符')
  if(!fs.existsSync(child))return
  directory(root)
  directory(child)
  fs.rmSync(child,{recursive:true,force:true,maxRetries:3,retryDelay:100})
}
function owned(dir,id){
  directory(dir)
  const file=path.join(dir,'.pi-owned')
  return fs.existsSync(file)&&fs.lstatSync(file).isFile()&&fs.readFileSync(file,'utf8')===id
}
async function handshake(dir,item,execPath,signal){
  signal.throwIfAborted()
  const env=Object.fromEntries(['SystemRoot','PATH','TEMP','TMP','ProgramFiles','ProgramFiles(x86)','LOCALAPPDATA','USERPROFILE','APPDATA']
    .filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
  const child=fork(path.join(dir,'worker.mjs'),[],{cwd:dir,execPath,execArgv:[],windowsHide:true,silent:true,env})
  child.stdout.resume()
  child.stderr.resume()
  const done=new Promise(resolve=>child.once('close',resolve))
  try{
    require('./cu/process-group.cjs')(child)
    await new Promise((resolve,reject)=>{
      const fail=()=>reject(Error('插件启动检查失败'))
      child.once('error',fail)
      child.once('exit',fail)
      child.once('message',({type,info})=>{
        if(type!=='hello'||['id','api','version','arch'].some(k=>item[k]!==info?.[k]))return fail()
        resolve()
      })
      const abort=AbortSignal.any([signal,AbortSignal.timeout(12000)])
      abort.addEventListener('abort',fail,{once:true})
      child.send({type:'hello'},error=>{if(error)fail()})
    })
  }finally{
    if(child.pid&&child.exitCode===null)child.kill()
    await done
  }
}
function createMarket({root,version,arch=process.arch,source,execPath=process.execPath,clearSettings=()=>{},
  request=fetch,notify=()=>{},active=()=>false,probe=handshake,approve=async()=>false}){
  const plugins=folder(root,'plugins'),cache=folder(root,'plugin-cache')
  const cached=path.join(cache,'market.json')
  const jobs=new Map(),issues=new Map()
  let envelope,catalog,error,checking
  function verify(meta){
    for(const key of source?.keys||[]){
      try{return parseCatalog(meta,key)}catch{}
    }
    throw Error('无法验证插件目录签名')
  }
  try{if(fs.existsSync(cached)){envelope=read(cached);catalog=verify(envelope)}}catch{error='缓存目录未通过校验'}
  const stateFile=id=>path.join(plugins,id,'state.json')
  const busy=id=>jobs.has(id)||active(id)
  const compatible=item=>item.arch===arch&&item.api===api&&compare(version,item.minApp)>=0&&compare(version,item.maxApp)<=0
  const expired=()=>!catalog||Date.now()>catalog.expires
  function resolve(id,ticket){
    if(!ticket)return
    const item=verify(ticket).items.find(p=>p.id===id)
    if(!item)throw Error('已安装版本没有可信记录')
    return item
  }
  function record(id){
    if(!validId(id))throw Error('插件标识无效')
    const dest=path.join(plugins,id)
    if(!fs.existsSync(dest))return {}
    directory(dest)
    if(!fs.existsSync(stateFile(id)))return {}
    const state=read(stateFile(id))
    const current=resolve(id,state.current),previous=resolve(id,state.previous)
    return {state,current,previous}
  }
  function trust(ticket){
    if(!ticket||source?.local||!source?.url?.startsWith('https://'))return null
    for(const key of source.keys||[]){
      try{
        parseCatalog(ticket,key)
        const publicKey=key.type==='public'?key:crypto.createPublicKey(key)
        return crypto.createHash('sha256').update(source.url).update('\0').update(publicKey.export({type:'spki',format:'der'})).digest('hex')
      }catch{}
    }
    return null
  }
  function automatic(state,current,item,ticket){
    return !!(state?.autoSource&&!state.locked&&current&&item&&
      state.autoSource===trust(state.current)&&state.autoSource===trust(ticket)&&
      item.publisher===current.publisher&&item.name===current.name&&item.api===current.api&&
      item.permissions.every(p=>current.permissions.includes(p))&&
      !Object.keys(item).some(k=>!['id','version','name','description','publisher','changes','permissions','size','file','api','arch','minApp','maxApp','sha256','indexHash'].includes(k)))
  }
  function snapshot(){
    const ids=new Set(catalog?.items.map(p=>p.id))
    for(const name of fs.readdirSync(plugins))if(validId(name)&&fs.existsSync(stateFile(name)))ids.add(name)
    const items=[]
    for(const id of ids){
      const available=catalog?.items.find(p=>p.id===id)
      let saved={}
      try{saved=record(id)}catch{issues.set(id,'安装记录校验失败，请卸载后重装')}
      const {state,current,previous}=saved
      const item=available||current
      if(!item&&!issues.has(id))continue
      const update=!!(available&&current&&compare(available.version,current.version)>0)
      const candidate=update||!current?available:current
      const progress=jobs.get(id)?.progress
      const approved=!!state?.autoSource&&state.autoSource===trust(state.current)
      items.push({id,locked:state?.locked===true,auto:approved,canAuto:!!trust(state?.current),
        needsReview:update&&approved&&!automatic(state,current,available,envelope),name:item?.name||id,publisher:item?.publisher,description:item?.description,
        changes:item?.changes,permissions:candidate?.permissions||[],version:current?.version,
        available:available?.version,size:candidate?.size,installed:!!state||fs.existsSync(stateFile(id)),
        previous:previous?.version,enabled:!!(state?.enabled&&current&&compatible(current)),update,
        compatible:!!(current||candidate)&&compatible(current||candidate),canInstall:!!(available&&compatible(available)&&!expired()),
        active:active(id),issue:issues.get(id),progress,arch:item?.arch})
    }
    return {items,error,checking:!!checking,expired:expired(),published:catalog?.published,
      source:source?.label||'正式目录尚未配置'}
  }
  const changed=()=>notify({type:'plugin-state',state:snapshot()})
  async function bytes(name,max,signal,progress){
    let stream
    if(source?.local){
      stream=fs.createReadStream(path.join(source.local,name),{signal})
    }else{
      if(!source?.url)throw Error('正式目录尚未配置')
      const base=new URL(source.url)
      if(base.username||base.password||base.search||base.hash||!base.pathname.endsWith('/')||
        base.protocol!=='https:'&&!(source.loopback&&base.hostname==='127.0.0.1'&&base.protocol==='http:'))
        throw Error('插件来源无效')
      const response=await request(new URL(name,base).href,{signal,redirect:'error',credentials:'omit',cache:'no-store'})
      if(!response.ok||!response.body)throw Error('下载失败，HTTP '+response.status)
      if(Number(response.headers.get('content-length'))>max){await response.body.cancel();throw Error('下载过大')}
      stream=response.body
    }
    let total=0
    const chunks=[]
    for await(const chunk of stream){
      signal.throwIfAborted()
      total+=chunk.length
      if(total>max)throw Error('插件下载大小超限')
      chunks.push(chunk)
      progress?.(total)
    }
    return Buffer.concat(chunks,total)
  }
  async function refresh(){
    if(checking)return checking
    checking=(async()=>{
      try{
        const body=await bytes('market.json',512000,AbortSignal.timeout(15000))
        if(source.local&&source.readKeys)source.keys=source.readKeys()
        const signed=JSON.parse(body.toString('utf8')),next=verify(signed)
        if(catalog&&next.published<catalog.published)throw Error('清单早于本机缓存')
        if(next.expires<=Date.now())throw Error('插件目录已过期')
        write(cached,signed)
        envelope=signed
        catalog=next
        error=undefined
      }catch(e){
        error=source?.local&&e.code==='ENOENT'?'本机开发目录尚未生成，请在项目中运行 npm.cmd run plugins:dev。':
          !source?.url&&!source?.local?'正式目录尚未配置':
          e.message.startsWith('下载失败')?e.message:'目录不可用或校验失败，保留上次记录'
      }
      if(!error){
        for(const item of snapshot().items){
          if(!item.enabled||!item.update||!item.auto||item.needsReview||item.active||!item.canInstall||busy(item.id))continue
          try{
            await act(item.id,'install',async({item:next})=>{
              const {state,current}=record(item.id)
              return state?.enabled&&!active(item.id)&&!error&&automatic(state,current,next,envelope)
            })
          }catch{} // act records per-plugin failures; keep checking the remaining plugins.
        }
      }
    })().finally(()=>{checking=undefined;changed()}).then(()=>snapshot())
    changed()
    return checking
  }
  function enabled(id){
    try{
      const {current,state}=record(id)
      return !!(current&&state?.enabled&&compatible(current))
    }catch{return false}
  }
  async function open(id){
    if(!enabled(id))throw Error('请先安装并启用插件')
    const pinned=active(id)
    const {current}=record(id)
    const dir=path.join(plugins,id,current.version)
    try{await validate(dir,current)}
    catch{throw Error('插件文件校验失败，请回退或重新安装')}
    // An active task pins its validated directory. sweep() leaves it in
    // place even if an update completes while validate() is still running.
    if(!enabled(id)||(!(pinned&&active(id))&&record(id).current.version!==current.version))throw Error('插件状态已改变')
    return dir
  }
  function sweep(id){
    if(active(id)||jobs.has(id))return
    const dir=path.join(plugins,id)
    if(!fs.existsSync(dir))return
    if(!owned(dir,id))return
    const {current,previous}=record(id)
    for(const v of fs.readdirSync(dir)){
      if([current?.version,previous?.version].includes(v))continue
      if(/^\.staging-[A-Za-z0-9]{6}$/.test(v)||/^\d+\.\d+\.\d+$/.test(v)&&
         fs.existsSync(path.join(dir,v,'.pi-index')))removeOwned(dir,path.join(dir,v))
    }
  }
  for(const id of fs.readdirSync(plugins)){
    try{
      if(validId(id))sweep(id)
      else if(/^\.removed-[a-f0-9-]{36}$/.test(id)){
        const tomb=directory(path.join(plugins,id))
        const marker=path.join(tomb,'.pi-owned')
        if(fs.lstatSync(marker).isFile()&&validId(fs.readFileSync(marker,'utf8')))removeOwned(plugins,tomb)
      }
    }catch{issues.set(id,'旧版本暂未清理，请关闭占用后重试')}
  }
  async function act(id,op,confirm=approve){
    if(!validId(id))throw Error('插件标识无效')
    if(op==='cancel'){jobs.get(id)?.controller.abort();return snapshot()}
    if(jobs.has(id))throw Error('该插件正忙')
    if(!['install','enable','disable','rollback','uninstall','lock','unlock','auto','manual'].includes(op))throw Error('未知插件操作')
    if(!fs.existsSync(stateFile(id))&&(op!=='install'||!catalog?.items.some(p=>p.id===id)))
      throw Error('插件未安装或目录中不存在')
    if(active(id)&&op!=='install')throw Error('请先停止运行中的任务')
    const job={controller:new AbortController()}
    jobs.set(id,job)
    const signal=AbortSignal.any([job.controller.signal,AbortSignal.timeout(120000)])
    let stage
    const progress=(phase,percent)=>{
      if(job.progress?.phase===phase&&job.progress?.percent===percent)return
      job.progress={phase,percent}
      notify({type:'plugin-progress',id,progress:job.progress})
    }
    issues.delete(id)
    try{
      const dest=folder(plugins,id)
      const marker=path.join(dest,'.pi-owned')
      if(!fs.existsSync(marker)){
        if(fs.readdirSync(dest).length||op!=='install')throw Error('该目录不属于插件管理器')
        fs.writeFileSync(marker,id,{flag:'wx'})
      }
      if(!owned(dest,id))throw Error('插件目录标记异常')
      if(op==='uninstall'){
        if(!fs.existsSync(stateFile(id)))throw Error('插件未安装')
        const answer=await confirm({op,id,name:id,signal})
        if(!answer||signal.aborted)return
        if(active(id))throw Error('任务正在运行')
        if(answer==='clear'){
          const data=folder(root,'plugin-data')
          const location=path.join(data,id)
          if(fs.existsSync(location)){
            directory(location)
            if(!owned(location,id))throw Error('无法确认插件资料归属')
            removeOwned(data,location)
          }
          // Host preferences can exist without a plugin-data directory.
          // Persist their removal before committing the uninstall.
          clearSettings(id)
        }
        const tomb=path.join(plugins,'.removed-'+crypto.randomUUID())
        fs.renameSync(dest,tomb)
        removeOwned(plugins,tomb)
        return
      }
      const {state,current,previous}=record(id)
      if(state?.locked&&['install','rollback','auto'].includes(op))throw Error('请先解除版本锁定')
      if(['lock','unlock','auto','manual'].includes(op)){
        if(!current)throw Error('插件未安装')
        const next={...state}
        if(op==='auto'){
          const stamp=trust(state.current)
          if(!stamp)throw Error('仅正式 HTTPS 签名来源可开启自动更新')
          if(!await confirm({op,id,item:current,name:current.name,signal}))return
          signal.throwIfAborted()
          next.autoSource=stamp
        }else{
          if(op==='lock'||op==='unlock')next.locked=op==='lock'
          delete next.autoSource
        }
        write(stateFile(id),next)
        return
      }
      if(op==='install'){
        const ticket=envelope,item=catalog?.items.find(p=>p.id===id)
        if(!item||expired()||!compatible(item))throw Error('请先取得兼容且未过期的插件目录')
        if(current&&compare(item.version,current.version)<=0)throw Error('没有更高版本')
        if(!await confirm({op,id,item,name:item.name,signal}))return
        signal.throwIfAborted()
        function checkTicket(){
          signal.throwIfAborted()
          if(ticket.payload!==envelope?.payload||ticket.signature!==envelope?.signature||expired())throw Error('目录已变化，请重试')
        }
        checkTicket()
        progress('下载中',0)
        const buf=await bytes(item.file,item.size,signal,n=>progress('下载中',Math.floor(85*n/item.size)))
        signal.throwIfAborted()
        progress('校验中',87)
        stage=fs.mkdtempSync(path.join(dest,'.staging-'))
        await unpack(buf,item,stage,signal)
        await validate(stage,item)
        signal.throwIfAborted()
        progress('检查启动',96)
        checkTicket()
        await probe(stage,item,execPath,signal)
        signal.throwIfAborted()
        if(ticket.payload!==envelope?.payload||expired())throw Error('目录已变化，请重试')
        const final=path.join(dest,item.version)
        if(fs.existsSync(final)){
          await validate(final,item)
        }else{
          // Windows can briefly retain native module handles after the probe exits.
          for(let retry=0;;retry++){
            signal.throwIfAborted()
            if(ticket.payload!==envelope?.payload||expired())throw Error('目录已变化，请重试')
            try{fs.renameSync(stage,final);break}
            catch(e){
              if(retry>=5||!['EBUSY','EPERM','EACCES'].includes(e.code)||fs.existsSync(final))throw e
              await require('node:timers/promises').setTimeout(60*(retry+1),null,{signal})
            }
          }
          stage=undefined
        }
        checkTicket()
        write(stateFile(id),{current:ticket,previous:state?.current,enabled:!!state?.enabled,
          ...(automatic(state,current,item,ticket)?{autoSource:state.autoSource}:{})})
      }else{
        if(!current)throw Error('插件未安装')
        if(op==='rollback'){
          if(!previous||!compatible(previous))throw Error('没有兼容的上一版本')
          if(!await confirm({op,id,item:previous,name:current.name,signal}))return
          const prior=path.join(dest,previous.version)
          await validate(prior,previous)
          await probe(prior,previous,execPath,signal)
          signal.throwIfAborted()
          if(active(id))throw Error('任务正在运行')
          write(stateFile(id),{current:state.previous,previous:state.current,enabled:state.enabled})
        }else{
          if(op==='enable'){
            if(!compatible(current))throw Error('当前版本不兼容')
            await validate(path.join(dest,current.version),current)
          }
          signal.throwIfAborted()
          if(active(id))throw Error('任务正在运行')
          write(stateFile(id),{...state,enabled:op==='enable'})
        }
      }
    }catch(e){
      if(!job.controller.signal.aborted){
        const message=e.code?'操作失败，请检查网络、磁盘空间和文件占用':e.message.slice(0,150)
        issues.set(id,message)
        throw Error(message)
      }
    }finally{
      if(stage)try{removeOwned(path.dirname(stage),stage)}catch{issues.set(id,'临时文件被占用，重启后清理')}
      jobs.delete(id)
      try{sweep(id)}catch{issues.set(id,'旧版本暂未清理，请关闭占用后重试')}
      changed()
    }
  }
  function dataRoot(id){
    if(!enabled(id))throw Error('插件不可用')
    const dest=folder(folder(root,'plugin-data'),id)
    if(!fs.readdirSync(dest).length)fs.writeFileSync(path.join(dest,'.pi-owned'),id,{flag:'wx'})
    if(!owned(dest,id))throw Error('插件资料目录归属异常')
    return dest
  }
  return {snapshot,refresh,act,enabled,open,changed,busy,sweep,dataRoot,
    stop:()=>{for(const {controller} of jobs.values())controller.abort()},
    working:()=>!!checking||jobs.size>0}
}
module.exports={createMarket,handshake}
