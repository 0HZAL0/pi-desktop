// Legacy projects had one shared membership and one set of display preferences.
// Migrate only once, so a later deletion in one mode stays deleted.
function initProjects(library,root){
  if(library.projectsByMode){
    for(const group of library.projectsByMode)if(!group.folders.includes(root))group.folders.unshift(root)
    return
  }
  const groups=[0,1,2].map(()=>({folders:[root],projectMeta:{},lastFolder:root}))
  const owners=new Map()
  function note({folder,mode=0}){
    if(!folder||folder===root||!groups[mode])return
    if(!owners.has(folder))owners.set(folder,new Set())
    owners.get(folder).add(mode)
  }
  for(const chat of library.chats)note(chat)
  for(const item of library.trash||[]){
    if(item.kind==='chat'&&library.folders.includes(item.folder))item.chats.forEach(note)
  }
  const last=library.lastWorkspace
  if(last&&groups[last.mode]&&library.folders.includes(last.folder)){
    note(last)
    groups[last.mode].lastFolder=last.folder
  }
  for(const folder of new Set([...library.folders,...owners.keys()])){
    if(folder===root)continue
    for(const mode of owners.get(folder)||[0]){
      const group=groups[mode]
      group.folders.push(folder)
      const meta=library.projectMeta?.[folder]
      if(meta)group.projectMeta[folder]={...meta}
    }
  }
  library.projectsByMode=groups
  delete library.folders
  delete library.projectMeta
}

function replaceGroup(library,mode,changes){
  return library.projectsByMode.map((group,i)=>i===mode?{...group,...changes}:group)
}
// Visibility affects navigation only. Keep membership, session ownership and grants separate.
function linked(group,folder){
  const meta=group.projectMeta[folder]
  return group.folders.includes(folder)&&!meta?.removedAt&&!meta?.unlinked
}
function visibility(groups,folder){
  const both=linked(groups[1],folder)&&linked(groups[2],folder)
  if(!both)return linked(groups[1],folder)?1:2
  const read=groups[1].projectMeta[folder]?.hiddenInMode===true
  const code=groups[2].projectMeta[folder]?.hiddenInMode===true
  return read===code?3:read?2:1
}
function share(groups,source,folder,mask,root){
  if(![1,2].includes(source)||![1,2,3].includes(mask)||folder===root||!linked(groups[source],folder))
    throw Error('当前项目不可共享')
  const title=groups[source].projectMeta[folder]?.title
  return groups.map((group,index)=>{
    if(!index)return group
    const exists=group.folders.includes(folder)
    if(!exists&&!(mask&index))return group
    if(exists&&!linked(group,folder))throw Error('请先恢复或关联另一模式中的项目')
    const meta={...group.projectMeta[folder],title,sharedTitle:true,hiddenInMode:!(mask&index)}
    const lastFolder=meta.hiddenInMode&&group.lastFolder===folder?root:group.lastFolder
    return {...group,lastFolder,folders:exists?group.folders:[...group.folders,folder],
      projectMeta:{...group.projectMeta,[folder]:meta}}
  })
}
function rename(groups,source,folder,title){
  return groups.map((group,index)=>{
    if(!index||index!==source&&(!linked(groups[source],folder)||!linked(group,folder)))return group
    return {...group,projectMeta:{...group.projectMeta,[folder]:{...group.projectMeta[folder],title,sharedTitle:true}}}
  })
}
function restoredMeta(groups,mode,folder,meta){
  const other=groups[3-mode]
  if(!mode||meta?.unlinked||meta?.removedAt||!other||!linked(other,folder))return meta
  const peer=other.projectMeta[folder]
  // Preserve distinct legacy aliases until sharing or an explicit rename.
  if(!peer?.sharedTitle&&!meta?.sharedTitle)return meta
  return {...meta,title:peer?.title,sharedTitle:true}
}
module.exports={initProjects,replaceGroup,visibility,share,rename,linked,restoredMeta}
