// Extended configuration is always inside the password-protected backup.
const {validate,pending}=require('./workflows.cjs')
const {endpoint,github}=require('./studio.cjs')
const {localSpec}=require('./mcp-local.cjs')
const uuid=v=>typeof v==='string'&&/^[a-f0-9-]{36}$/i.test(v)
function check(condition){if(!condition)throw Error('工作资料格式无效')}
function snapshot({library:l,storage},restore){
  const data=structuredClone({knowledgeBases:l.knowledgeBases||[],notes:l.notes||[],workflows:l.workflows||[],resources:l.resources||{},
    generation:l.generation||{},systemPrompts:l.systemPrompts||require('./system-prompts.cjs').defaults})
  if(l.modePreferenceVersion)for(const p of Object.values(data.generation))delete p.fallback
  if(restore){
    data.portable=l.portable
    data.documentSources=structuredClone(l.documentSources||[])
    data.documentPolicies=structuredClone(l.documentPolicies||{})
    return data
  }
  const unpack=encoded=>storage.decryptString(Buffer.from(encoded,'base64'))
  for(const group of Object.values(data.resources)){
    for(const t of group.mcp)if(t.secret)t.secret=unpack(t.secret)
    delete group.log
  }
  for(const p of Object.values(data.generation))for(const field of ['params','headers'])if(p[field])p[field]=unpack(p[field])
  return data
}
function select(work,choices,projects,modes=[0,1,2]){
  if(!work)return work
  const out={...work}
  if(choices){
    if(choices.memory===false)out.notes=out.notes.filter(n=>n.doc)
    if(choices.knowledge===false){
      out.notes=out.notes.filter(n=>!n.doc)
      out.knowledgeBases=[]
    }
    if(choices.flows===false)out.workflows=[]
    if(choices.templates===false)delete out.templates
    if(choices.services===false){out.resources={};out.generation={}}
    if(choices.prompts===false)delete out.systemPrompts
  }
  if(out.systemPrompts&&modes.length!==3)out.systemPrompts=out.systemPrompts.map((s,i)=>modes.includes(i)?s:require('./system-prompts.cjs').defaults[i])
  if(modes.length!==3||projects){
    const allowed=s=>s?.startsWith('assistant:')?modes.includes(0):
      /^(project|mode):/.test(s)?modes.includes(Number(s.split(':')[1])):true
    const selected=projects&&new Set(projects.map(k=>{const [m,f]=JSON.parse(k);return 'project:'+m+':'+f}))
    const keep=s=>allowed(s)&&(!selected||!s?.startsWith('project:')||selected.has(s))
    out.knowledgeBases=(out.knowledgeBases||[]).flatMap(b=>{
      const links=b.links.filter(keep)
      return b.links.length&&!links.length?[]:[{...b,links}]
    })
    const bases=new Set(out.knowledgeBases.map(b=>'kb:'+b.id))
    out.notes=out.notes.filter(n=>n.scope?.startsWith('kb:')?bases.has(n.scope):keep(n.scope))
    out.resources=Object.fromEntries(Object.entries(out.resources||{}).filter(([k])=>keep(k)))
    out.workflows=out.workflows.filter(t=>t.steps.every(s=>modes.includes(s.mode)&&(!s.mode||keep('project:'+s.mode+':'+s.folder))))
  }
  return out
}
function prepare(ctx,next,raw,{overwrite,restore,modes=[0,1,2],projects},plan){
  const data=structuredClone(raw)
  if(restore){
    if(ctx.library.executions?.some(pending))throw Error('请先处理待恢复的工作流，再恢复配置')
    for(const t of data.workflows||[]){
      t.enabled=false
      for(const s of t.steps)if(s.tools==='full')s.tools='command'
    }
    if(data.documentSources)next.documentSources=data.documentSources
    if(data.documentPolicies)next.documentPolicies=data.documentPolicies
    for(const k of ['knowledgeBases','notes','generation','resources','systemPrompts','workflows'])next[k]=data[k]
    if(ctx.portable&&data.portable?.id!==ctx.library.portable?.id){
      for(const task of next.workflows)task.enabled=false
      if(data.portable)ctx.portable.restoreNotes?.(next.notes,data.portable)
    }
    return
  }
  const seal=text=>ctx.storage.encryptString(text).toString('base64')
  const provider=p=>p.startsWith('desktop-')&&plan?.ids.has(p.slice(8))?'desktop-'+plan.ids.get(p.slice(8)):p
  const merge=(local={},remote)=>overwrite?{...local,...remote}:{...remote,...local}
  function rows(local=[],incoming){
    const map=new Map(local.map(t=>[t.id,t]))
    for(const t of incoming){
      check(uuid(t.id))
      if(overwrite||!map.has(t.id))map.set(t.id,t)
    }
    return [...map.values()]
  }
  if(data.systemPrompts!==undefined){
    const prompts=require('./system-prompts.cjs').validate(data.systemPrompts)
    if(overwrite||!next.systemPrompts)next.systemPrompts=prompts.map((s,i)=>modes.includes(i)?s:
      (next.systemPrompts||require('./system-prompts.cjs').defaults)[i])
  }
  for(const b of data.knowledgeBases||[]){
    check(uuid(b.id)&&typeof b.name==='string'&&b.name.length<=80&&Array.isArray(b.links)&&b.links.every(l=>typeof l==='string'&&/^(mode:[012]$|assistant:|project:[12]:)/.test(l)))
    b.links=b.links.map(l=>{
      const m=/^project:([12]):(.+)$/s.exec(l)
      if(!m)return l
      const g=next.projectsByMode[m[1]]
      const folder=g.folders.find(f=>g.projectMeta[f]?.unlinked===m[2])
      return folder?'project:'+m[1]+':'+folder:l
    })
  }
  if(overwrite&&(modes.length<3||projects))for(const b of data.knowledgeBases||[]){
    const existing=next.knowledgeBases?.find(x=>x.id===b.id)
    if(existing)b.links=[...new Set([...existing.links,...b.links])]
  }
  next.knowledgeBases=rows(next.knowledgeBases,data.knowledgeBases||[])
  for(const n of data.notes){
    if(n.scope==='assistant:undefined')n.scope='assistant:'
    check(typeof n.body==='string'&&n.body.length<=200000&&typeof n.title==='string'&&
      (/^(global$|mode:[012]$|project:[12]:.|assistant:)/.test(n.scope)||n.doc&&next.knowledgeBases.some(b=>'kb:'+b.id===n.scope)))
    if(n.revisions!=null)check(Array.isArray(n.revisions)&&n.revisions.every(r=>typeof r?.title==='string'&&typeof r.body==='string'&&r.body.length<=200000&&Number.isFinite(r.at)))
    if(n.tags!=null)n.tags=require('./memory-admin.cjs').tags(n.tags)
    for(const r of n.revisions||[])if(r.sections!=null)check(Array.isArray(r.sections)&&r.sections.every(s=>Array.isArray(s)&&s.length===2&&s.every(t=>typeof t==='string'))&&r.sections.map(s=>s[1]).join('\n')===r.body)
    if(n.deletedAt!=null){
      check(Number.isFinite(n.deletedAt))
      n.importedHold=n.deletedAt
    }
    if(n.sections)check(n.sections.every(s=>Array.isArray(s)&&s.length===2&&s.every(t=>typeof t==='string')))
    const match=/^project:([12]):(.+)$/s.exec(n.scope)
    if(match){
      const g=next.projectsByMode[match[1]]
      const f=g.folders.find(f=>g.projectMeta[f]?.unlinked===match[2])
      if(f)n.scope='project:'+match[1]+':'+f
    }
  }
  next.notes=require('./document-retention.cjs').withinQuota(next,require('./memory.cjs').checked(rows(next.notes,data.notes)))
  const tasks=data.workflows.map(t=>{
    if(ctx.library.executions?.some(r=>r.taskId===t.id&&pending(r)))throw Error('请先处理待恢复的工作流')
    const task=validate(t)
    for(const step of task.steps){
      if(step.tools==='full')step.tools='command'
      step.model.provider=provider(step.model.provider)
    }
    check(['CNY','USD'].includes(t.currency))
    return {...task,id:t.id,currency:t.currency,revision:task.id}
  })
  next.workflows=rows(next.workflows,tasks)
  const resources={}
  for(const [key,s] of Object.entries(data.resources)){
    check(/^(mode:[12]|assistant:(default|[a-f0-9-]{36}))$/i.test(key))
    const skills=s.skills.map(t=>{
      check(uuid(t.id)&&typeof t.title==='string'&&typeof t.body==='string'&&t.body.length<=1048576)
      return {id:t.id,title:t.title,body:t.body,on:false,...(t.locked===true?{locked:true}:{}),source:t.source?github(t.source):undefined}
    })
    const mcp=s.mcp.map(t=>{
      check(uuid(t.id)&&(!t.secret||typeof t.secret==='string'))
      const spec=t.command?localSpec(t.command,t.args):{url:endpoint(t.url).href}
      return {...spec,id:t.id,title:String(t.title||''),on:false,allowed:[],secret:!t.command&&t.secret?seal(t.secret):''}
    })
    resources[key]={skills,mcp,auto:false,read:false,search:s.search?endpoint(s.search).href:''}
  }
  next.resources=merge(next.resources,resources)
  const generation={}
  for(const [key,p] of Object.entries(data.generation)){
    const [source,id]=JSON.parse(key)
    check(typeof source==='string'&&typeof id==='string')
    const out={pin:p.pin}
    for(const k of ['temperature','topP','output','topK','frequency','presence'])if(p[k]!=null){
      check(Number.isFinite(p[k]));out[k]=p[k]
    }
    if(p.stop){check(Array.isArray(p.stop)&&p.stop.every(t=>typeof t==='string'));out.stop=p.stop}
    if(p.usage===true)out.usage=true
    for(const k of ['headers','params'])if(p[k]){
      check(provider(source)===source&&typeof p.pin==='string')
      require('./parameters.cjs').validateJSON(p[k],k==='headers')
      out[k]=seal(p[k])
    }
    generation[JSON.stringify([provider(source),id])]=out
  }
  next.generation=merge(next.generation,generation)
}
module.exports={snapshot,prepare,select}
