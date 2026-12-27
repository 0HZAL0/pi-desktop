const {createHash}=require('node:crypto')
const scope=step=>step.mode?'mode:'+step.mode:'assistant:'+(step.assistantId||'default')
function options(s,readonly){
  if(!s?.auto)return []
  const list=[]
  const add=(id,label,config)=>list.push({id,label,config})
  if(s.search)add('search','网页搜索',s.search)
  if(s.read)add('read','读取网页正文',true)
  for(const t of s.skills||[])if(t.on)add('skill/'+t.id,'Skill · '+t.title,[t.title,t.body])
  if(!readonly)for(const t of s.mcp||[])if(t.on)for(const tool of t.tools||[]){
    if(!t.allowed?.includes(tool.title)||!tool.title||/[\s/]/.test(tool.title))continue
    add('mcp/'+t.id+'/'+tool.title,'MCP · '+(t.title||t.id)+' · '+tool.title,[t.url,t.command,t.args,t.secret,tool])
  }
  return list
}
function catalog(library){
  return Object.fromEntries(Object.entries(library.resources||{}).map(([key,s])=>[
    key,options(s,key==='mode:1').map(({id,label})=>({id,label}))
  ]))
}
function clean(step){
  const ids=step.operations??[]
  if(!Array.isArray(ids)||ids.length>64||new Set(ids).size!==ids.length||
    ids.some(id=>typeof id!=='string'||!id||id.length>512||/\s/.test(id)||step.mode===1&&id.startsWith('mcp/')))
    throw Error('请检查步骤所选的外部工具')
  return ids.length?{operations:[...ids]}:{}
}
function verify(library,step,bind=false){
  const ids=clean(step).operations
  if(!ids)return []
  const key=scope(step),list=options(library.resources?.[key],step.mode===1)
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
