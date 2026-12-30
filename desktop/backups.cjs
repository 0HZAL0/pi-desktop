const fs=require('node:fs'),path=require('node:path')
const {randomUUID,randomBytes}=require('node:crypto')
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads')
const format=require('./backup-format.cjs')
const config=require('./backup-settings.cjs'),chat=require('./backup-chats.cjs')
const all={scope:'all',modes:[0,1,2],archived:true,trash:true,attachments:true}
const extensions={config:['piconfig'],chat:['pichat','html','md','txt','json','pdf','zip']}
if(!isMainThread){
  const {op,args}=workerData
  Promise.resolve().then(()=>format[op](...args.map(a=>a instanceof Uint8Array?Buffer.from(a):a)))
    .then(value=>parentPort.postMessage({value}),error=>parentPort.postMessage({error:error.message}))
}
function runWorker(job,op,...args){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(__filename,{workerData:{op,args}})
    job.worker=worker
    worker.once('message',({value,error})=>error?reject(Error(error)):resolve(value))
    worker.once('error',reject)
    worker.once('exit',()=>{if(job.worker===worker)job.worker=null;reject(Error(job.cancel?'操作已取消':'处理备份失败'))})
  })
}
function createBackups(ctx){
  const {data,storage,version,library,root}=ctx
  const dir=path.join(data,'restore-points')
  const previews=new WeakMap()
  let current
  const points=kind=>!fs.existsSync(dir)?[]:fs.readdirSync(dir).filter(f=>new RegExp('^'+kind+'-[0-9]{13}-[a-f0-9-]{36}[.]point$').test(f)).sort().reverse()
  function pointFile(kind,id){
    if(!points(kind).includes(id))throw Error('找不到恢复点')
    return path.join(dir,id)
  }
  async function checkpoint(job,kind,ui,progress,templates){
    const payload=kind==='config'?await config.snapshot(ctx,{includeProviders:true,includeKeys:true,includeAssistants:true,restore:true,ui,templates}):await chat.snapshot(ctx,{...all,recovery:true},progress)
    if(ctx.portable&&kind==='chat')payload.portable=ctx.library.portable
    const password=randomBytes(32).toString('hex')
    const key=await storage.encryptStringAsync(password)
    const bytes=await runWorker(job,'pack',kind,payload,password,version)
    const length=Buffer.alloc(4)
    length.writeUInt32LE(key.length)
    fs.mkdirSync(dir,{recursive:true})
    const target=path.join(dir,kind+'-'+Date.now()+'-'+randomUUID()+'.point')
    fs.writeFileSync(target,Buffer.concat([length,key,bytes]),{flag:'wx',mode:0o600})
    for(const old of points(kind).slice(5))fs.unlinkSync(path.join(dir,old))
  }
  function cancel(win){
    if(current?.win===win){current.cancel=true;current.worker?.terminate()}
  }
  async function handle(win,opts){
    const {kind,op}=opts
    if(!Object.hasOwn(extensions,kind))throw Error('未知备份类型')
    const module=kind==='config'?config:chat
    if(op==='cancel'){cancel(win);return}
    if(op==='discard'){previews.delete(win);return}
    if(op==='list')return {points:points(kind).map(id=>({id,date:Number(id.split('-')[1])})),
      ...(kind==='chat'?chat.inventory(library,root):{projects:chat.inventory(library,root).projects})}
    if(current)throw Error('已有备份任务，请稍后再试')
    if(op==='delete'){fs.unlinkSync(pointFile(kind,opts.point));return}
    if(ctx.busy())throw Error('请等待对话完成后再操作')
    const job=current={win}
    let stage=''
    const tick=async(i=0,n=0)=>{
      if(job.cancel||win.isDestroyed())throw Error('操作已取消')
      ctx.progress(win,{stage,i,n})
      if(i%4===0)await new Promise(resolve=>setImmediate(resolve))
      if(job.cancel||win.isDestroyed())throw Error('操作已取消')
    }
    const step=message=>{stage=message;return tick()}
    try{
      if(op==='bundle'){
        if(kind!=='config'||typeof opts.password!=='string'||opts.password.length<8)throw Error('请设置至少 8 位备份密码')
        const dest=await ctx.pick(win,'destination')
        if(!dest)return
        const {selectedDirectory,stageFile}=require('./save-file.cjs')
        return await selectedDirectory(dest).run(async(real,verify)=>{
          const folder=path.join(real,'Pi-Migration-'+Date.now()+'-'+randomUUID().slice(0,8))
          const temp=folder+'.tmp'
          await fs.promises.mkdir(temp)
          const staging=selectedDirectory(temp),written=[]
          if(staging.real!==temp)throw Error('迁移临时目录已改变，请重新选择保存位置')
          try{
            await staging.run(async(_,checkStage)=>{
              await step('整理配置与工作资料')
              const settings=await config.snapshot(ctx,{ui:opts.ui,templates:opts.templates,includeProviders:true,includeKeys:!!opts.includeKeys,includeAssistants:true,includeWork:true})
              const write=async(type,payload,name)=>{
                const bytes=await runWorker(job,'pack',type,payload,opts.password,version)
                verify()
                checkStage()
                written.push(await stageFile(path.join(temp,name),bytes))
              }
              await write('config',settings,'Pi.piconfig')
              await step('整理聊天、附件与收藏')
              const chats=await chat.snapshot(ctx,{...all,format:'pichat',password:opts.password,reading:opts.reading},tick)
              await write('chat',chats,'Pi.pichat')
              await tick()
            })
            staging.verify()
            verify()
            for(const item of written)item.verify()
            await fs.promises.rename(temp,folder)
            return {file:path.join(dest,path.basename(folder))}
          }catch(error){
            staging.verify()
            for(const item of written)await item.discard()
            if(!fs.readdirSync(temp).length)await fs.promises.rmdir(temp)
            throw error
          }
        })
      }
      if(op==='readPreview'&&kind==='chat'){
        if(!extensions.chat.slice(1).includes(opts.format)||!opts.modes?.length)throw Error('请选择阅读格式和模式')
        const payload=await chat.snapshot(ctx,{...opts,recovery:false},tick)
        return await runWorker(job,'reading',payload,opts,true)
      }
      if(op==='export'){
        const ext=opts.format
        if(opts.migration&&(kind!=='config'||ext!=='piconfig'||typeof opts.password!=='string'||opts.password.length<8))
          throw Error('迁移包必须使用至少 8 位密码加密')
        if(!extensions[kind].includes(ext))throw Error('导出格式无效')
        if(kind==='chat'&&!opts.modes?.length)throw Error('请选择对话模式')
        const now=new Date()
        const stamp=new Date(now-now.getTimezoneOffset()*60000).toISOString().replace(/[-:]/g,'').replace('T','-').slice(0,15)
        const name='Pi-'+(opts.migration?'Migration':kind==='chat'?'Chat':'Config')+'-'+stamp
        const file=await ctx.pick(win,'save',name+'.'+ext)
        if(!file)return
        const write=require('./save-file.cjs').destination(file)
        await step('整理数据')
        const reading=kind==='chat'&&ext!=='pichat'
        const payload=await module.snapshot(ctx,{...opts,recovery:false},tick)
        if(opts.migration){
          const modes=[...new Set(opts.modes||all.modes)]
          if(!modes.length||!modes.every(i=>all.modes.includes(i)))throw Error('请选择迁移模式')
          payload.migrationModes=modes
          payload.settings=config.scopedSettings(payload.settings,modes)
          if(opts.projects&&(!Array.isArray(opts.projects)||!opts.projects.length||opts.projects.some(k=>!modes.includes(JSON.parse(k)[0]))))throw Error('请至少选择一个会话范围')
          if(payload.work)payload.work=require('./backup-work.cjs').select(payload.work,opts.workParts,opts.projects,modes)
          await step('整理选定会话与附件')
          payload.migration=await chat.snapshot(ctx,{...all,modes,scope:opts.projects?.length?'projects':'all',projects:opts.projects,
            archived:opts.archived!==false,trash:!!opts.trash,attachments:opts.attachments!==false,format:'pichat',password:opts.password,reading:opts.reading},tick)
        }
        if(kind==='chat'&&!payload.chats.length&&!payload.projects.some(p=>p.folder!==root))throw Error('没有可导出的项目或会话')
        await step('生成文件')
        let bytes=reading?await runWorker(job,'reading',payload,opts,false):await runWorker(job,'pack',kind,payload,opts.password||'',version)
        if(ext==='pdf'){await step('排版 PDF');bytes=await require('./reading-export.cjs').pdf(bytes)}
        await step('写入备份')
        await write(bytes,tick)
        return {file,count:payload.chats?.length}
      }
      if(op==='preview'){
        previews.delete(win)
        const file=opts.bytes?null:await ctx.pick(win,extensions[kind][0])
        if(!file&&!opts.bytes)return
        await step('校验备份')
        const bytes=opts.bytes?Buffer.from(opts.bytes):await fs.promises.readFile(file)
        if(bytes.length>format.limit+1048576)throw Error('备份文件过大')
        if(bytes[5]===1&&!opts.password){
          previews.set(win,{bytes,kind})
          return {locked:true}
        }
        return await preview(bytes)
      }
      if(op==='unlock'){
        const pending=previews.get(win)
        if(!pending?.bytes||pending.kind!==kind)throw Error('请重新选择文件')
        return await preview(pending.bytes)
      }
      async function preview(bytes){
        await step('解析备份')
        const {payload,version,date}=await runWorker(job,'unpack',bytes,kind,opts.password||'')
        const summary=kind==='config'?config.preview(payload):chat.preview(ctx,payload)
        if(kind==='config'&&payload.migration){
          if(bytes[5]!==1)throw Error('迁移包必须加密')
          summary.migration=chat.preview(ctx,payload.migration)
          const existing=new Map([...library.chats,...(library.trash||[]).flatMap(t=>t.chats)].map(c=>[c.id,c.title]))
          summary.migration.groups=payload.migration.projects.map(p=>({key:chat.projectKey(p.mode,p.folder),mode:p.mode,name:p.name||p.folder}))
          summary.migration.conflicts=payload.migration.chats.filter(c=>existing.has(c.id)).map(c=>({id:c.id,title:c.title,local:existing.get(c.id)}))
        }
        await tick()
        const token=randomUUID()
        previews.set(win,{payload,kind,token})
        return {...summary,token,version,date}
      }
      const restore=op==='restore'
      let payload
      if(restore){
        await step('读取恢复点')
        const file=await fs.promises.readFile(pointFile(kind,opts.point))
        const end=4+file.readUInt32LE()
        const key=(await storage.decryptStringAsync(file.subarray(4,end))).result
        payload=(await runWorker(job,'unpack',file.subarray(end),kind,key)).payload
        if(kind==='chat')ctx.portable?.restorePaths(payload)
      }else{
        const pending=previews.get(win)
        if(op!=='apply'||!pending?.payload||pending.kind!==kind||pending.token!==opts.token)throw Error('请重新预览备份')
        payload=pending.payload
      }
      await step('检查冲突')
      if(!restore&&kind==='config'&&payload.migration){
        const migration=chat.selection(payload.migration,opts.projects)
        payload={...payload,migration,work:require('./backup-work.cjs').select(payload.work,opts.workParts,opts.projects,payload.migrationModes)}
      }
      const overwrite=restore||opts.policy==='overwrite'
      if(!restore&&!(kind==='config'?['merge','overwrite']:['skip','copy','overwrite']).includes(opts.policy))throw Error('请选择导入方式')
      if(!restore&&kind==='config'&&opts.includeChats){
        if(!payload.migration||!['skip','copy','overwrite'].includes(opts.chatPolicy))throw Error('请选择重复会话处理方式')
        const hasConfig=opts.includeSettings||opts.includeProviders||opts.includeKeys||opts.includeAssistants||opts.includeWork
        await step('创建迁移前恢复点')
        await checkpoint(job,'chat',opts.ui,tick)
        if(hasConfig)await checkpoint(job,'config',opts.ui,tick,opts.templates)
        await step('迁移会话与配置')
        let result={imported:0,skipped:0,secrets:0}
        const finish=hasConfig?async (mapping,mapScope,removed)=>{
          const source={...payload}
          if(opts.includeWork&&payload.work){
            source.work=structuredClone(payload.work)
            for(const n of source.work.notes)n.scope=mapScope(n.scope)
            for(const b of source.work.knowledgeBases||[])b.links=b.links.map(mapScope)
            for(const n of source.work.notes){
              for(const row of [n,...(n.revisions||[])])
                if(row.origin&&mapping.has(row.origin.chat))row.origin.chat=mapping.get(row.origin.chat)
              if(n.removedWith)n.removedWith=removed.get(JSON.stringify([n.removedWith,n.origin?.chat]))
            }
          }
          const commit=await config.prepare(ctx,source,{...opts,restore:false,overwrite},new Set(mapping.values()))
          if(job.cancel||win.isDestroyed())throw Error('操作已取消')
          result=commit()
        }:null
        const chats=await chat.apply(ctx,payload.migration,opts.chatPolicy,tick,false,finish,opts.chatChoices)
        previews.delete(win)
        ctx.changed(kind,result.ui)
        return {...result,chats:chats.imported,reading:chats.reading,skipped:result.skipped+chats.skipped}
      }
      const commit=kind==='config'?await config.prepare(ctx,payload,{...opts,restore,overwrite,...(restore?{includeSettings:true,includeProviders:true,includeKeys:true,includeAssistants:!!payload.assistants}:{})}):null
      if(overwrite){
        await step('创建本地恢复点')
        await checkpoint(job,kind,opts.ui,tick,opts.templates)
      }
      await step('正在写入')
      const result=commit?commit():await chat.apply(ctx,payload,restore?'overwrite':opts.policy,tick,restore)
      previews.delete(win)
      ctx.changed(kind,result.ui)
      return result
    }finally{current=null}
  }
  return {handle,cancel,locked:()=>!!current}
}
module.exports={createBackups}
