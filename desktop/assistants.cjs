const {randomUUID}=require('node:crypto')
const fs=require('node:fs'),path=require('node:path')
const uuid=id=>typeof id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)
const levels=['off','low','medium','high','xhigh','max']
function sampling(raw={}){
  const result={}
  for(const [key,min,max] of [['temperature',0,2],['topP',0,1],['output',1,1000000]]){
    const v=raw?.[key]
    if(v==null)continue
    if(!Number.isFinite(v)||v<min||v>max||key==='output'&&!Number.isInteger(v))throw Error('生成参数超出允许范围')
    result[key]=v
  }
  return result
}
function generation(l,c,config,model,cap){
  const mode=config.advanced?sampling(config):{}
  const overrides=c?.mode===0?{...sampling(profile(l,c)?.sampling),...sampling(c.sessionSampling)}:{}
  const result={...mode,...overrides}
  if(!cap.sampling){delete result.temperature;delete result.topP}
  if(result.output!=null)result.output=Math.min(result.output,model.maxTokens||Infinity)
  return result
}
function validate(raw){
  const name=typeof raw?.name==='string'?raw.name.trim():''
  if(/[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)||!name.replace(/[\p{Cf}\s]/gu,'')||Array.from(name).length>32)throw Error('请输入 1–32 个字符的助手名称')
  const {avatar='',text='',enabled=true,allowOverride=false,model=null,level=''}=raw
  if(typeof avatar!=='string'||avatar.length>131072||avatar&&!/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(avatar)&&
    !(avatar.length<=32&&/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(avatar)&&[...new Intl.Segmenter().segment(avatar)].length===1))
    throw Error('请使用单个 Emoji 或裁剪后的头像')
  if(typeof text!=='string'||text.length>100000||typeof enabled!=='boolean'||typeof allowOverride!=='boolean')throw Error('助手提示词无效或超过 10 万字符')
  if(model!==null&&(typeof model?.id!=='string'||typeof model.provider!=='string')||level!==''&&!levels.includes(level))throw Error('助手模型配置无效')
  const description=raw.description??''
  if(typeof description!=='string'||description.length>500)throw Error('简介不能超过 500 字')
  const group=raw.group?.trim?.()||''
  if(group.length>32||/[\p{Cc}\p{Zl}\p{Zp}]/u.test(group)||['未分组','已置顶'].includes(group))throw Error('请使用不超过 32 字的有效分组名称')
  return {name,avatar,text,enabled,allowOverride,...(raw.sampling?{sampling:sampling(raw.sampling)}:{}),...(description?{description}:{}),...(raw.pinned===true?{pinned:true}:{}),...(group?{group}:{}),...(raw.includeChat===true?{includeChat:true}:{}),...(raw.rememberModel===true?{rememberModel:true}:{}),
    ...(raw.rememberEffort===true?{rememberEffort:true}:{}),model:model?{provider:model.provider,id:model.id}:null,level}
}
function find(l,id){return id&&l.assistants?.find(a=>a.id===id)}
function profile(l,c){return c?.mode===0?find(l,c.assistantId):null}
function prompt(l,c,fallback){
  if(c.mode!==0||!c.assistantId)return fallback
  const a=profile(l,c)
  if(!a)throw Error('请先为此会话选择一个本地助手')
  const role=!a.enabled?'':a.allowOverride&&typeof c.assistantPrompt==='string'?c.assistantPrompt:a.text.trim()?a.text:''
  return a.includeChat?[fallback,role].filter(Boolean).join('\n\n'):role
}
function edit(l,save,raw,remove=false){
  const list=l.assistants||[],old=find(l,raw.id)
  if(raw.id&&(!old||old.deleted||old.revision!==raw.revision))throw Error('助手已在其他窗口更改，请重新打开')
  if(remove&&!old)throw Error('无法删除默认助手')
  if(remove&&(l.workflows||[]).some(t=>t.steps.some(s=>s.assistantId===old.id)))throw Error('请先编辑引用此助手的工作流，再删除助手')
  const entry=remove?{...old,deleted:true,deletedAt:Date.now()}:{...validate(raw),id:old?.id||randomUUID()}
  entry.revision=randomUUID()
  if(!remove&&(entry.name==='默认助手'||list.some(a=>!a.deleted&&a.id!==entry.id&&a.name===entry.name)))throw Error('助手名称已存在')
  const before=l.lastAssistant
  if(remove&&before===entry.id)l.lastAssistant=''
  l.assistants=old?list.map(a=>a===old?entry:a):list.concat(entry)
  try{save()}catch(e){l.assistants=list;l.lastAssistant=before;throw e}
  return entry.id
}
function merge(list,items,overwrite){
  if(!Array.isArray(items))throw Error('助手备份无效')
  const out=list.slice()
  for(const item of items){
    if(!uuid(item.id))throw Error('助手标识无效')
    const a={...validate(item),id:item.id,revision:randomUUID()}
    const i=out.findIndex(b=>b.id===a.id)
    if(i>=0&&!overwrite)continue
    if(a.name==='默认助手'||out.some((b,j)=>i!==j&&!b.deleted&&b.name===a.name))throw Error('本地已有同名助手，请先重命名')
    if(i<0)out.push(a)
    else out[i]=a
  }
  return out
}

// Chat no longer owns projects. Keep original transcripts untouched. Pi's
// --continue and search both look up JSONL by cwd, including offline histories.
function migrate(l,root,data,save,sessionFile){
  const group=l.projectsByMode[0],before={...l},created=[]
  const needs=c=>!c.mode&&(c.folder!==root||c.mode!==0)
  if(group.folders.length===1&&group.lastFolder===root&&!l.chats.some(needs)&&
    !l.trash.some(t=>t.chats.some(needs)||!t.mode&&t.kind==='project')&&
    !(l.lastWorkspace?.mode===0&&l.lastWorkspace.folder!==root))return
  const checkpoint=path.join(data,'before-chat-assistants.json')
  if(!fs.existsSync(checkpoint))fs.writeFileSync(checkpoint,JSON.stringify(l),{flag:'wx'})
  function convert(c){
    if(!needs(c))return c
    const next={...c,mode:0,folder:root}
    if(c.folder===root)return next
    const source=sessionFile(data,c)
    if(!source){
      const dir=path.join(data,'sessions',c.id)
      if(fs.existsSync(dir)&&fs.readdirSync(dir).some(f=>f.endsWith('.jsonl')))throw Error('无法定位原始会话 '+c.id)
      return next
    }
    const raw=fs.readFileSync(source,'utf8')
    const split=raw.indexOf('\n'),header=JSON.parse(split<0?raw:raw.slice(0,split))
    if(header.type!=='session')throw Error('无效的会话头')
    const copy=path.join(path.dirname(source),'chat-'+randomUUID()+'.jsonl')
    const body=JSON.stringify({...header,cwd:root})+(split<0?'\n':raw.slice(split))
    fs.writeFileSync(copy,body,{flag:'wx'})
    created.push(copy)
    if(sessionFile(data,next)!==copy||fs.readFileSync(copy,'utf8')!==body)throw Error('无法验证会话副本 '+c.id)
    return next
  }
  try{
    const chats=l.chats.map(convert)
    const trash=l.trash.flatMap(t=>{
      const other=t.chats.filter(c=>c.mode)
      const kept=other.length?[{...t,mode:other[0].mode,chats:other}]:!t.chats.length&&t.mode?[t]:[]
      return kept.concat(t.chats.filter(c=>!c.mode).map(c=>({
        id:t.kind==='chat'?t.id:randomUUID(),mode:0,folder:root,deletedAt:t.deletedAt,kind:'chat',chats:[convert(c)]
      })))
    })
    l.chats=chats;l.trash=trash
    l.projectsByMode=[{folders:[root],projectMeta:{},lastFolder:root},...l.projectsByMode.slice(1)]
    if(l.lastWorkspace?.mode===0)l.lastWorkspace={mode:0,folder:root}
    save()
  }catch(e){
    Object.assign(l,before)
    for(const f of created)fs.rmSync(f,{force:true})
    throw e
  }
}
function packageRows(items,kind){
  if(!['share','migration'].includes(kind)||!Array.isArray(items)||!items.length||items.length>500)throw Error('请选择 1 至 500 个助手')
  return items.map(item=>{
    const {name,avatar,text,description}=item
    if(kind==='migration')return validate(item)
    const clean=validate({name,avatar,text,description})
    return {name:clean.name,avatar:clean.avatar,text:clean.text,description:clean.description||''}
  })
}
function actions({library,save,pick,changed,findChat,changeChat,mode,modelInfo,guardSessions,forgetSession}){
  function assistant(id){
    const a=find(library,id)
    if(!a||a.deleted)throw Error('未找到助手')
    return a
  }
  return {
    assistant,
    assistantRemovalPlan(id){
      const a=assistant(id)
      const ids=(library.chats||[]).filter(c=>!c.mode&&c.assistantId===a.id).map(c=>c.id)
      return {ids,revision:a.revision}
    },
    async removeAssistantSessions({id,revision,ids,action,target,targetRevision}){
      if(!['transfer','trash'].includes(action)||!Array.isArray(ids)||!ids.length)throw Error('请选择关联会话处理方式')
      await guardSessions(ids)
      const source=assistant(id)
      const chats=library.chats.filter(c=>!c.mode&&c.assistantId===id)
      if(source.revision!==revision||JSON.stringify(chats.map(c=>c.id))!==JSON.stringify(ids))throw Error('助手或会话已变化，请重新确认')
      const draft={...library}
      edit(draft,()=>{},source,true)
      const deleted=find(draft,id)
      if(action==='transfer'){
        if(target!==''&&(target===id||assistant(target).revision!==targetRevision))throw Error('接收助手已变化，请重新确认')
        for(const key of ['cuSessions','cuPoints'])if(library[key]){
          draft[key]={...library[key]}
          for(const chatId of ids)delete draft[key][chatId]
        }
        const clearSession=rules=>{
          if(rules)for(const chatId of ids)delete rules['chat:'+chatId]
        }
        if(library.resources){
          draft.resources=structuredClone(library.resources)
          for(const group of Object.values(draft.resources))
            for(const item of [...(group.skills||[]),...(group.mcp||[])])clearSession(item.scopeRules)
        }
        if(library.pluginScopes){
          draft.pluginScopes=structuredClone(library.pluginScopes)
          for(const rules of Object.values(draft.pluginScopes))clearSession(rules)
        }
        draft.chats=library.chats.map(c=>chats.includes(c)?{...c,assistantId:target,assistantPrompt:undefined,
          sessionPermission:undefined,knowledgeOverride:undefined,
          assistantHistory:[...(c.assistantHistory||[]),{id,name:source.name,until:deleted.deletedAt}]}:c)
      }else{
        draft.chats=library.chats.filter(c=>!chats.includes(c))
        draft.trash=[...chats.map(c=>({id:randomUUID(),kind:'chat',mode:0,folder:c.folder,chats:[c],
          assistantRemoval:deleted.revision,deletedAt:deleted.deletedAt})),...(library.trash||[])]
      }
      const before={...library}
      Object.assign(library,draft)
      try{save()}catch(error){
        for(const k of Object.keys(draft))if(!Object.hasOwn(before,k))delete library[k]
        Object.assign(library,before)
        throw error
      }
      if(action==='trash')for(const key of ids)forgetSession(key)
      changed()
      return id
    },
    restoreAssistant({id,revision,name,withSessions=false,expected}){
      const old=find(library,id),before=library.assistants
      if(!old?.deleted||old.revision!==revision)throw Error('助手已在其他窗口更改，请刷新后再试')
      const restored={...old,name:name??old.name,revision:randomUUID()}
      restored.name=validate(restored).name
      if(restored.name==='默认助手'||before.some(a=>!a.deleted&&a.name===restored.name))
        throw Error('助手名称已存在，请修改名称后再恢复')
      delete restored.deleted
      delete restored.deletedAt
      library.assistants=before.map(a=>a===old?restored:a)
      const {chats,trash}=library
      try{
        if(withSessions){
          const items=trash.filter(t=>t.assistantRemoval===revision&&t.kind==='chat'&&t.chats.every(c=>!c.mode&&c.assistantId===id))
          const restoredChats=items.flatMap(t=>t.chats)
          if(!items.length||expected!==items.length||new Set([...chats,...restoredChats].map(c=>c.id)).size!==chats.length+restoredChats.length)throw Error('关联会话已变化，请刷新后重试')
          library.chats=[...restoredChats,...chats]
          library.trash=trash.filter(t=>!items.includes(t))
        }
        save()
      }catch(e){library.assistants=before;if(withSessions)Object.assign(library,{chats,trash});throw e}
      changed()
      return restored.id
    },
    organizeAssistants({order,op,id,target,group,name}){
      const before=library.assistants||[],list=before.filter(a=>!a.deleted)
      if(JSON.stringify(order)!==JSON.stringify(list.map(a=>a.revision)))throw Error('助手列表已变化，请刷新后再试')
      const update=(item,patch)=>{
        const value={...item,...patch}
        validate(value)
        return {...value,revision:randomUUID()}
      }
      if(op==='group'){
        if(!group||typeof name!=='string'||!list.some(a=>a.group===group))throw Error('请选择分组')
        if(name.trim()&&list.some(a=>a.group===name.trim()&&a.group!==group))throw Error('分组已存在')
        library.assistants=before.map(a=>!a.deleted&&a.group===group?update(a,{group:name.trim()}):a)
      }else{
        const a=list.find(x=>x.id===id),b=list.find(x=>x.id===target)
        if(!a||!['pin','move'].includes(op)||op==='move'&&(!b||a===b))throw Error('请选择助手')
        if(op==='pin')library.assistants=before.map(x=>x===a?update(x,{pinned:!a.pinned}):x)
        else{
          const next=before.filter(x=>x!==a)
          next.splice(before.indexOf(b),0,update(a,{group:b.group||'',pinned:!!b.pinned}))
          library.assistants=next
        }
      }
      try{save()}catch(error){library.assistants=before;throw error}
      changed()
    },
    copyAssistant({entry,bases='none'}){
      const original=assistant(entry.id)
      if(original.revision!==entry.revision)throw Error('助手已在其他窗口更改，请重新打开')
      if(!['none','share','clone'].includes(bases))throw Error('资料库复制方式无效')
      const draft={...library}
      function unique(label,limit,list){
        const used=new Set(list.map(x=>x.name))
        for(let i=1;;i++){
          const suffix=' · 副本'+(i===1?'':' '+i)
          let name=label
          while(name.length+suffix.length>limit)name=name.slice(0,-1)
          name=name.replace(/[\uD800-\uDBFF]$/,'')+suffix
          if(!used.has(name))return name
        }
      }
      const name=unique(entry.name.trim(),32,library.assistants)
      const id=edit(draft,()=>{},{...entry,id:null,name,pinned:false})
      const link='assistant:'+id,linked=b=>b.links.includes('assistant:'+original.id)
      const all=library.knowledgeBases||[]
      if(bases==='share')draft.knowledgeBases=all.map(b=>linked(b)?{...b,links:[...b.links,link]}:b)
      if(bases==='clone'){
        const notes=library.notes||[],copies=[],next=[...all]
        for(const source of all.filter(linked)){
          const base={id:randomUUID(),name:unique(source.name,80,next),links:[link]}
          next.push(base)
          for(const t of notes)if(t.doc&&t.scope==='kb:'+source.id)
            copies.push({...structuredClone(t),id:randomUUID(),scope:'kb:'+base.id})
        }
        draft.knowledgeBases=next
        if(copies.length)draft.notes=require('./document-retention.cjs').withinQuota(library,require('./memory.cjs').checked([...notes,...copies]))
      }
      const before={...library}
      Object.assign(library,draft)
      try{save()}catch(e){
        for(const k of ['assistants','knowledgeBases','notes'])if(Object.hasOwn(before,k))library[k]=before[k];else delete library[k]
        throw e
      }
      changed()
      return id
    },
    saveAssistant({entry,remove,override}){
      if(override&&mode()!==0)throw Error('请切换至聊天模式')
      const c=override&&findChat(override.id),previous=c?.assistantPrompt
      if(c){
        if(remove||!entry.id||entry.id!==c.assistantId||!entry.allowOverride||override.text!=null&&
          (typeof override.text!=='string'||override.text.length>100000))throw Error('当前会话不支持自定义提示词')
        c.assistantPrompt=override.text??undefined
      }
      let id
      try{id=edit(library,save,entry,remove)}
      catch(e){if(c)c.assistantPrompt=previous;throw e}
      changed()
      return id
    },
    bindAssistant({id,assistantId}){
      const c=findChat(id)
      if(c.mode||!c.assistantId||profile(library,c))throw Error('无法关联助手')
      if(assistantId)assistant(assistantId)
      changeChat(c,{assistantId:assistantId||'',assistantPrompt:undefined})
      changed()
    },
    async readAssistantPack(){
      const file=await pick('assistant')
      if(!file)return
      if(fs.statSync(file).size>32*1024*1024)throw Error('文件不能超过 32 MB')
      const raw=JSON.parse(fs.readFileSync(file,'utf8'))
      const items=raw?.format==='pi-assistants-v1'?packageRows(raw.items,raw.kind):packageRows(Array.isArray(raw)?raw:[raw],'migration')
      return items.map(a=>({entry:a,missing:!!a.model&&!modelInfo?.(a.model)}))
    },
    async writeAssistantPack({ids,revisions,kind}){
      const items=packageRows(ids.map((id,i)=>{
        const a=assistant(id)
        if(a.revision!==revisions[i])throw Error('助手已更新，请重新预览')
        return a
      }),kind)
      const data=JSON.stringify({format:'pi-assistants-v1',kind,items},null,2)
      if(Buffer.byteLength(data)>32*1024*1024)throw Error('导出超过 32 MB，请分批选择')
      const dest=await pick('destination')
      if(!dest)return
      const file='Pi-Assistants-'+Date.now()+'.json'
      fs.writeFileSync(path.join(dest,file),data,{flag:'wx'})
      return file
    },
    addAssistantPack(items){
      const before=library.assistants||[]
      const names=new Set(['默认助手',...before.filter(a=>!a.deleted).map(a=>a.name)])
      const rows=packageRows(items,'migration').map(a=>{
        if(names.has(a.name))throw Error('存在同名助手，请重新选择或修改名称')
        names.add(a.name)
        if(a.model&&!modelInfo?.(a.model))a.model=null
        return {...a,id:randomUUID(),revision:randomUUID()}
      })
      library.assistants=before.concat(rows)
      try{save()}catch(e){library.assistants=before;throw e}
      changed();return rows.length
    },
    async importAssistant(){
      const selected=await pick('assistant')
      if(!selected)return
      if(fs.statSync(selected).size>1024*1024)throw Error('助手文件不能超过 1 MB')
      return validate(JSON.parse(fs.readFileSync(selected,'utf8')))
    },
    async exportAssistant(raw){
      const a=validate(raw)
      const dest=await pick('destination')
      if(!dest)return
      const file='Pi-Assistant-'+Date.now()+'.json'
      fs.writeFileSync(path.join(dest,file),JSON.stringify(a,null,2),{flag:'wx'})
      return file
    }
  }
}
module.exports={sampling,generation,packageRows,actions,uuid,validate,find,profile,prompt,edit,merge,migrate}
