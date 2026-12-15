const fs=require('node:fs')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const day=86400000
const periods=[0,1,7,30]

// Moving an item only changes the index. Session files retain their original
// UUID directories so that restoring a project also restores its full history.
module.exports=function createTrash({library,root,data,save}){
  library.trash??=[]
  if(!periods.includes(library.retention))library.retention=0
  function commit(changes){
    const previous={...library}
    Object.assign(library,changes)
    try{save()}catch(error){Object.assign(library,previous);throw error}
  }
  function remove({kind,key}){
    const project=kind==='project'
    if(project){
      if(key===root||!library.folders.includes(key))throw Error('无法删除该工作区')
    }else if(kind!=='chat')throw Error('未知类型')
    const chats=library.chats.filter(c=>project?c.folder===key:c.id===key)
    if(!project&&!chats.length)throw Error('会话不存在')
    const folder=project?key:chats[0].folder
    const item={id:randomUUID(),kind,folder,chats,deletedAt:Date.now()}
    const changes={
      chats:library.chats.filter(c=>!chats.includes(c)),
      trash:[item,...library.trash]
    }
    if(project){
      changes.folders=library.folders.filter(f=>f!==folder)
      if(library.projectMeta?.[folder]){
        item.projectMeta=library.projectMeta[folder]
        changes.projectMeta={...library.projectMeta}
        delete changes.projectMeta[folder]
      }
      if(library.lastWorkspace?.folder===folder)changes.lastWorkspace=null
    }
    commit(changes)
  }
  function restore(id){
    const item=library.trash.find(t=>t.id===id)
    if(!item)throw Error('回收站中已找不到此项')
    const folder=library.folders.find(f=>path.relative(f,item.folder)==='')
    if(!folder&&item.kind==='chat')throw Error('请先还原或重新添加所属项目')
    const chats=item.chats.map(c=>({...c,folder:folder||item.folder}))
    commit({
      ...(!folder&&item.projectMeta?{projectMeta:{...library.projectMeta,[item.folder]:item.projectMeta}}:{}),
      folders:folder?library.folders:[...library.folders,item.folder],
      chats:[...chats,...library.chats],
      trash:library.trash.filter(t=>t!==item)
    })
  }
  function purge(ids){
    const items=library.trash.filter(item=>ids.includes(item.id))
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
    // Never pass a project folder to filesystem deletion.
    for(const dir of dirs)fs.rmSync(dir,{recursive:true,force:true})
    commit({trash:library.trash.filter(t=>!items.includes(t))})
    return true
  }
  function expire(now=Date.now()){
    if(!library.retention)return false
    const cutoff=now-library.retention*day
    return purge(library.trash.filter(t=>t.deletedAt<=cutoff).map(t=>t.id))
  }
  function retention(days){
    if(!periods.includes(days))throw Error('无效的保留时间')
    commit({retention:days})
    expire()
  }
  return {remove,restore,purge,expire,retention}
}
