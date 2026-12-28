// Keep registrations at their original location. Overrides refer to them, never copy secrets.
const {createHash}=require('node:crypto')
const scope=c=>c.mode?'mode:'+c.mode:'assistant:'+(c.assistantId||'default')
const context=c=>c.mode?c.folder?'project:'+c.mode+':'+createHash('sha256').update(c.folder).digest('hex'):null:scope(c)
const policy=(library,c)=>library.modeSettings?.[c.mode]?.resourcePolicy||'inherit'
function sources(library,kind){
  return Object.entries(library.resources||{}).flatMap(([home,s])=>(s[kind]||[]).map(item=>({home,item})))
}
function levels(c){
  return {mode:'mode:'+c.mode,context:context(c),session:c.id?'chat:'+c.id:null}
}
function resolve(c,home,item){
  const rules=item.scopeRules||{},keys=levels(c)
  let enabled=home==='plugin'||home===scope(c)&&!!item.on
  const values={}
  for(const [layer,key] of Object.entries(keys)){
    // Legacy assistant and project settings must never serve as global defaults.
    const value=key&&Object.hasOwn(rules,key)?rules[key]:null
    values[layer]=value
    if(typeof value==='boolean')enabled=value
  }
  return {...values,enabled:enabled&&!rules.disabled,disabled:!!rules.disabled}
}
function catalog(library,c,kind){
  return sources(library,kind).filter(({item,home})=>resolve(c,home,item).enabled)
}
function plugin(library,c,id){
  return !!c&&resolve(c,'plugin',{scopeRules:library.pluginScopes?.[id]}).enabled
}
function allowed(item,tool){
  return !item.manualOnly&&!item.manualTools?.includes(tool)
}
function readonly(item,tool){
  return !!item.command&&item.safeTools?.includes(tool)&&item.tools?.some(t=>t.title===tool&&t.readOnly===true)
}
function smart(item,tool){
  if(item.askAlways||!allowed(item,tool))return false
  return tool?readonly(item,tool):item.instructionsOnly===true
}
function view(library,c){
  const entries=[]
  for(const kind of ['skills','mcp','plugin']){
    const rows=kind==='plugin'?['computer-use','freefall'].map(id=>({home:'plugin',item:{id,
      title:id==='freefall'?'FreeFall':'电脑操作',scopeRules:library.pluginScopes?.[id]}})):sources(library,kind)
    for(const {home,item} of rows){
      entries.push({kind,home,id:item.id,title:item.title||item.url||item.id,...resolve(c,home,item),
        manual:!!item.manualOnly,ask:!!item.askAlways,instructions:!!item.instructionsOnly,
        tools:(item.tools||[]).map(t=>({name:t.title,manual:item.manualTools?.includes(t.title)||false,
          localRead:!!item.command&&!!t.readOnly,safe:item.safeTools?.includes(t.title)||false}))})
    }
  }
  return {entries,context:!!context(c),policy:policy(library,c)}
}
function change(library,c,{kind,home,key,layer,value,tool},persist){
  if(!['skills','mcp','plugin'].includes(kind))throw Error('扩展类型无效')
  const plugin=kind==='plugin'
  const t=plugin?{scopeRules:library.pluginScopes?.[key]}:library.resources?.[home]?.[kind]?.find(item=>item.id===key)
  if(!t||plugin&&!['computer-use','freefall'].includes(key)||![true,false,null].includes(value))throw Error('请重新打开扩展中心')
  const rules={...t.scopeRules},keys=levels(c),patch={scopeRules:rules}
  if(layer==='disabled')rules.disabled=!!value
  else if(Object.hasOwn(keys,layer)&&keys[layer]){
    if(value===null)delete rules[keys[layer]]
    else rules[keys[layer]]=value
  }else if(!plugin&&['manualOnly','askAlways'].includes(layer))patch[layer]=!!value
  else if(kind==='skills'&&layer==='instructionsOnly')patch.instructionsOnly=!!value
  else if(kind==='mcp'&&['manualTools','safeTools'].includes(layer)){
    const spec=t.tools?.find(x=>x.title===tool)
    if(!spec||layer==='safeTools'&&(!t.command||!spec.readOnly))throw Error('工具不符合本地只读条件')
    const names=new Set(t[layer])
    if(value)names.add(tool);else names.delete(tool)
    patch[layer]=[...names]
  }else throw Error('此范围不可用')
  if(plugin)persist('pluginScopes',{...library.pluginScopes,[key]:rules})
  else{
    const s=library.resources[home]
    persist('resources',{...library.resources,[home]:{...s,[kind]:s[kind].map(x=>x===t?{...x,...patch}:x)}})
  }
  return view(library,c)
}
module.exports={scope,policy,resolve,catalog,plugin,allowed,smart,readonly,view,change}
