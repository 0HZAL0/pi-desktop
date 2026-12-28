// Source grants live outside notes and exported work profiles.
const fs=require('node:fs/promises'),path=require('node:path')
const {randomUUID}=require('node:crypto')
const {directory,pages}=require('./knowledge.cjs')
const {replace,version}=require('./memory-admin.cjs')
const {identity}=require('./document-links.cjs')
const allowed=(db,scope)=>db.knowledgeBases?.some(b=>'kb:'+b.id===scope)
const list=db=>db.documentSources||[]
function commit(db,save,sources,notes=db.notes){
  const old=db.documentSources,before=db.notes
  db.documentSources=sources;db.notes=notes
  try{save()}catch(e){db.documentSources=old;db.notes=before;throw e}
}
async function validate(file,folder){
  const stat=await fs.lstat(file)
  if(!path.isAbsolute(file)||path.relative(file,await fs.realpath(file))||stat.isSymbolicLink()||
    (folder?!stat.isDirectory():!stat.isFile()||stat.nlink>1||stat.size>16000000))
    throw Error('来源不是可用的本地文件或目录')
  return stat
}
async function scan(db,source,active=()=>true){
  const before=db.notes,sources=db.documentSources,docs=(before||[]).filter(t=>t.doc&&t.scope===source.scope)
  if(!allowed(db,source.scope))throw Error('知识库已移除')
  const skipped=[],changes=[],seen=new Set(),prior=new Map(source.members.map(m=>[m.name,m]))
  let files=[]
  try{
    if(source.web){
      const text=await require('./public-document.cjs').read(source.path,active)
      files=[{name:source.path,sections:[['网页',text]]}]
    }else{
      const stat=await validate(source.path,source.folder)
      if(source.folder)files=await directory(source.path,skipped)
      else{
        const bytes=await fs.readFile(source.path)
        if(bytes.length!==stat.size)throw Error('读取期间文件变化')
        files=[{name:path.basename(source.path),bytes}]
      }
    }
  }catch(e){
    if(!source.members.length)throw e
    skipped.push({name:path.basename(source.path),reason:'来源缺失或不可读，已保留原文'})
  }
  let total=0
  for(const file of files){
    const name=file.name,member=prior.get(name)
    prior.delete(name)
    const doc=member&&docs.find(t=>t.id===member.id)
    if(member&&!doc)continue // A locally removed item must not be recreated by a timer.
    try{
      const sections=(file.sections||await pages(file)).filter(([,v])=>v.trim())
      const body=sections.map(([,v])=>v).join('\n')
      if(!body||body.length>200000||total+body.length>4000000)throw Error()
      total+=body.length
      if(doc?.body===body)continue
      if(source.web&&!member){
        const same=docs.find(t=>t.title===name&&t.body===body)
        if(same){changes.push({name,item:same,attach:true,existing:true,conflict:true});continue}
      }
      if(seen.has(body)||docs.some(t=>t.body===body)){
        skipped.push({name,reason:'相同正文已存在'});continue
      }
      seen.add(body)
      const conflict=doc?identity(doc)!==member.stamp:docs.some(t=>t.title===name)
      const item={id:doc?.id||randomUUID(),title:name,scope:source.scope,doc:true,on:true,body,sections,updatedAt:Date.now()}
      changes.push({name,item,conflict,existing:!!doc})
    }catch{skipped.push({name,reason:'正文为空、无法解析或超过字数上限'})}
  }
  for(const m of prior.values())skipped.push({name:m.name,reason:'来源缺失或未能读取，保留已入库版本'})
  if(db.notes!==before||db.documentSources!==sources||!allowed(db,source.scope))throw Error('资料已变化，请重新检查')
  return {source,changes,skipped,before,sources}
}
function apply(db,save,checked,plan,ids,auto,includeNew,automatic=false,admit,active){
  const {source,changes,skipped,before,sources}=plan
  if(db.notes!==before||db.documentSources!==sources||!allowed(db,source.scope))throw Error('资料已变化，请重新检查')
  const chosen=new Set(ids),members=new Map(source.members.map(m=>[m.name,m]))
  const updates=new Map(),added=[]
  for(const {name,item,existing,attach} of changes){
    if(!chosen.has(item.id))continue
    const next=existing&&!attach?replace(before.find(t=>t.id===item.id),item):item
    if(existing)updates.set(item.id,next)
    else added.push(next)
    members.set(name,{name,id:next.id,stamp:identity(next)})
  }
  if(chosen.size!==updates.size+added.length)throw Error('所选资料已失效')
  if(!members.size&&!source.folder)throw Error('没有可关联的文档')
  const excluded=new Set(source.excluded||[])
  const ignored=new Map(source.ignored||[])
  for(const {name,item,existing} of changes){
    if(chosen.has(item.id))ignored.delete(name)
    else if(!automatic){
      if(existing)ignored.set(name,version(item.body))
      else excluded.add(name)
    }
  }
  for(const name of members.keys())excluded.delete(name)
  const next={...source,ignored:[...ignored],excluded:[...excluded],members:[...members.values()],auto:auto===true,includeNew:source.folder&&includeNew===true,
    issues:skipped.length,pending:changes.length-chosen.size,error:''}
  if(automatic&&!chosen.size&&next.issues===source.issues&&next.pending===source.pending&&!source.error)return 0
  const notes=chosen.size?checked([...added,...(before||[]).map(t=>updates.get(t.id)||t)]):before
  const write=items=>{
    commit(db,save,plan.snapshot?sources:[...list(db).filter(s=>s.id!==source.id),next],items)
    return chosen.size
  }
  return admit&&chosen.size?admit(notes,write,()=>db.documentSources===sources&&active()):write(notes)
}
function manager({library:db,documents,save,checked,owner,admit}){
  let pending
  function expire(token){setTimeout(()=>{if(pending?.token===token)pending=null},600000).unref()}
  return async({id,op,key,scope,action,token,rows,on,includeNew,stamp,url,link})=>{
    const source=list(db).find(s=>s.id===key&&s.scope===scope)
    if(!allowed(db,scope))throw Error('请先选择独立知识库')
    if(op==='sourceDiscard'){if(pending?.token===token)pending=null;return}
    if(op==='sourceApply'){
      if(!pending||pending.token!==token||pending.id!==id||pending.plan.source.scope!==scope||Date.now()>pending.expires||!Array.isArray(rows))
        throw Error('请重新预览来源')
      const snapshot=pending.plan.source.web&&!pending.plan.source.members.length&&link!==true
      if(snapshot&&pending.plan.changes.some(c=>c.attach))throw Error('相同正文已保存，可勾选关联网页以检查后续更新')
      if(snapshot&&on)throw Error('请先关联网页才能定期检查')
      const n=await apply(db,save,checked,{...pending.plan,snapshot},rows,on,includeNew,false,admit,()=>owner()?.id===id&&pending?.token===token)
      if(pending?.token===token)pending=null
      return n
    }
    if(key&&(!source||version(source)!==stamp))throw Error('来源已变化，请刷新')
    if(op==='sourceStop'&&source)return commit(db,save,list(db).map(s=>s===source?{...s,auto:false,includeNew:false}:s))
    if(op==='sourceRemove'&&source)return commit(db,save,list(db).filter(s=>s!==source))
    if(op!=='sourcePreview')throw Error('无效的来源操作')
    let target=source
    if(!target&&action==='web'){
      const path=require('./public-document.cjs').normalize(url)
      if(list(db).some(s=>s.scope===scope&&s.web&&s.path===path))throw Error('网页已关联，请检查更新')
      target={id:randomUUID(),scope,folder:false,web:true,path,members:[]}
    }
    if(!target){
      const folder=action==='folder',picked=await documents(folder?'folder':'knowledge')
      if(!picked)return
      if(!folder&&picked.length!==1)throw Error('每次关联一个文件，多个文件可选择关联文件夹')
      const file=folder?picked:picked[0].path
      if(!file||list(db).some(s=>s.scope===scope&&!s.web&&!path.relative(s.path,file)))throw Error('来源无效或已经关联')
      target={id:randomUUID(),scope,folder,path:file,members:[]}
    }
    const plan=await scan(db,target,()=>owner()?.id===id&&(!source||list(db).includes(source)))
    if(owner()?.id!==id)throw Error('会话已切换')
    const request={plan,id,token:randomUUID(),expires:Date.now()+600000}
    pending=request
    expire(request.token)
    return {token:request.token,path:target.path,web:!!target.web,folder:target.folder,auto:!!target.auto,includeNew:!!target.includeNew,
      skipped:plan.skipped,changes:plan.changes.map(({item,name,existing,conflict,attach})=>({id:item.id,name,existing,conflict,attach,preview:item.body.slice(0,400)}))}
  }
}
const running=new WeakSet()
async function tick(db,save,checked,paused=()=>false,admit){
  if(running.has(db)||paused())return
  running.add(db)
  try{
    for(const source of list(db)){
      if(!source.auto||!list(db).includes(source)||!allowed(db,source.scope)||paused())continue
      try{
        const plan=await scan(db,source,()=>!paused()&&list(db).includes(source)&&source.auto)
        if(paused())return
        const ignored=new Map(source.ignored||[])
        const ids=plan.changes.filter(c=>!c.conflict&&(c.existing
          ?ignored.get(c.name)!==version(c.item.body)
          :source.includeNew&&!source.excluded?.includes(c.name))).map(c=>c.item.id)
        await apply(db,save,checked,plan,ids,true,source.includeNew,true,admit,()=>!paused())
      }catch(e){
        if(paused()||!list(db).includes(source))continue
        if(source.error===e.message)continue
        commit(db,save,list(db).map(s=>s===source?{...s,error:e.message}:s))
      }
    }
  }finally{running.delete(db)}
}
function summary(db){
  return list(db).filter(s=>allowed(db,s.scope)).map(s=>{const {members,excluded,...data}=s;return {...data,count:members.length,stamp:version(s)}})
}
function removeDocument(db,save,key){
  const sources=list(db).map(s=>{
    const removed=s.members.find(m=>m.id===key)
    if(!removed)return s
    return {...s,auto:s.folder&&s.auto,members:s.members.filter(m=>m.id!==key),excluded:[...new Set([...(s.excluded||[]),removed.name])]}
  })
  commit(db,save,sources,db.notes.filter(t=>t.id!==key))
}
module.exports={manager,tick,summary,removeDocument}
