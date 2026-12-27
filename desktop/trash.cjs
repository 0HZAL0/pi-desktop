const fs=require('node:fs')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const {replaceGroup}=require('./projects.cjs')
const day=86400000
const periods=[0,1,7,30]

// Moving an item only changes the index. Session files retain their original
// UUID directories so that restoring a project also restores its full history.
module.exports=function createTrash({library,root,data,save,removed=()=>{}}){
  library.trash??=[]
  if(!periods.includes(library.retention))library.retention=0
  function commit(changes){
    const previous={...library}
    Object.assign(library,changes)
    try{save()}catch(error){Object.assign(library,previous);throw error}
  }
  function remove({kind,key,expected,keepHistory=false},mode=0){
    const group=library.projectsByMode[mode]
    const project=kind==='project'
    if(project){
      if(key===root||!group.folders.includes(key))throw Error('无法删除该工作区')
    }else if(kind!=='chat')throw Error('未知类型')
    const chats=library.chats.filter(c=>(c.mode??0)===mode&&(project?c.folder===key:c.id===key))
    if(project&&expected){
      const ids=new Set(expected.ids)
      if(expected.mode!==mode||ids.size!==chats.length||chats.some(c=>!ids.has(c.id))||
        expected.archived!==chats.filter(c=>c.archivedAt).length)
        throw Error('项目会话已变化，请刷新后重新确认')
    }
    if(!project&&!chats.length)throw Error('会话不存在')
    const folder=project?key:chats[0].folder
    if(project&&keepHistory){
      if(!expected||!mode||group.projectMeta[folder]?.unlinked)throw Error('请刷新项目列表后再试')
      if((library.workflows||[]).some(task=>task.steps?.some(step=>step.mode===mode&&step.folder===folder)))
        throw Error('请先处理关联此项目的工作流')
      const meta={...group.projectMeta[folder],unlinked:folder,removedAt:Date.now(),folded:true}
      delete meta.pinnedAt
      const changes={projectsByMode:replaceGroup(library,mode,{
        projectMeta:{...group.projectMeta,[folder]:meta},lastFolder:group.lastFolder===folder?root:group.lastFolder
      })}
      if(library.lastWorkspace?.mode===mode&&library.lastWorkspace.folder===folder)changes.lastWorkspace={mode,folder:root}
      commit(changes)
      return
    }
    const item={id:randomUUID(),kind,folder,chats,mode,deletedAt:Date.now()}
    const changes={
      chats:library.chats.filter(c=>!chats.includes(c)),
      trash:[item,...library.trash]
    }
    if(project){
      const projectMeta={...group.projectMeta}
      item.projectMeta=projectMeta[folder]
      delete projectMeta[folder]
      changes.projectsByMode=replaceGroup(library,mode,{
        folders:group.folders.filter(f=>f!==folder),projectMeta,
        lastFolder:group.lastFolder===folder?root:group.lastFolder
      })
      if(library.lastWorkspace?.mode===mode&&library.lastWorkspace.folder===folder)changes.lastWorkspace={mode,folder:root}
    }
    commit(changes)
  }
  // A deleted project can hold sessions from several modes under one ID.
  // Keep the other modes' records and original expiry when acting on one slice.
  function partition(ids,mode){
    const selected=[],remaining=[]
    for(const item of library.trash){
      if(ids&&!ids.has(item.id)){remaining.push(item);continue}
      const matches=c=>mode===undefined||(c.mode??0)===mode
      const chats=item.chats.filter(matches)
      if(!item.chats.length&&!matches(item)){remaining.push(item);continue}
      if(chats.length||!item.chats.length)selected.push({...item,chats})
      if(chats.length<item.chats.length)remaining.push({...item,chats:item.chats.filter(c=>!matches(c))})
    }
    return {selected,remaining}
  }
  function restore(id,mode=0){
    const {selected:[item],remaining}=partition(new Set([id]),mode)
    if(!item)throw Error('回收站中已找不到此项')
    const group=library.projectsByMode[mode]
    const folder=group.folders.find(f=>path.relative(f,item.folder)==='')
    if(!folder&&item.kind==='chat')throw Error('请先还原或重新添加所属项目')
    const chats=item.chats.map(c=>({...c,folder:folder||item.folder}))
    const meta=require('./projects.cjs').restoredMeta(library.projectsByMode,mode,item.folder,item.projectMeta)
    commit({
      projectsByMode:folder?library.projectsByMode:replaceGroup(library,mode,{
        folders:[...group.folders,item.folder],
        projectMeta:meta?{...group.projectMeta,[item.folder]:meta}:group.projectMeta
      }),
      chats:[...chats,...library.chats],
      trash:remaining
    })
  }
  // Commit deletion intent with the index first. Retry interrupted cleanup at startup.
  function sweep(){
    const pending=library.pendingPurge
    if(!pending?.length)return
    const live=new Set(library.chats.concat(library.trash.flatMap(t=>t.chats)).map(c=>c.id))
    const base=path.join(data,'sessions'),points=path.join(data,'checkpoints')
    const keys=new Set()
    for(const id of pending){
      if(live.has(id)||! /^[a-f0-9-]{36}$/.test(id))continue
      const dir=path.join(base,id)
      if([base,dir,points].some(p=>fs.lstatSync(p,{throwIfNoEntry:false})?.isSymbolicLink()))throw Error('无法清理链接目录')
      fs.rmSync(dir,{recursive:true,force:true})
      keys.add(require('node:crypto').createHash('sha256').update(id).digest('hex'))
    }
    if(fs.existsSync(points))for(const file of fs.readdirSync(points)){
      if(keys.has(file.slice(0,64))&&/^[a-f0-9]{64}-[a-f0-9-]{36}\.bin(?:\.tmp)?$/.test(file))fs.unlinkSync(path.join(points,file))
    }
    removed(pending.filter(id=>!live.has(id)))
    commit({pendingPurge:[]})
  }
  if(library.pendingPurge?.length)try{sweep()}catch(e){console.warn('稍后重试回收站清理',e.message)}
  function purge(ids,mode){
    const {selected:items,remaining}=partition(new Set(ids),mode)
    if(!items.length)return false
    const base=path.join(data,'sessions')
    const active=new Set(library.chats.map(c=>c.id))
    const dirs=items.flatMap(item=>item.chats).map(({id})=>{
      if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)||active.has(id))
        throw Error('无效的会话目录')
      const dir=path.join(base,id)
      if(fs.lstatSync(base,{throwIfNoEntry:false})?.isSymbolicLink()||
         fs.lstatSync(dir,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('无法清理链接目录')
      return dir
    })
    const deleted=new Set(dirs.map(dir=>path.basename(dir)))
    const changes={trash:remaining,pendingPurge:[...new Set([...(library.pendingPurge||[]),...deleted])]}
    if(library.queueJournal)changes.queueJournal=Object.fromEntries(Object.entries(library.queueJournal).filter(([id])=>!deleted.has(id)))
    if(library.comparisons)changes.comparisons=library.comparisons.filter(t=>!t.ids.some(id=>deleted.has(id)))
    // The assistant recycle bin is independent of conversation retention.
    commit(changes)
    sweep()
    return true
  }
  const period=mode=>library.retentionByMode?.[mode]??library.retention
  function expire(now=Date.now(),modes=[0,1,2]){
    if(library.pendingPurge?.length)sweep()
    let changed=false
    for(const mode of modes){
      const days=period(mode)
      if(!days)continue
      const ids=library.trash.filter(t=>t.deletedAt<=now-days*day).map(t=>t.id)
      if(ids.length&&purge(ids,mode))changed=true
    }
    return changed
  }
  function retention(days,mode=0){
    if(!periods.includes(days))throw Error('无效的保留时间')
    commit({retentionByMode:{...library.retentionByMode,[mode]:days}})
    expire(Date.now(),[mode])
  }
  return {remove,restore,purge,expire,retention,period,list:mode=>partition(null,mode).selected}
}
