const {createHash}=require('node:crypto')
const scope=step=>step.mode?'mode:'+step.mode:'assistant:'+(step.assistantId||'default')
function options(s,readonly){
  if(!s?.auto)return []
  const list=[]
  const add=(id,label,config)=>list.push({id,label,config})
  if(s.search)add('search','网页搜索',s.search)
  if(s.read)add('read','读取网页正文',true)
  for(const t of s.skills||[])if(t.on)add('skill/'+t.id,'Skill · '+t.title,[t.title,t.body])
  for(const t of s.mcp||[])if(t.on)for(const tool of t.tools||[]){
    if(readonly&&!scopes.readonly(t,tool.title))continue
    if(!t.allowed?.includes(tool.title)||!tool.title||/[\s/]/.test(tool.title))continue
    add('mcp/'+t.id+'/'+tool.title,'MCP · '+(t.title||t.id)+' · '+tool.title,[t.url,t.command,t.args,t.secret,tool])
  }
  return list
}
const scopes=require('./extension-scopes.cjs')
function effective(library,step){
  const c={mode:step.mode||0,folder:step.folder,assistantId:step.assistantId}
  const base=library.resources?.[scope(c)]||{},policy=scopes.policy(library,c)
  if(policy==='manual'||policy==='inherit'&&!base.auto)return []
  const items=kind=>scopes.catalog(library,c,kind).filter(({item})=>scopes.allowed(item)).map(({item})=>({
    ...item,on:true,tools:item.tools?.filter(t=>scopes.allowed(item,t.title))
  }))
  const prefs=library.modeSettings?.[c.mode]||{}
  const search=prefs.webPolicy==='off'?null:[prefs.webPrimary||'bing',!!prefs.webFallback,base.search||'']
  return options({...base,search,auto:true,skills:items('skills'),mcp:items('mcp')},c.mode===1)
}
function catalog(library){
  const keys=new Set(['assistant:default','mode:1','mode:2',...Object.keys(library.resources||{}),
    ...(library.assistants||[]).filter(a=>!a.deleted).map(a=>'assistant:'+a.id)])
  const rows=c=>effective(library,c).map(({id,label})=>({id,label}))
  const entries=[...keys].map(key=>[key,rows(key.startsWith('mode:')?{mode:+key.slice(5)}:{assistantId:key.slice(10)})])
  for(const mode of [1,2])for(const folder of library.projectsByMode?.[mode]?.folders||[]){
    entries.push(['project:'+mode+':'+folder,rows({mode,folder})])
  }
  return Object.fromEntries(entries)
}
function clean(step){
  const ids=step.operations??[]
  if(!Array.isArray(ids)||ids.length>64||new Set(ids).size!==ids.length||
    ids.some(id=>typeof id!=='string'||!id||id.length>512||/\s/.test(id)))
    throw Error('请检查步骤所选的外部工具')
  return ids.length?{operations:[...ids]}:{}
}
function verify(library,step,bind=false){
  const ids=clean(step).operations
  if(!ids)return []
  const key=scope(step),list=effective(library,step)
  const values=ids.map(id=>{
    const entry=list.filter(t=>t.id===id)
    if(entry.length!==1)throw Error('步骤的外部工具不可用，请检查扩展授权并重新保存工作流')
    return entry[0]
  })
  const stamp=createHash('sha256').update(JSON.stringify([key,values])).digest('hex')
  if(bind)step.operationStamp=stamp
  else if(step.operationStamp!==stamp)throw Error('步骤的外部工具已变化，请核对后重新保存工作流')
  return ids
}
function allowed(services,operation){
  return !!services?.length&&(operation==='list'||services.some(s=>s.split(' ')[0]===operation))
}
module.exports={clean,catalog,verify,allowed,scope}
