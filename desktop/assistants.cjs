const {randomUUID}=require('node:crypto')
const fs=require('node:fs'),path=require('node:path')
const uuid=id=>typeof id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)
const levels=['off','low','medium','high','xhigh','max']
function validate(raw){
  const name=typeof raw?.name==='string'?raw.name.trim():''
  if(/[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)||!name.replace(/[\p{Cf}\s]/gu,'')||Array.from(name).length>32)throw Error('请输入 1–32 个字符的助手名称')
  const {avatar='',text='',enabled=true,allowOverride=false,model=null,level=''}=raw
  if(typeof avatar!=='string'||avatar.length>131072||avatar&&!/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(avatar)&&
    !(avatar.length<=32&&/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(avatar)&&[...new Intl.Segmenter().segment(avatar)].length===1))
    throw Error('请使用单个 Emoji 或裁剪后的头像')
  if(typeof text!=='string'||text.length>100000||typeof enabled!=='boolean'||typeof allowOverride!=='boolean')throw Error('助手提示词无效或超过 10 万字符')
  if(model!==null&&(typeof model?.id!=='string'||typeof model.provider!=='string')||level!==''&&!levels.includes(level))throw Error('助手模型配置无效')
  return {name,avatar,text,enabled,allowOverride,model:model?{provider:model.provider,id:model.id}:null,level}
}
function find(l,id){return id&&l.assistants?.find(a=>a.id===id)}
function profile(l,c){return c?.mode===0?find(l,c.assistantId):null}
function prompt(l,c,fallback){
  if(c.mode!==0||!c.assistantId)return fallback
  const a=profile(l,c)
  if(!a)throw Error('请先为此会话选择一个本地助手')
  if(!a.enabled)return ''
  if(a.allowOverride&&typeof c.assistantPrompt==='string')return c.assistantPrompt
  return a.text.trim()?a.text:''
}
function edit(l,save,raw,remove=false){
  const list=l.assistants||[],old=find(l,raw.id)
  if(raw.id&&(!old||old.deleted||old.revision!==raw.revision))throw Error('助手已在其他窗口更改，请重新打开')
  if(remove&&!old)throw Error('无法删除默认助手')
  if(remove&&(l.workflows||[]).some(t=>t.steps.some(s=>s.assistantId===old.id)))throw Error('请先编辑引用此助手的工作流，再删除助手')
  const entry=remove?{...old,deleted:true}:{...validate(raw),id:old?.id||randomUUID()}
  entry.revision=randomUUID()
  if(!remove&&(entry.name==='默认助手'||list.some(a=>!a.deleted&&a.id!==entry.id&&a.name===entry.name)))throw Error('助手名称已存在')
  const before=l.lastAssistant
  if(remove&&before===entry.id)l.lastAssistant=''
  // Keep deleted profiles only while referenced by a live, archived or trashed chat.
  const used=()=>l.chats.some(c=>c.assistantId===entry.id)||l.trash.some(t=>t.chats.some(c=>c.assistantId===entry.id))
  l.assistants=old?list.flatMap(a=>a!==old?[a]:remove&&!used()?[]:[entry]):list.concat(entry)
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
function actions({library,save,pick,changed,findChat,changeChat,mode}){
  function assistant(id){
    const a=find(library,id)
    if(!a||a.deleted)throw Error('未找到助手')
    return a
  }
  return {
    assistant,
    saveAssistant({entry,remove,override}){
      if(mode()!==0)throw Error('请切换至聊天模式')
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
module.exports={actions,uuid,validate,find,profile,prompt,edit,merge,migrate}
