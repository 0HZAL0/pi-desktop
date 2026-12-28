const fs=require('node:fs'),path=require('node:path')
const {randomUUID,createHash}=require('node:crypto')
const {diffLines}=require('diff')
const {sanitize}=require('./usage.cjs')
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const policies=['read','ask','review','edit','custom','full']
function customRules(input){
  const {directory='',files,commands}=input||{}
  if(!['deny','ask','allow'].includes(files)||!['deny','ask'].includes(commands)||
    typeof directory!=='string'||directory.length>512||directory&&directory.split(/[\\/]/).some(p=>!p||p!==p.trim()||/[. ]$|[:*?"<>|\x00-\x1f]/.test(p)))
    throw Error('请检查权限，子目录只能填写项目内的相对路径')
  return {directory,files,commands}
}
function routineEdit(root,file,event){
  if(event.name!=='edit'||!file||!inside(root,file)||!/[.](md|txt|rst)$/i.test(file))return false
  const relative=path.relative(root,file)
  if(relative.split(path.sep).some(s=>s.startsWith('.')||['node_modules','vendor'].includes(s.toLowerCase()))||
    /^(agents|claude|skill|instructions|requirements|security)\./i.test(path.basename(file)))return false
  const edits=event.input.edits??[event.input]
  if(!Array.isArray(edits)||!edits.length||edits.length>8||JSON.stringify(edits).length>4096)return false
  if(!edits.every(e=>typeof e?.oldText==='string'&&e.oldText.trim()&&typeof e.newText==='string'&&e.newText.trim()))return false
  try{return capture(file)!==null}catch{return false}
}
const projectId=(folder,identity)=>hash(identity?identity(folder):path.resolve(folder).toLowerCase())
function permissionFor(c,defaults,identity){
  const project=projectId(c.folder,identity),local=c.sessionPermission
  const item=local?(local.project===project?local:'ask'):defaults?.[project]
  const value=typeof item==='string'?item:local||item?.value==='custom'?item?.value:undefined
  if(value==='custom'){
    try{return {project,value,rules:customRules(item.rules)}}catch{return {project,value:'read'}}
  }
  return {project,value:policies.includes(value)?value:'ask'}
}
const locks=new Set()
const limit=2*1024*1024
function inside(root,file){
  const rel=path.relative(root,file)
  return rel&&!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel)&&!rel.includes(':')
}
function resolve(root,filename){
  const {resolveToCwd}=require('../node_modules/@earendil-works/pi-coding-agent/dist/core/tools/path-utils.js')
  const file=resolveToCwd(filename,root)
  if(!inside(root,file))throw Error('该文件位于项目目录外，无法创建项目检查点')
  for(let p=file;p!==root;p=path.dirname(p)){
    if(fs.lstatSync(p,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('不允许通过链接写入文件')
    if(path.dirname(p)===p)throw Error('无效的项目路径')
  }
  return file
}
function capture(file){
  const stat=fs.lstatSync(file,{throwIfNoEntry:false})
  if(!stat)return null
  if(!stat.isFile()||stat.nlink>1||stat.size>limit)throw Error('检查点仅支持 2 MB 以内的普通文件')
  const bytes=fs.readFileSync(file)
  if(bytes.includes(0)||!Buffer.from(bytes.toString('utf8')).equals(bytes))throw Error('检查点仅支持 UTF-8 文本')
  return bytes.toString('utf8')
}
function scan(root){
  // Commands may affect more than their cwd. Limit coverage explicitly to project text files.
  const out=new Map()
  let size=0,visited=0
  function walk(dir){
    for(const item of fs.readdirSync(dir,{withFileTypes:true})){
      if(++visited>1500||size>=12*1024*1024){out.partial=true;return}
      if(item.isSymbolicLink()||['.git','node_modules','dist','build','.venv','vendor','target'].includes(item.name))continue
      const file=path.join(dir,item.name)
      try{
        if(item.isDirectory())walk(file)
        else if(item.isFile()&&!item.name.startsWith('.env')){
          const text=capture(file)
          if(text!==null){size+=Buffer.byteLength(text);out.set(file,text)}
        }
      }catch{out.partial=true}
    }
  }
  walk(root)
  return out
}
function changes({data,library,save,send,storage,identity}){
  const dir=path.join(data,'checkpoints')
  fs.mkdirSync(dir,{recursive:true})
  const grants=new Set(),pending=new Map(),active=new Map()
  let turn,session,sessionPolicy,revision=0
  const key=c=>projectId(c.folder,identity)
  const policy=c=>permissionFor(c,library.permissions,identity).value
  function inheritPolicy(c){
    if(c.mode===2&&!c.sessionPermission){
      c.sessionPermission=permissionFor(c,library.permissions,identity)
      if(!c.title&&c.sessionPermission.value==='full'&&library.fullScope?.[key(c)])c.sessionPermission.crossDirectory=true
    }
  }
  function setPolicy(c,value,confirmed=false,input){
    const extra=value==='custom'?{rules:customRules(input)}:{}
    if(c.mode!==2||!policies.includes(value))throw Error('无效的项目权限')
    const project=key(c),defaults=library.permissions,previous=c.sessionPermission
    // Older versions saved only the directory preference. Freeze it for
    // existing chats (including deleted ones) before changing that default.
    const legacy=[...(library.chats||[]),...(library.trash||[]).flatMap(t=>t.chats)]
      .filter(other=>other!==c&&other.mode===2&&!other.sessionPermission&&key(other)===project)
    legacy.forEach(inheritPolicy)
    const scopes=library.fullScope
    const extended=value==='full'&&confirmed===true
    const oldTasks=library.workflows,epochs=library.fullEpoch
    if(!extended&&scopes?.[project]){
      library.fullEpoch={...epochs,[project]:randomUUID()}
      if(oldTasks)library.workflows=oldTasks.map(task=>task.enabled&&task.steps.some(step=>step.tools==='full'&&key(step)===project)?{...task,enabled:false}:task)
    }
    library.fullScope={...scopes,[project]:extended}
    c.sessionPermission={project,value,...extra,...(extended?{crossDirectory:true}:{})}
    library.permissions={...defaults,[project]:value==='custom'?{value,...extra}:value}
    try{save()}catch(e){
      library.permissions=defaults;library.fullScope=scopes;library.workflows=oldTasks;library.fullEpoch=epochs
      c.sessionPermission=previous
      for(const other of legacy)delete other.sessionPermission
      throw e
    }
    cancel()
    return value
  }
  function cancel(){
    revision++
    for(const resolve of pending.values())resolve('deny')
    pending.clear();grants.clear()
  }
  function filename(c,id){
    if(!/^[a-f0-9-]{36}$/.test(id))throw Error('无效的检查点')
    return path.join(dir,hash(c.id)+'-'+id+'.bin')
  }
  function write(c,item){
    if(!storage.isEncryptionAvailable())throw Error('无法安全保存检查点，已停止修改')
    const file=filename(c,item.id)
    fs.writeFileSync(file+'.tmp',storage.encryptString(JSON.stringify(item)))
    fs.renameSync(file+'.tmp',file)
  }
  function read(c,id){
    const item=JSON.parse(storage.decryptString(fs.readFileSync(filename(c,id))))
    if(item.project!==key(c)||item.chat!==c.id)throw Error('检查点与当前项目不匹配')
    return item
  }
  function stats(item){
    return {id:item.id,time:item.time,unfinished:!!item.inProgress,reviewed:item.reviewed,files:item.files.map(({name,before,after})=>({name,status:before===null?'新增':after===null?'删除':'修改'})),
      command:!!item.command,partial:!!item.partial,undo:item.undo}
  }
  function list(c){
    if(c?.mode!==2)return []
    const prefix=hash(c.id)+'-'
    return fs.readdirSync(dir).filter(name=>name.startsWith(prefix)&&name.endsWith('.bin')).flatMap(name=>{
      try{
        const item=read(c,name.slice(prefix.length,-4))
        return item.files.length||item.command||item.inProgress?[stats(item)]:[]
      }catch{return []}
    }).sort((a,b)=>b.time-a.time)
  }
  function begin(c){
    cancelPending()
    if(session!==c.id||sessionPolicy!==c.sessionPermission)grants.clear()
    session=c.id
    sessionPolicy=c.sessionPermission
    turn={id:randomUUID(),chat:c.id,project:key(c),time:Date.now(),files:[]}
  }
  function cancelPending(){
    for(const resolve of pending.values())resolve('deny')
    pending.clear()
  }
  function finish(id){
    const job=active.get(id)
    if(!job)return
    active.delete(id)
    const {c,before,lock,item}=job
    try{
      if(job.untracked)return
      const after=job.command?scan(c.folder):new Map([[job.file,capture(job.file)]])
      item.partial||=!!(after.partial||before.partial)
      for(const file of new Set([...before.keys(),...after.keys()])){
        const old=before.get(file)??null
        const next=after.get(file)??null
        if(old===next)continue
        if(job.command&&(!after.has(file)&&fs.existsSync(file)||!before.has(file)&&before.partial)){
          item.partial=true;continue
        }
        const name=path.relative(c.folder,file)
        const prior=item.files.find(f=>f.name===name)
        if(prior)prior.after=next
        else item.files.push({name,before:old,after:next})
      }
      item.files=item.files.filter(f=>f.before!==f.after)
      delete item.inProgress
      write(c,item)
      send({type:'changes',summary:stats(item)})
    }finally{locks.delete(lock)}
  }
  function end(){
    cancelPending()
    for(const id of active.keys())try{finish(id)}catch{send({type:'checkpoint-error'})}
    turn=null
  }
  async function authorize(c,e,manual=false,recheck=false,workflow=false){
    if(c?.mode!==2||!turn||turn.chat!==c.id)throw Error('会话没有写入权限')
    const level=policy(c),command=e.name==='bash'
    if(level==='read')throw Error('当前会话设为只读，已拒绝修改或命令')
    if(!command&&!['write','edit'].includes(e.name))throw Error('未知工具')
    const item=turn,rev=revision,root=c.folder
    const onceOnly=recheck||workflow||level==='review'||level==='custom'
    const extended=!workflow&&level==='full'&&c.sessionPermission?.crossDirectory===true&&!manual
    let file,untracked=false
    if(!command){
      if(typeof e.input?.path!=='string'||!e.input.path.trim())throw Error('无效的文件路径')
      try{file=resolve(root,e.input.path)}
      catch(error){if(!extended)throw error;untracked=true}
    }
    let automatic=level==='edit'&&!command||level==='review'&&routineEdit(root,file,e)
    if(level==='custom'){
      const {directory,files,commands}=permissionFor(c,library.permissions,identity).rules
      if(command&&commands==='deny')throw Error('自定义权限禁止运行命令')
      if(!command){
        if(files==='deny'||directory&&!inside(resolve(root,directory),file))throw Error('自定义权限禁止修改此路径')
        automatic=files==='allow'
      }
    }
    // Approval is tied to the displayed project and command, not the shell tool.
    const scope=command?'bash:'+hash(JSON.stringify([root,e.input])):JSON.stringify([root,e.name])
    if(!manual&&(workflow||recheck||level!=='full'&&!automatic&&(onceOnly||!grants.has(scope)))){
      const preview=command?e.input.command:e.name==='write'?e.input.content:JSON.stringify(e.input.edits??{oldText:e.input.oldText,newText:e.input.newText},null,2)
      const answer=await new Promise(resolve=>{
        pending.set(e.id,resolve)
        send({type:'approval',id:e.id,tool:e.name,folder:root,path:untracked?e.input.path:file,untracked,preview:sanitize(preview),recheck,workflow,onceOnly})
      })
      pending.delete(e.id)
      if(answer?.denied)throw Error(answer.denied)
      if(!['once','session'].includes(answer)||onceOnly&&answer!=='once'||rev!==revision||turn!==item||policy(c)!==level)throw Error('未授权执行')
      if(answer==='session'&&!onceOnly)grants.add(scope)
    }
    const lock=key(c)
    if(locks.has(lock))throw Error('该项目正在修改，请稍后再试')
    locks.add(lock)
    try{
      const withoutCheckpoint=()=>{
        active.set(e.id,{c,lock,item,untracked:true})
        send({type:'checkpoint-unavailable',tool:e.name})
        return true
      }
      if(untracked)return withoutCheckpoint()
      let before
      try{
        if(file)resolve(root,e.input.path)
        before=command?scan(root):new Map([[file,capture(file)]])
      }catch(error){if(!extended)throw error;return withoutCheckpoint()}
      for(const changed of item.files){
        const target=path.join(root,changed.name)
        if((command||target===file)&&capture(target)!==changed.after)throw Error('文件已有外部修改，请先检查')
      }
      item.command||=command
      // Persist the preimage before allowing Pi to enter the tool.
      item.inProgress=[...before].map(([f,text])=>[path.relative(root,f),text])
      try{write(c,item)}
      catch(error){
        delete item.inProgress
        if(!extended)throw error
        return withoutCheckpoint()
      }
      active.set(e.id,{c,lock,item,before,command,file})
      return true
    }catch(err){locks.delete(lock);throw err}
  }
  function review(c,id){
    if(turn||locks.has(key(c)))throw Error('请等操作完成后再核对')
    const item=read(c,id)
    if(!item.inProgress)throw Error('记录已更新，请重新打开')
    for(const [name,before] of item.inProgress){
      const after=capture(resolve(c.folder,path.join(c.folder,name)))
      const prior=item.files.find(f=>f.name===name)
      if(prior)prior.after=after
      else if(before!==after)item.files.push({name,before,after})
    }
    item.files=item.files.filter(f=>f.before!==f.after)
    item.reviewed=true
    item.partial=true
    delete item.inProgress
    write(c,item)
    return list(c)
  }
  function view(c,id,index){
    const f=read(c,id).files[index]
    if(!f)throw Error('未找到文件版本')
    const parts=diffLines(f.before??'',f.after??'',{timeout:200,maxEditLength:5000})
    return {name:f.name,parts:parts?.map(p=>({mode:p.added?'add':p.removed?'del':'same',text:p.value}))??
      [{mode:'del',text:f.before||''},{mode:'add',text:f.after||''}],before:f.before,after:f.after}
  }
  function revert(c,id,index){
    if(c.mode!==2||policy(c)==='read'||turn||locks.has(key(c)))throw Error('当前只读或项目忙，无法恢复')
    const item=read(c,id)
    if(item.inProgress)throw Error('请先核对未完成的操作')
    const selected=index==null?item.files:[item.files[index]]
    const paths=selected.map(f=>{
      const file=resolve(c.folder,path.join(c.folder,f.name))
      if(capture(file)!==f.after)throw Error('文件已有其他修改，已取消恢复 · '+f.name)
      return file
    })
    const inverse={id:randomUUID(),chat:c.id,project:key(c),time:Date.now(),undo:true,
      files:selected.map(f=>({name:f.name,before:f.after,after:f.before}))}
    write(c,inverse)
    for(const [i,file] of paths.entries()){
      const f=selected[i]
      if(capture(file)!==f.after)throw Error('文件已变更，停止恢复')
      if(f.before===null)fs.unlinkSync(file)
      else{
        fs.mkdirSync(path.dirname(file),{recursive:true})
        const tmp=file+'.pi-'+randomUUID()
        fs.writeFileSync(tmp,f.before,{flag:'wx'})
        try{
          if(capture(file)!==f.after)throw Error('出现并发变更，停止恢复')
          fs.renameSync(tmp,file)
        }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
      }
    }
    return list(c)
  }
  return {list,review,begin,end,authorize,finish,policy,inheritPolicy,setPolicy,cancel,view,revert,
    answer:({id,choice,feedback})=>pending.get(id)?.(choice==='deny'&&feedback?{denied:'用户拒绝执行。补充要求：'+String(feedback).slice(0,1000)}:typeof choice==='string'?choice:'deny'),
    file(c,id,index){return resolve(c.folder,path.join(c.folder,read(c,id).files[index].name))}}
}
module.exports={changes,permissionFor,resolve,capture,scan}
