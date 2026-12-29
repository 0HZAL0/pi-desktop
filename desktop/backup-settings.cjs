const fs=require('node:fs'),path=require('node:path')
const {createHash}=require('node:crypto')
const alerts=require('./reminders.cjs')
const {clean,cleanQuick}=require('./context-window.js')
const folderKey=folder=>createHash('sha256').update(folder.toLowerCase()).digest('hex')
function uiValues(input={}){
  const out={}
  for(const [key,value] of Object.entries(input)){
    if(key==='theme'&&['light','dark'].includes(value))out[key]=value
    if(/^sidebar\.fold\.[012]\.(pinned|projects|recent)-fold$/.test(key)&&['0','1'].includes(value))out[key]=value
    if(key==='pi.desktop.features.v1'){
      const values=JSON.parse(value)
      out[key]=JSON.stringify(Object.fromEntries(Object.entries(values).filter(([k,v])=>{
        if(k==='foldLines')return Number.isSafeInteger(v)&&v>0
        if(k==='modelRows'||k==='assistantRows')return Number.isInteger(v)&&v>=1&&v<=10
        return /^[a-z]+$/i.test(k)&&typeof v==='boolean'
      })))
    }
  }
  return out
}
function settings(ctx,ui){
  const {library:l,root,updater,catalog,toneFile}=ctx
  const {autoCheck,autoUpdate,intervalDays}=updater.status()
  const {auto,aliases}=catalog.status()
  // Trial consent is local to this installation.
  const insights=l.insights&&{...l.insights}
  if(insights)delete insights.continuity
  const state={ui:uiValues(ui),modeSettings:l.modeSettings,concurrency:l.concurrency??3,insights,attachmentMB:l.attachmentMB??5,reminders:alerts.preferences(l.reminders),
    updates:{autoCheck,autoUpdate,intervalDays},catalog:{auto,aliases},showPi:!!l.showPi,predictionModel:l.modePreferenceVersion?null:l.predictionModel??null,
    retentionRules:{guards:structuredClone(l.retentionGuards||{}),general:l.retention??0,modes:[0,1,2].map(i=>l.retentionByMode?.[i]??null),
      types:structuredClone(l.retentionTypes||{assistant:0,memory:0})},
    retention:[0,1,2].map(i=>l.retentionByMode?.[i]??l.retention??0),mode:l.lastWorkspace?.mode??0,
    lastModelByMode:l.lastModelByMode??{},efforts:l.efforts??{},quickWindows:cleanQuick(l.quickWindows),
    folders:l.projectsByMode.flatMap((g,mode)=>g.folders.filter(f=>f!==root).map(folder=>({mode,key:folderKey(folder),folded:!!g.projectMeta[folder]?.folded})))}
  if(l.reminderFile&&fs.existsSync(toneFile))state.tone={name:l.reminderFile,bytes:fs.readFileSync(toneFile).toString('base64')}
  return state
}
// Mode-scoped exports must not carry overrides from other modes.
function scopedSettings(source,modes){
  if(!Array.isArray(modes)||!modes.length||!modes.every(i=>[0,1,2].includes(i)))throw Error('迁移模式无效')
  const keep=(obj,mode=k=>Number(k))=>Object.fromEntries(Object.entries(obj||{}).filter(([k])=>modes.includes(mode(k))))
  const s=structuredClone(source)
  s.modeSettings=keep(s.modeSettings,k=>k==='-1'?modes[0]:Number(k))
  s.lastModelByMode=keep(s.lastModelByMode)
  s.efforts=keep(s.efforts,k=>JSON.parse(k)[0])
  s.folders=s.folders.filter(p=>modes.includes(p.mode))
  if(s.retentionRules)s.retentionRules.guards=keep(s.retentionRules.guards)
  if(s.retentionRules)s.retentionRules.modes=s.retentionRules.modes.map((v,i)=>modes.includes(i)?v:null)
  s.retention=s.retention.map((v,i)=>modes.includes(i)?v:0)
  if(!modes.includes(s.mode))s.mode=modes[0]
  if(s.insights?.windows?.modes)s.insights.windows.modes=keep(s.insights.windows.modes)
  for(const k of Object.keys(s.ui||{}))if(k.startsWith('sidebar.fold.')&&!modes.includes(Number(k.split('.')[2])))delete s.ui[k]
  return s
}
async function snapshot(ctx,opts){
  const out={settings:settings(ctx,opts.ui)}
  if(opts.includeWork||opts.restore)out.work=require('./backup-work.cjs').snapshot(ctx,opts.restore)
  if(out.work&&opts.templates!==undefined){
    const all=require('./backup-templates.cjs').clean(opts.templates)
    out.work.templates=opts.migration?require('./backup-templates.cjs').selected(all,opts.modes??[0,1,2]):all
  }
  if(opts.includeAssistants&&(!opts.migration||opts.modes?.includes(0)))out.assistants=(ctx.library.assistants||[]).filter(a=>opts.restore||!a.deleted)
  if(opts.includeProviders)Object.assign(out,await ctx.providers.backup(opts.includeKeys))
  return out
}
function preview(payload){
  if(!payload?.settings||payload.providers&&!Array.isArray(payload.providers)||payload.keys&&!Array.isArray(payload.keys))throw Error('软件配置格式无效')
  const list=payload.providers||[]
  return {work:payload.work?{notes:payload.work.notes.length,tasks:payload.work.workflows.length,templates:payload.work.templates?.length||0}:null,assistantCount:payload.assistants?.length||0,providers:list.map(p=>({name:p.name,protocol:p.protocol,url:p.url,models:p.models.length})),
    models:list.reduce((n,p)=>n+p.models.length,0),keys:payload.keys?.length||0,hasProviders:!!payload.providers}
}
function mergeUI(local,incoming){
  const key='pi.desktop.features.v1'
  const out={...incoming,...local}
  if(local[key]&&incoming[key])out[key]=JSON.stringify({...JSON.parse(incoming[key]),...JSON.parse(local[key])})
  return out
}
async function prepare(ctx,payload,opts,importedIds){
  const {library:l,providers,catalog,updater,root,toneFile,data,save}=ctx
  const {includeSettings,includeProviders,includeKeys,overwrite,restore}=opts
  if(!includeSettings&&!includeProviders&&!includeKeys&&!opts.includeAssistants&&!opts.includeWork)throw Error('请至少选择一项配置')
  if(includeProviders&&!payload.providers||includeKeys&&!payload.keys)throw Error('备份不包含所选内容')
  const plan=includeProviders||includeKeys?await providers.prepareImport(payload,opts):null
  const old=settings(ctx,opts.ui)
  const modes=payload.migrationModes??[0,1,2]
  const s=payload.migrationModes?scopedSettings(payload.settings,modes):payload.settings
  const unselected=(obj,mode=k=>Number(k))=>Object.fromEntries(Object.entries(obj||{}).filter(([k])=>!modes.includes(mode(k))))
  const ui=includeSettings?overwrite?uiValues(s.ui):mergeUI(old.ui,uiValues(s.ui)):null
  if(ui)for(const [k,v] of Object.entries(old.ui))if(k.startsWith('sidebar.fold.')&&!modes.includes(Number(k.split('.')[2])))ui[k]=v
  const next={...l}
  const provider=p=>p.startsWith('desktop-')&&plan?.ids.has(p.slice(8))?'desktop-'+plan.ids.get(p.slice(8)):p
  if(plan&&importedIds?.size){
    const remapChat=c=>{
      if(!importedIds.has(c.id))return c
      const copy={...c}
      if(c.selectedModel)copy.selectedModel={...c.selectedModel,provider:provider(c.selectedModel.provider)}
      if(c.quickWindows)copy.quickWindows=cleanQuick(c.quickWindows,provider)
      return copy
    }
    next.chats=l.chats.map(remapChat)
    next.trash=l.trash.map(t=>({...t,chats:t.chats.map(remapChat)}))
  }
  if(opts.includeAssistants&&modes.includes(0)){
    next.assistants=restore?payload.assistants:require('./assistants.cjs').merge(l.assistants||[],payload.assistants,overwrite)
    if(plan)next.assistants=next.assistants.map(a=>{
      const provider=a.model?.provider
      const mapped=provider?.startsWith('desktop-')&&plan.ids.get(provider.slice(8))
      return mapped?{...a,model:{...a.model,provider:'desktop-'+mapped}}:a
    })
  }
  if((opts.includeWork||restore)&&payload.work)require('./backup-work.cjs').prepare(ctx,next,payload.work,{...opts,modes},plan)
  let templates,skippedTemplates=[]
  if((opts.includeWork||restore)&&payload.work?.templates!==undefined){
    const tools=require('./backup-templates.cjs')
    if(restore)templates=tools.clean(payload.work.templates)
    else{
      const result=tools.apply(opts.templates||[],payload.work.templates,overwrite,modes)
      templates=result.templates
      skippedTemplates=result.skipped
    }
  }
  let audio,rules
  if(includeSettings){
    if(![0,1,2].includes(s.mode)||!Number.isInteger(s.attachmentMB)||s.attachmentMB<1||s.attachmentMB>100||
      !Array.isArray(s.retention)||s.retention.length!==3||s.retention.some(d=>![0,1,7,30].includes(d)))throw Error('配置内容无效')
    if(s.concurrency!=null){
      if(!Number.isInteger(s.concurrency)||s.concurrency<1||s.concurrency>6)throw Error('并发设置无效')
      if(overwrite||l.concurrency==null)next.concurrency=s.concurrency
    }
    if(overwrite||l.attachmentMB==null)next.attachmentMB=s.attachmentMB
    if(overwrite||l.showPi==null)next.showPi=!!s.showPi
    if((overwrite&&modes.length===3)||!l.lastWorkspace)next.lastWorkspace={mode:s.mode,folder:l.projectsByMode[s.mode].lastFolder||root}
    const rule=s.retentionRules,valid=v=>[0,1,7,30].includes(v)
    next.retentionByMode={...l.retentionByMode}
    if(rule){
      if(!valid(rule.general)||!Array.isArray(rule.modes)||rule.modes.length!==3||
        rule.modes.some(v=>v!==null&&!valid(v))||!rule.types||typeof rule.types!=='object'||Array.isArray(rule.types)||
        Object.entries(rule.types).some(([k,v])=>!['chat','project','assistant','memory'].includes(k)||v!==null&&!valid(v)))
        throw Error('回收站保留规则无效')
      // A partial import must not change global cleanup for unrelated modes.
      if(modes.length===3&&(overwrite||!l.retentionTypes&&!l.retention&&!Object.keys(next.retentionByMode).length)){
        next.retention=rule.general
        next.retentionTypes={...rule.types}
      }
    }
    for(const i of modes){
      if(!overwrite&&next.retentionByMode[i]!=null)continue
      const days=rule?rule.modes[i]:s.retention[i]
      if(days===null)delete next.retentionByMode[i]
      else next.retentionByMode[i]=days
    }
    next.retentionGuards={...l.retentionGuards}
    for(const i of modes){
      const guards={}
      for(const kind of ['chat','project','assistant','memory']){
        const from=rule?.guards?.[i]?.[kind]??rule?.types[kind]??s.retention[i]
        if(!valid(from))throw Error('迁移保护期限无效')
        const to=(next.retentionTypes||{assistant:0,memory:0})[kind]??next.retentionByMode[i]??next.retention??0
        const oldGuard=l.retentionGuards?.[i]?.[kind]
        if(!overwrite&&oldGuard!=null)guards[kind]=oldGuard
        if(to&&(!from||from>to)&&guards[kind]!==0)guards[kind]=from===0?0:Math.max(from,guards[kind]||0)
      }
      if(Object.keys(guards).length)next.retentionGuards[i]=guards
      else delete next.retentionGuards[i]
    }
    next.modeSettings=restore?{}:{...l.modeSettings}
    if(overwrite)for(const i of [-1,...modes])delete next.modeSettings[i]
    if(s.modeSettings){
      for(const i of [-1,0,1,2]){
        if(!s.modeSettings[i])continue
        const patch=require('./mode-settings.js').clean(i,s.modeSettings[i])
        for(const k of ['defaultModel','prediction','summaryModel','order','hidden','fallbacks']){
          const remap=m=>({...m,provider:provider(m.provider)})
          if(patch[k])patch[k]=Array.isArray(patch[k])?patch[k].map(remap):remap(patch[k])
        }
        if(patch.summaryModel)patch.summaryModel.pin=s.modeSettings[i].summaryModel.pin
        if(patch.prediction)patch.prediction.pin=s.modeSettings[i].prediction.pin
        next.modeSettings[i]=overwrite?patch:{...patch,...l.modeSettings?.[i]}
      }
    }
    // Preserve the legacy endpoint pin, even if a provider ID was remapped.
    const legacy=require('./preference-migration.cjs').legacy(JSON.parse(uiValues(s.ui)['pi.desktop.features.v1']||'{}'))
    const m=s.predictionModel
    if(m!=null){
      if(typeof m.provider!=='string'||typeof m.id!=='string'||typeof m.pin!=='string'||!/^[0-9a-f]{64}$/.test(m.pin))
        throw Error('输入预测模型配置无效')
      legacy.prediction={provider:provider(m.provider),id:m.id,pin:m.pin}
    }
    if(!l.modePreferenceVersion&&(overwrite||!Object.hasOwn(l,'predictionModel')))next.predictionModel=legacy.prediction??null
    if(Object.keys(legacy).length){
      next.modeSettings={...next.modeSettings}
      for(const i of modes){
        const explicit=s.modeSettings?.[i]?next.modeSettings[i]:overwrite?{}:l.modeSettings?.[i]
        next.modeSettings[i]={...legacy,...explicit}
      }
    }
    if(modes.includes(0)&&(opts.includeWork||restore)&&payload.work?.generation){
      const chat={...next.modeSettings[0]}
      require('./preference-migration.cjs').importFallbacks(chat,payload.work.generation,provider)
      if(Object.keys(chat).length)next.modeSettings[0]=chat
    }
    const models={},efforts={}
    for(const [mode,m] of Object.entries(s.lastModelByMode)){
      if(!/^[012]$/.test(mode)||typeof m?.provider!=='string'||typeof m.id!=='string')throw Error('模型偏好无效')
      models[mode]={provider:provider(m.provider),id:m.id}
    }
    for(const [key,v] of Object.entries(s.efforts)){
      const [mode,p,id]=JSON.parse(key)
      if(![0,1,2].includes(mode)||typeof p!=='string'||typeof id!=='string'||!['off','minimal','low','medium','high','xhigh','max'].includes(v.level))throw Error('思考强度配置无效')
      efforts[JSON.stringify([mode,provider(p),id])]={level:v.level}
    }
    // Older backups have no quick layer. On overwrite they must not inherit
    // local overrides that would mask the imported model rules.
    const quick=cleanQuick(s.quickWindows,provider)
    if(!overwrite){
      for(const k of Object.keys(l.insights?.windows?.models||{}))delete quick[k]
      Object.assign(quick,old.quickWindows)
    }
    next.quickWindows=quick
    if(s.insights){
      const incoming=require('./usage.cjs').prefs({...s.insights,continuity:l.insights?.continuity})
      const windows=clean(incoming.windows,provider)
      if(overwrite||!l.insights)next.insights={...incoming,windows}
      else if(s.insights.windows){
        const local=clean(l.insights.windows)
        next.insights={...l.insights,windows:{global:l.insights.windows?.global||windows.global,
          modes:{...windows.modes,...local.modes},models:{...windows.models,...local.models}}}
      }
    }
    if(overwrite&&modes.length<3&&next.insights?.windows){
      next.insights=structuredClone(next.insights)
      Object.assign(next.insights.windows.modes,unselected(l.insights?.windows?.modes))
    }
    next.lastModelByMode=overwrite?{...unselected(l.lastModelByMode),...models}:{...models,...l.lastModelByMode}
    next.efforts=overwrite?{...unselected(l.efforts,k=>JSON.parse(k)[0]),...efforts}:{...efforts,...l.efforts}
    if(overwrite||!l.reminders){
      next.reminders=alerts.preferences(s.reminders)
      if(s.tone){
        audio=Buffer.from(s.tone.bytes,'base64')
        if(audio.length>10485760||!audio.length)throw Error('提示音文件无效')
        next.reminderFile=path.basename(s.tone.name)
      }else{
        delete next.reminderFile
        if(next.reminders.tone==='custom')next.reminders.tone='soft'
      }
    }
    if(overwrite||!l.updates)next.updates={checkedAt:l.updates?.checkedAt,autoCheck:s.updates.autoCheck,autoUpdate:s.updates.autoUpdate,intervalDays:s.updates.intervalDays}
    const aliases=old.catalog.aliases
    rules=overwrite?s.catalog:{auto:fs.existsSync(path.join(data,'catalog-settings.json'))?old.catalog.auto:s.catalog.auto,
      aliases:aliases.concat(s.catalog.aliases.filter(a=>!aliases.some(b=>b.alias.toLowerCase()===a.alias.toLowerCase())))}
    next.projectsByMode=structuredClone(l.projectsByMode)
    for(const {mode,key,folded} of s.folders){
      if(![0,1,2].includes(mode))throw Error('侧栏设置无效')
      const g=next.projectsByMode[mode]
      const folder=g.folders.find(f=>f!==root&&folderKey(f)===key)
      if(folder&&(overwrite||g.projectMeta[folder]?.folded==null))
        g.projectMeta[folder]={...g.projectMeta[folder],folded:!!folded}
    }
  }
  function commit(){
    const before={...l},file=path.join(data,'providers.json')
    const files=[...(plan?[file]:[]),...(includeSettings?[toneFile]:[])].map(f=>[f,fs.existsSync(f)?fs.readFileSync(f):null])
    try{
      if(includeSettings){
        catalog.importSettings(rules)
        if(next.updates)updater.importSettings(next.updates)
        if(audio)fs.writeFileSync(toneFile,audio)
        else if(!next.reminderFile)fs.rmSync(toneFile,{force:true})
      }
      plan?.commit()
      if(!next.reminderFile)delete l.reminderFile
      Object.assign(l,next)
      save()
    }catch(error){
      for(const k of Object.keys(l))if(!Object.hasOwn(before,k))delete l[k]
      Object.assign(l,before)
      for(const [f,bytes] of files)if(bytes)fs.writeFileSync(f,bytes);else fs.rmSync(f,{force:true})
      if(includeSettings){catalog.importSettings(old.catalog);updater.importSettings(old.updates)}
      throw error
    }
    return {ui,...(templates?{templates,skippedTemplates}:{}),imported:plan?.imported||0,secrets:plan?.secrets||0,skipped:plan?.skipped||0}
  }
  return commit
}
module.exports={scopedSettings,uiValues,snapshot,prepare,preview}
