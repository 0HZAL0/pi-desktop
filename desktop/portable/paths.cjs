const path=require('node:path'),fs=require('node:fs'),os=require('node:os')
const {createHash,randomUUID}=require('node:crypto')
const {replace}=require('./vault.cjs')
const hash=text=>createHash('sha256').update(text).digest('hex')
function inside(root,file){
  const rel=path.relative(root,file)
  return rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel)&&!rel.includes(':')
}
function ensure(dir){
  if(fs.lstatSync(dir,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('便携目录不能使用链接 · '+dir)
  fs.mkdirSync(dir,{recursive:true})
  return dir
}
function layout(base){
  const data=ensure(path.join(base,'Data'))
  const profile=ensure(path.join(data,'profile')),runtime=ensure(path.join(data,'runtime'))
  const root=ensure(path.join(base,'Workspace')),agent=ensure(path.join(data,'agent'))
  const host=hash(JSON.stringify([os.hostname(),os.userInfo().username,os.homedir()]))
  const identity=folder=>inside(root,folder)?'workspace:'+path.relative(root,folder).toLowerCase():folder
  const check=folder=>{
    if(!inside(root,folder))return
    for(let p=path.resolve(folder);;p=path.dirname(p)){
      if(fs.lstatSync(p,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('工作区项目不能通过链接指向其他目录')
      if(!path.relative(root,p))break
    }
  }
  return {base,data,profile,runtime,root,agent,host,identity,check}
}
function relocation(old,now){
  const moved=old.root!==now.root||old.host!==now.host
  const map=folder=>{
    if(!folder||!moved)return folder
    if(inside(old.root,folder)){
      const next=path.join(now.root,path.relative(old.root,folder))
      now.check(next)
      return next
    }
    const unlinked=path.join(old.profile,'unlinked')
    if(inside(unlinked,folder))return path.join(now.profile,'unlinked',path.relative(unlinked,folder))
    return path.join(now.profile,'unlinked',hash(folder))
  }
  const meta=(folder,prev)=>{
    if(!moved||inside(old.root,folder)||prev?.unlinked)return prev
    return {...prev,title:prev?.title||path.basename(folder),unlinked:folder}
  }
  return {map,meta,moved}
}
function restoreNotes(notes,old,now){
  const {map}=relocation(old,now)
  for(const note of notes){
    const match=/^project:([12]):(.+)$/s.exec(note.scope)
    if(match)note.scope='project:'+match[1]+':'+map(match[2])
  }
}
function restorePaths(payload,now){
  const {map,meta}=relocation(payload.portable||{root:payload.root,profile:path.dirname(payload.root)},now)
  for(const p of payload.projects){
    p.meta=meta(p.folder,p.meta)
    p.folder=map(p.folder)
  }
  for(const item of [...payload.chats,...payload.trash])item.folder=map(item.folder)
  payload.root=now.root
}

// Each rewritten log keeps its original until the new library index commits.
// An interrupted move can be retried even if Windows assigns a third drive.
function sessionFiles(profile){
  const base=ensure(path.join(profile,'sessions')),files=[]
  for(const id of fs.readdirSync(base)){
    if(!/^[a-f0-9-]{36}$/i.test(id))continue
    const dir=ensure(path.join(base,id))
    for(const name of fs.readdirSync(dir)){
      if(!/\.jsonl(\.usb-original)?$/.test(name))continue
      const file=path.join(dir,name)
      if(!fs.lstatSync(file).isFile())throw Error('会话文件无效 · '+file)
      files.push(file)
    }
  }
  return files
}
function recover(profile,library){
  const journal=path.join(profile,'relocating.json')
  if(!fs.existsSync(journal))return
  const committed=JSON.parse(fs.readFileSync(journal,'utf8')).id===library.portable?.id
  for(const file of sessionFiles(profile)){
    if(!file.endsWith('.usb-original'))continue
    if(committed)fs.unlinkSync(file)
    else fs.renameSync(file,file.slice(0,-'.usb-original'.length))
  }
  fs.unlinkSync(journal)
}
function rewrite(file,folders,old,now){
  const raw=fs.readFileSync(file),end=raw.indexOf(10)
  if(!raw.length)return
  const header=JSON.parse(raw.subarray(0,end<0?raw.length:end).toString('utf8'))
  if(header.type!=='session'||typeof header.cwd!=='string')throw Error('无法迁移会话头 · '+file)
  const target=folders.get(header.cwd)
  const parent=header.parentSession
  if(target)header.cwd=target
  if(parent&&inside(old.profile,parent))header.parentSession=path.join(now.profile,path.relative(old.profile,parent))
  if(!target&&parent===header.parentSession)return
  const stat=fs.statSync(file)
  const next=Buffer.concat([Buffer.from(JSON.stringify(header)),end<0?Buffer.from('\n'):raw.subarray(end)])
  // Flush a full new copy before touching the original, including on a full drive.
  replace(file+'.usb-new',next)
  fs.utimesSync(file+'.usb-new',stat.atime,stat.mtime)
  fs.renameSync(file,file+'.usb-original')
  fs.renameSync(file+'.usb-new',file)
}
function relocate(library,now,save){
  const old=library.portable
  recover(now.profile,library)
  if(old&&old.root===now.root&&old.host===now.host)return
  const id=randomUUID()
  const state={root:now.root,profile:now.profile,host:now.host,id}
  if(!old){
    library.portable=state
    save()
    return
  }
  const {map,meta}=relocation(old,now)
  const folders=new Map()
  const translate=folder=>{
    if(!folders.has(folder))folders.set(folder,map(folder))
    return folders.get(folder)
  }
  for(const group of library.projectsByMode){
    const metadata={}
    for(const f of group.folders){
      const next=meta(f,group.projectMeta[f])
      if(next)metadata[translate(f)]=next
    }
    group.projectMeta=metadata
    group.folders=group.folders.map(translate)
    group.lastFolder=translate(group.lastFolder)
  }
  if(library.lastWorkspace)library.lastWorkspace.folder=translate(library.lastWorkspace.folder)
  for(const item of library.trash||[]){
    if(item.kind==='project')item.projectMeta=meta(item.folder,item.projectMeta)
    item.folder=translate(item.folder)
  }
  for(const c of [...library.chats,...(library.trash||[]).flatMap(t=>t.chats)]){
    c.folder=translate(c.folder)
    delete c.sessionPermission
  }
  restoreNotes(library.notes||[],old,now)
  library.permissions={}
  delete library.documentSources
  for(const task of library.workflows||[])task.enabled=false
  const journal=path.join(now.profile,'relocating.json')
  const files=sessionFiles(now.profile)
  if(files.some(file=>file.endsWith('.usb-original')))throw Error('找到未完成迁移的会话副本，请检查备份')
  replace(journal,JSON.stringify({id}))
  for(const file of files)if(file.endsWith('.jsonl'))rewrite(file,folders,old,now)
  library.portable=state
  save()
  recover(now.profile,library)
  return '便携版位置或账户已变更。请重新确认项目权限、外部文件夹和定时任务。'
}
module.exports={layout,relocate,restorePaths,restoreNotes,ensure}
