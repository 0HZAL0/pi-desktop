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
module.exports={initProjects,replaceGroup}
