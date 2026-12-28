const fs=require('node:fs'),path=require('node:path')
const {randomUUID}=require('node:crypto')
const recovery=require('./context-recovery.cjs')
const continuation=require('./continuation.cjs')
const session=()=>require('../node_modules/@earendil-works/pi-coding-agent/dist/core/session-manager.js')
const uuid=id=>typeof id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)
const modes=[0,1,2]
const projectKey=(mode,folder)=>JSON.stringify([mode,folder])
const allChats=library=>[...library.chats,...library.trash.flatMap(t=>t.chats)]
const metadata=m=>({title:m?.title?.trim()||undefined,folded:m?.folded===true,...(m?.sharedTitle===true?{sharedTitle:true}:{}),...(m?.hiddenInMode===true?{hiddenInMode:true}:{}),pinnedAt:Number(m?.pinnedAt)||null})
function inventory(library,root){
  const projects=[],chats=[]
  for(const mode of modes){
    const {folders,projectMeta}=library.projectsByMode[mode]
    for(const folder of folders)projects.push({mode,folder,key:projectKey(mode,folder),name:folder===root?'默认工作区':projectMeta[folder]?.title||path.basename(folder)})
  }
  function deletedProject(mode,folder,trash){
    const key=projectKey(mode,folder)
    if(!projects.some(p=>p.key===key))projects.push({mode,key,folder,name:trash.projectMeta?.title||path.basename(folder),deleted:true,meta:trash.projectMeta})
  }
  function add(c,trash){
    const mode=c.mode??0,key=projectKey(mode,c.folder)
    if(trash)deletedProject(mode,c.folder,trash)
    chats.push({mode,key,parentChat:c.parentChat,assistantId:c.assistantId||'',title:c.title,id:c.id,archived:!!c.archivedAt,deleted:!!trash})
  }
  library.chats.forEach(c=>add(c))
  for(const t of library.trash){
    if(t.kind==='project')deletedProject(t.mode??0,t.folder,t)
    for(const c of t.chats)add(c,t)
  }
  const keys=new Set(chats.filter(c=>!c.mode).map(c=>c.assistantId))
  const assistants=Array.from(keys,id=>({id,mode:0,name:id?library.assistants?.find(a=>a.id===id)?.name||'未关联助手':'默认助手'}))
  return {projects,chats,assistants}
}
function sessionFile(data,c){
  if(!uuid(c.id))throw Error('无效的会话 ID')
  const dir=path.join(data,'sessions',c.id)
  if(fs.lstatSync(dir,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('无法读取链接目录')
  const file=session().findMostRecentSession(dir,c.folder)
  if(file&&fs.lstatSync(file).isSymbolicLink())throw Error('无法读取链接文件')
  return file
}
function transcript(data,c){
  const file=sessionFile(data,c)
  if(!file)return []
  return session().loadEntriesFromFile(file)
}
function offlineMessages(data,c){
  return session().buildSessionContext(transcript(data,c).filter(e=>e.type!=='session')).messages
}
function omitAttachments(entry,parent){
  const msg=entry.message
  if(!msg)return entry
  const records=require('./attachment-record.cjs')
  const map=records.read(entry,parent)
  // A legacy marker is indistinguishable from prose. Only redact verified spans.
  if(map?.files.length){
    const question=map.plain??records.text(msg).slice(0,map.question)
    if(typeof msg.content==='string')msg.content=question
    else msg.content=[{type:'text',text:question},...msg.content.filter(p=>p.type!=='text')]
  }
  const redact=p=>{
    if(p.type==='image')return {type:'text',text:'[已省略图片]'}
    return p
  }
  if(Array.isArray(msg.content))msg.content=msg.content.map(redact)
  else if(typeof msg.content==='string')msg.content=redact({type:'text',text:msg.content}).text
  return entry
}
async function snapshot({library,root,data,portable},opts,progress){
  const {projects,chats}=inventory(library,root)
  const wanted=p=>opts.modes.includes(p.mode)&&(opts.scope!=='projects'||opts.projects.includes(p.key))
  const selected=chats.filter(c=>wanted(c)&&(!c.deleted||opts.trash)&&(!c.archived||opts.archived)&&
    (opts.scope!=='chats'||opts.chats.includes(c.id))&&
    (opts.scope!=='assistants'||!c.mode&&opts.assistants.includes(c.assistantId)))
  const ids=new Set(selected.map(c=>c.id))
  const selectedGroups=projects.filter(p=>wanted(p)&&(!p.deleted||opts.trash)&&(!['chats','assistants'].includes(opts.scope)||selected.some(c=>c.key===p.key)))
  const groups=selectedGroups.map(p=>{
    const meta=library.projectsByMode[p.mode].projectMeta[p.folder]||p.meta
    return {...p,meta,original:meta?.unlinked||p.folder}
  })
  const items=allChats(library).filter(c=>ids.has(c.id))
  if(items.length!==ids.size)throw Error('会话标识重复，无法安全导出')
  const records=[]
  for(const [i,c] of items.entries()){
    await progress(i,items.length)
    let entries=transcript(data,c)
    const record={...c}
    delete record.contextNotes;delete record.contextRevision
    // Edited local works can contain data that is absent from the shared transcript.
    if(!opts.recovery)delete record.mediaVersions
    if(!opts.attachments){
      // Resolve user edits before stripping derived records. Otherwise redaction
      // suppresses the edited answer in Pi but exposes the old text in exports.
      const versions=require('./message-versions.cjs')
      if(entries.some(versions.edited)||opts.format!=='pichat'){
        const projection=versions.readingChat({...c,entries})
        record.title=projection.title
        entries=projection.entries
      }
      const byId=new Map(entries.map(e=>[e.id,e]))
      const records=require('./attachment-record.cjs')
      if(entries.some(e=>records.marker(e)&&(e.data?.map?.files?.length||e.data?.map?.images?.length)||
        Array.isArray(e.message?.content)&&e.message.content.some(p=>p.type==='image')))
        entries=recovery.withoutDerived(entries)
      // Keep the retry restriction, never the original paths or citations.
      const restrictions=new Map()
      for(const e of entries){
        const parent=byId.get(e.parentId)
        const scoped=records.read(e,parent)?.selectedOnly===true
        omitAttachments(e,parent)
        if(scoped){
          const text=records.text(e.message)
          const map={...require('./ux-rules.js').layout(text,[]),selectedOnly:true}
          restrictions.set(parent.id,records.prepare(text,[],map))
        }
      }
      for(const e of entries)if(records.marker(e)){
        if(restrictions.has(e.id))e.data=restrictions.get(e.id)
        else delete e.data
      }
    }
    const header=entries[0]
    const parent=header?.parentSession&&path.basename(path.dirname(header.parentSession))
    if(opts.recovery&&c.mode===2)
      record.sessionPermission=require('./changes.cjs').permissionFor(c,library.permissions,portable?.identity)
    else delete record.sessionPermission
    Object.assign(record,require('./context-notes.cjs').portable(c,entries))
    if(!opts.recovery)delete record.assistantPrompt
    records.push({...record,mode:c.mode??0,parentChat:c.parentChat||(uuid(parent)&&parent!==c.id?parent:undefined),entries})
  }
  const trash=[]
  if(opts.trash)for(const t of library.trash){
    const members=t.chats.filter(c=>ids.has(c.id))
    for(const mode of modes){
      const group=members.filter(c=>(c.mode??0)===mode)
      if(group.length||(!t.chats.length&&mode===(t.mode??0)&&!['chats','assistants'].includes(opts.scope)&&wanted({mode,key:projectKey(mode,t.folder)})))
        trash.push({...t,mode,chats:group.map(c=>c.id)})
    }
  }
  const chatGroups={}
  for(const mode of opts.modes){
    const referenced=new Set(records.filter(c=>c.mode===mode).map(c=>c.chatGroup))
    chatGroups[mode]=(library.chatGroups?.[mode]||[]).filter(g=>opts.scope==='all'||referenced.has(g.id))
  }
  const result={root,projects:groups,chats:records,trash,chatGroups}
  if(opts.reading&&opts.format==='pichat'&&opts.password){
    result.reading={}
    for(const [key,value] of Object.entries(opts.reading)){
      if(!ids.has(key.slice(key.indexOf('.')+1)))continue
      if(key.startsWith('position.'))result.reading[key]=value
      if(!key.startsWith('marks.'))continue
      if(opts.attachments){result.reading[key]=value;continue}
      // Exclude rich snapshots: a selected excerpt can include a removed attachment.
      try{
        const labels=Object.entries(JSON.parse(value)).filter(([,v])=>typeof v==='string'&&!v.startsWith('pi.saved.v1:'))
        result.reading[key]=JSON.stringify(Object.fromEntries(labels))
      }catch{}
    }
  }
  return result
}
function mergeGroups(payload,initial,mapping){
  const groups=structuredClone(initial||{}),links=new Map()
  for(const mode of modes){
    const rows=payload.chatGroups?.[mode]??[]
    if(!Array.isArray(rows))throw Error('分组目录无效')
    const names=new Set(),ids=new Set(),target=groups[mode]??=[]
    for(const g of rows){
      if(!uuid(g?.id)||ids.has(g.id)||typeof g.name!=='string'||!g.name.trim()||g.name.length>36||/[\p{Cc}]/u.test(g.name)||names.has(g.name.trim()))throw Error('分组数据无效')
      ids.add(g.id);names.add(g.name.trim())
      if(mapping&&!payload.chats.some(c=>c.mode===mode&&c.chatGroup===g.id&&mapping.has(c.id)))continue
      const existing=target.find(t=>t.name===g.name.trim())
      const id=existing?.id||(target.some(t=>t.id===g.id)?randomUUID():g.id)
      if(!existing)target.push({id,name:g.name.trim(),folded:!!g.folded})
      links.set(mode+':'+g.id,id)
    }
  }
  return {groups,links}
}
function verify(payload){
  const {root,chats,projects,trash}=payload
  if(typeof root!=='string'||![chats,projects,trash].every(Array.isArray))throw Error('聊天备份结构无效')
  const {links}=mergeGroups(payload)
  const keys=new Set(),ids=new Map(),deleted=new Set()
  for(const p of projects){
    const key=projectKey(p.mode,p.folder)
    if(!modes.includes(p.mode)||typeof p.folder!=='string'||typeof p.original!=='string'||!p.original||!p.folder||keys.has(key))throw Error('无效的项目记录')
    keys.add(key)
  }
  for(const c of chats){
    if(c.tags!==undefined)require('./memory-admin.cjs').tags(c.tags)
    if(payload.chatGroups&&c.chatGroup&&!links.has(c.mode+':'+c.chatGroup))throw Error('会话分组不存在')
    if(!uuid(c.id)||ids.has(c.id)||!keys.has(projectKey(c.mode,c.folder))||typeof c.title!=='string'||!Array.isArray(c.entries))
      throw Error('会话标识、项目或标题无效')
    ids.set(c.id,c)
    recovery.validate(c.entries)
    const seen=new Set()
    for(const [i,e] of c.entries.entries()){
      if(!i){if(e.type!=='session')throw Error('无效的会话头');continue}
      if(e.type==='session'||typeof e.id!=='string'||seen.has(e.id)||e.parentId&&!seen.has(e.parentId))throw Error('会话分支结构无效')
      if(e.type==='message'&&(!e.message||typeof e.message.role!=='string'||!(typeof e.message.content==='string'||Array.isArray(e.message.content))))throw Error('消息格式无效')
      seen.add(e.id)
    }
  }
  for(const t of trash){
    if(!['chat','project'].includes(t.kind)||!keys.has(projectKey(t.mode,t.folder))||!Array.isArray(t.chats)||t.kind==='chat'&&t.chats.length!==1)
      throw Error('回收站记录无效')
    for(const id of t.chats){
      if(deleted.has(id)||ids.get(id)?.folder!==t.folder||ids.get(id)?.mode!==t.mode)throw Error('回收站归属无效')
      deleted.add(id)
    }
  }
}
function resolveProject(ctx,p,sourceRoot){
  if(p.folder===sourceRoot)return ctx.root
  const g=ctx.library.projectsByMode[p.mode]
  return g.folders.find(f=>f!==ctx.root&&(g.projectMeta[f]?.unlinked===p.original||f===p.original&&fs.existsSync(f)))
}
function preview(ctx,payload){
  verify(payload)
  const existing=new Set(allChats(ctx.library).map(c=>c.id))
  const projects=payload.projects.filter(p=>p.mode!==0&&p.folder!==payload.root)
  return {count:payload.chats.length,duplicates:payload.chats.filter(c=>existing.has(c.id)).length,
    projects:projects.length,unlinked:projects.filter(p=>!resolveProject(ctx,p,payload.root)).length}
}
function writeSession(entries,folder,parentSession){
  if(!entries.length)return ''
  const first=entries[0]
  const header={type:'session',version:first.version,id:randomUUID(),timestamp:first.timestamp,cwd:folder,parentSession}
  return [header,...entries.slice(1)].map(e=>JSON.stringify(e)).join('\n')+'\n'
}
function restoreFallbacks({entries,fallbacks}){
  if(!fallbacks||typeof fallbacks!=='object'||Array.isArray(fallbacks))return
  const mapped={}
  for(const {type,message} of entries){
    if(type!=='message'||message.role!=='user')continue
    const content=message.content
    const key=typeof content==='string'?content:content.length===1&&content[0]?.type==='text'&&content[0].text
    if(typeof key!=='string'||!Object.hasOwn(fallbacks,key))continue
    const match=/^\[Pi Desktop · 备用重试 ([a-f0-9-]+)\]$/.exec(key)
    const name=fallbacks[key]
    if(match&&uuid(match[1])&&typeof name==='string'&&name.trim()&&!/\p{Cc}/u.test(name))mapped[key]=name
  }
  if(Object.keys(mapped).length)return mapped
}
// Only generated names and validated UUIDs ever become filesystem paths.
function selection(payload,keys){
  if(!keys)return payload
  if(!Array.isArray(keys)||!keys.length)throw Error('请至少选择一个会话范围')
  const selected=new Set(keys)
  const keep=t=>selected.has(projectKey(t.mode,t.folder))
  const projects=payload.projects.filter(keep)
  if(projects.length!==selected.size)throw Error('项目选择已变化')
  return {...payload,projects,chats:payload.chats.filter(keep),trash:payload.trash.filter(keep)}
}
async function apply(ctx,payload,policy,progress,restore=false,finishMigration=null,choices={}){
  verify(payload)
  const {library,data,root,save}=ctx
  const existing=new Map(allChats(library).map(c=>[c.id,c]))
  const mapping=new Map(),folders=new Map(),records=new Map(),files=new Map()
  const groups=restore?modes.map(()=>({folders:[root],projectMeta:{},lastFolder:root})):structuredClone(library.projectsByMode)
  let skipped=0
  for(const c of payload.chats){
    const duplicate=!restore&&existing.has(c.id)
    const decision=Object.hasOwn(choices,c.id)?choices[c.id]:policy
    if(!['skip','overwrite','copy'].includes(decision))throw Error('无效的重复会话处理方式')
    if(duplicate&&decision==='overwrite'&&(existing.get(c.id).mode??0)!==c.mode)throw Error('同一标识的会话属于其他模式，请保留副本')
    if(duplicate&&decision==='skip'){skipped++;continue}
    mapping.set(c.id,duplicate&&decision==='copy'?randomUUID():c.id)
  }
  const catalog=mergeGroups(payload,restore?{}:library.chatGroups,restore?null:mapping)
  const trashed=new Set(payload.trash.flatMap(t=>t.chats))
  for(const p of payload.projects){
    const group=groups[p.mode],match=p.mode===0?root:restore?(p.folder===payload.root?root:p.folder):resolveProject(ctx,p,payload.root)
    const folder=match||path.join(data,'unlinked',randomUUID())
    const meta=metadata(p.meta)
    if(restore)for(const k of ['pythonId','priorPythonId'])if(uuid(p.meta?.[k]))meta[k]=p.meta[k]
    if(p.mode!==0&&(!match||restore&&p.meta?.unlinked||group.projectMeta[folder]?.unlinked)){
      meta.title||=path.basename(p.original)||'未关联项目'
      meta.unlinked=p.original
      if(restore&&p.meta?.unlinked&&Number.isSafeInteger(p.meta.removedAt)&&p.meta.removedAt>0)meta.removedAt=p.meta.removedAt
    }
    folders.set(projectKey(p.mode,p.folder),{folder,meta})
    if(folder===root||p.deleted&&payload.trash.some(t=>t.kind==='project'&&t.folder===p.folder&&t.mode===p.mode))continue
    if(!group.folders.includes(folder)){
      group.folders.push(folder)
      group.projectMeta[folder]=meta
    }else if(policy==='overwrite'&&folder!==root)group.projectMeta[folder]={...group.projectMeta[folder],...meta}
  }
  const sessionDir=path.join(data,'sessions')
  fs.mkdirSync(sessionDir,{recursive:true})
  if(fs.lstatSync(sessionDir).isSymbolicLink())throw Error('会话目录不可为链接')
  const staging=fs.mkdtempSync(path.join(data,'import-'))
  const undo=[]
  let rollbackFailed=false
  try{
    for(const c of payload.chats){
      const id=mapping.get(c.id)
      if(!id)continue
      const {folder}=folders.get(projectKey(c.mode,c.folder))
      const record={id,mode:c.mode,folder,title:c.title+(id===c.id?'':' · 副本'),pinnedAt:Number(c.pinnedAt)||null,archivedAt:Number(c.archivedAt)||null}
      const priorChat=existing.get(id)
      const local=!restore&&priorChat&&(priorChat.mode??0)===c.mode?priorChat:null
      if(restore&&c.mediaVersions)record.mediaVersions=c.mediaVersions
      if(c.tags)record.tags=require('./memory-admin.cjs').tags(c.tags)
      else if(!payload.chatGroups&&local?.tags)record.tags=local.tags
      const membership=payload.chatGroups?catalog.links.get(c.mode+':'+c.chatGroup):local?.chatGroup
      if(membership)record.chatGroup=membership
      if(['prompt','model','manual'].includes(c.titleSource))record.titleSource=c.titleSource
      const fallbacks=restoreFallbacks(c)
      if(fallbacks)record.fallbacks=fallbacks
      if(record.mode===2){
        const {permissionFor}=require('./changes.cjs')
        const prior=existing.get(id)
        if(restore){
          // Missing or mismatched restore metadata must never grant the project's latest default.
          const sameProfile=!ctx.portable||payload.portable?.id&&payload.portable.id===library.portable?.id
          record.sessionPermission=permissionFor({folder,sessionPermission:sameProfile&&c.sessionPermission},null,ctx.portable?.identity)
        }else if(prior?.mode===2&&prior.folder===folder){
          // An external file cannot set permissions. Preserve the local choice on overwrite.
          record.sessionPermission=permissionFor(prior,library.permissions,ctx.portable?.identity)
        }
      }
      Object.assign(record,continuation.restore(c,c.entries),require('./context-notes.cjs').portable(c,c.entries))
      if(c.quickWindows)record.quickWindows=require('./context-window.js').cleanQuick(c.quickWindows)
      if(typeof c.goal==='string'&&c.goal.length<=4000)record.goal=c.goal.trim()
      if(['off','minimal','low','medium','high','xhigh','max'].includes(c.sessionEffort))record.sessionEffort=c.sessionEffort
      if(typeof c.selectedModel?.id==='string'&&typeof c.selectedModel.provider==='string')record.selectedModel={id:c.selectedModel.id,provider:c.selectedModel.provider}
      if(c.knowledgeOverride)record.knowledgeOverride=Object.fromEntries(Object.entries(c.knowledgeOverride).filter(([id,v])=>uuid(id)&&typeof v==='boolean'))
      if(!c.mode&&c.sessionSampling)record.sessionSampling=require('./assistants.cjs').sampling(c.sessionSampling)
      if(typeof c.parentEntry==='string'&&c.parentEntry.length<=128)record.parentEntry=c.parentEntry
      if(!c.mode&&Array.isArray(c.assistantHistory)){
        record.assistantHistory=c.assistantHistory.filter(a=>uuid(a?.id)&&typeof a.name==='string'&&
          a.name.length<=64&&Number.isSafeInteger(a.until)&&a.until>0&&a.until<=Date.now())
          .map(({id,name,until})=>({id,name,until})).sort((a,b)=>a.until-b.until)
      }
      if(!c.mode&&uuid(c.assistantId)){
        record.assistantId=c.assistantId
        if(restore&&typeof c.assistantPrompt==='string')record.assistantPrompt=c.assistantPrompt
      }
      if(uuid(c.usageRoot)||id!==c.id)record.usageRoot=uuid(c.usageRoot)?c.usageRoot:(c.parentChat||c.id)
      if(uuid(c.parentChat))record.parentChat=mapping.get(c.parentChat)||c.parentChat
      records.set(c.id,record)
      files.set(id,path.join(sessionDir,id,'imported-'+randomUUID()+'.jsonl'))
    }
    const active=[]
    let i=0
    for(const c of payload.chats){
      const record=records.get(c.id)
      if(!record)continue
      await progress(i++,records.size)
      if(!trashed.has(c.id))active.push(record)
      const dir=path.join(staging,record.id)
      fs.mkdirSync(dir)
      const parent=files.get(record.parentChat)
      if(c.entries.length)fs.writeFileSync(path.join(dir,path.basename(files.get(record.id))),writeSession(c.entries,record.folder,parent))
    }
    const trash=restore?[]:library.trash.map(t=>({...t,chats:t.chats.filter(c=>!files.has(c.id))}))
      .filter((t,i)=>t.chats.length||!library.trash[i].chats.length)
    const removed=new Map()
    function restoredItem(item,previous,tookHold){
      if(restore&&uuid(previous)&&!trash.some(row=>row.id===previous))item.id=previous
      if(!restore||tookHold)item.importedHold=item.deletedAt
      trash.push(item)
      if(previous)for(const chat of item.chats)removed.set(JSON.stringify([previous,chat.id]),item.id)
    }
    for(const t of payload.trash){
      const chats=t.chats.map(id=>records.get(id)).filter(Boolean)
      if(!chats.length&&t.chats.length)continue
      const {folder,meta}=folders.get(projectKey(t.mode,t.folder))
      if(t.mode===0){
        for(const c of chats)restoredItem({kind:'chat',folder:root,mode:0,id:randomUUID(),chats:[c],deletedAt:Number(t.deletedAt)||Date.now()},t.id,t.importedHold===t.deletedAt)
        continue
      }
      restoredItem({kind:t.kind,folder,mode:t.mode,id:randomUUID(),chats,deletedAt:Number(t.deletedAt)||Date.now(),
        projectMeta:{...meta,...metadata(t.projectMeta),title:t.projectMeta?.title||meta.title}},t.id,t.importedHold===t.deletedAt)
    }
    await progress(i,records.size)
    const before={...library}
    const replace=new Set(files.keys())
    if(restore)for(const id of existing.keys())replace.add(id)
    for(const id of replace){
      if(!uuid(id))throw Error('本地会话 ID 无效')
      const target=path.join(sessionDir,id),old=path.join(staging,'prior-'+id)
      if(fs.existsSync(target)){
        if(!existing.has(id)||fs.lstatSync(target).isSymbolicLink())throw Error('会话目录冲突')
        fs.renameSync(target,old)
        undo.push(()=>fs.renameSync(old,target))
      }
      if(files.has(id)){
        const staged=path.join(staging,id)
        fs.renameSync(staged,target)
        undo.push(()=>fs.renameSync(target,staged))
      }
    }
    function mapScope(scope){
      const match=/^project:([12]):(.+)$/s.exec(scope)
      const target=match&&folders.get(projectKey(Number(match[1]),match[2]))
      return target?'project:'+match[1]+':'+target.folder:scope
    }
    function mapOrphan(scope){
      const m=/^project:([12]):(.+)$/s.exec(scope)
      if(!m||library.projectsByMode[m[1]].folders.includes(m[2])||
        library.trash.some(t=>t.mode===Number(m[1])&&t.folder===m[2]))return scope
      return mapScope(scope)
    }
    // Keep the session rollback stack alive while configuration is validated.
    try{
      const notes=library.notes?.map(t=>({...t,scope:mapOrphan(t.scope)}))
      const bases=library.knowledgeBases?.map(b=>({...b,links:b.links.map(mapOrphan)}))
      if(notes)library.notes=notes
      if(bases)library.knowledgeBases=bases
      library.chats=active.concat(restore?[]:library.chats.filter(c=>!files.has(c.id)))
      library.chatGroups=catalog.groups
      library.projectsByMode=groups
      library.trash=trash
      if(finishMigration)await finishMigration(mapping,mapScope,removed)
      else save()
    }catch(error){
      for(const k of Object.keys(library))if(!Object.hasOwn(before,k))delete library[k]
      Object.assign(library,before)
      throw error
    }
    const reading={}
    for(const [key,value] of Object.entries(payload.reading||{})){
      const match=/^(marks|position)\.([a-f0-9-]{36})$/.exec(key)
      if(!match||!mapping.has(match[2])||typeof value!=='string')continue
      if(match[1]==='marks'){
        try{const entries=JSON.parse(value);if(!entries||typeof entries!=='object'||Array.isArray(entries)||!Object.values(entries).every(v=>typeof v==='string'))continue}catch{continue}
      }else if(value!=='end'&&!Number.isFinite(Number(value)))continue
      reading[match[1]+'.'+mapping.get(match[2])]=value
    }
    return {imported:records.size,skipped,...(Object.keys(reading).length?{reading}:{})}
  }catch(error){
    for(const revert of undo.reverse())try{revert()}catch{rollbackFailed=true}
    if(rollbackFailed)throw Error('回滚未完成，原文件保留在 '+staging)
    throw error
  }finally{if(!rollbackFailed)fs.rmSync(staging,{recursive:true,force:true})}
}
module.exports={selection,inventory,snapshot,preview,apply,offlineMessages,transcript,writeSession,projectKey,sessionFile}
