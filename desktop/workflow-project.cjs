const fs=require('node:fs'),path=require('node:path')
const {createHash}=require('node:crypto')
function targets(library,root){
  const out=[]
  for(const mode of [1,2]){
    const group=library.projectsByMode?.[mode]
    for(const folder of group?.folders||[]){
      const meta=group.projectMeta?.[folder]
      if(folder!==root&&!meta?.unlinked&&!meta?.archivedAt)out.push({mode,folder,name:meta?.title||path.basename(folder)})
    }
  }
  return out
}
function check(library,root,step,bind=false,identity){
  const epoch=requireFull(library,step,identity)
  if(step.tools==='full'){
    if(bind)step.fullEpoch=epoch
    else if(step.fullEpoch!==epoch)throw Object.assign(Error('完全访问曾被撤销，请重新确认工作流'),{code:'WORKFLOW_PERMISSION'})
  }
  require('./workflow-resources.cjs').verify(library,step,bind)
  if(step.knowledge){
    const owner={mode:step.mode||0,folder:step.folder||root,assistantId:step.assistantId}
    if(!require('./knowledge-bases.cjs').list(library,owner,root).some(b=>b.id===step.knowledge&&b.enabled))
      throw Error('所选知识库未关联到此步骤，请重新选择')
  }
  if(!step.mode)return
  const {mode,folder}=step
  if(!targets(library,root).some(p=>p.mode===mode&&p.folder===folder))throw Error('工作流项目不可用，请重新选择')
  let real,stat
  try{
    real=fs.realpathSync.native(folder)
    stat=fs.statSync(real,{bigint:true})
    if(!stat.isDirectory())throw Error()
  }catch{throw Error('工作流项目已离线，请检查目录')}
  const stamp=createHash('sha256').update(JSON.stringify([mode,real,String(stat.dev),String(stat.ino)])).digest('hex')
  if(bind)step.projectStamp=stamp
  else if(step.projectStamp!==stamp)throw Error('工作流项目已变化，请重新保存并确认')
  return process.platform==='win32'?real.toLowerCase():real
}
function clean(step){
  const {mode=0,folder,tools=mode?'read':'none',assistantId}=step
  if(![0,1,2].includes(mode)||!['read','none','edit','command','full'].includes(tools)||
    (mode!==2&&['edit','command','full'].includes(tools))||(!mode&&tools!=='none')||
    (mode&&(assistantId||!folder||typeof folder!=='string'||!path.isAbsolute(folder))))throw Error('请检查步骤模式、项目和工具权限')
  const interactive=step.interactive??[]
  if(!Array.isArray(interactive)||interactive.length>2||new Set(interactive).size!==interactive.length||
    interactive.some(name=>mode===1||!['browser_use','computer_use'].includes(name)))throw Error('步骤交互工具无效')
  return {...(interactive.length?{interactive:[...interactive]}:{}),...(mode?{mode,folder,tools}:{}),...require('./workflow-resources.cjs').clean(step)}
}
function requireFull(library,step,identity){
  if(step.tools!=='full')return
  const {project,value}=require('./changes.cjs').permissionFor({folder:step.folder},library.permissions,identity)
  if(step.mode!==2||value!=='full'||library.fullScope?.[project]!==true)
    throw Object.assign(Error('项目未开启完全访问，请先在该项目确认权限，或改为逐次审批'),{code:'WORKFLOW_PERMISSION'})
  return library.fullEpoch?.[project]||'initial'
}
function verifyGrant(library,chat,grant,identity,root){
  if(grant?.tools!=='full'||chat?.mode!==2||chat.folder!==grant.folder||!chat.sessionPermission?.crossDirectory||
    require('./changes.cjs').permissionFor(chat,library.permissions,identity).value!=='full')
    throw Object.assign(Error('完全访问已失效，工作流已停止'),{code:'WORKFLOW_PERMISSION'})
  // Reuse the dispatch check without rebinding. A path can point to a different
  // project by the time the next tool call arrives, even with the same grant epoch.
  try{check(library,root,grant,false,identity)}
  catch(error){throw Object.assign(error,{code:'WORKFLOW_PERMISSION'})}
}
module.exports={targets,clean,check,requireFull,verifyGrant}

// Check both advertised tools and actual calls. A model may emit a disabled name.
function allowed(mode,tools,name){
  if(![1,2].includes(mode)||!['read','edit','command','full'].includes(tools))return false
  if(['read','find','ls','grep'].includes(name))return true
  return mode===2&&(['edit','write'].includes(name)?tools!=='read':name==='bash'&&['command','full'].includes(tools))
}
function guard(root,mode,tools,name,input){
  if(!allowed(mode,tools,name))return '本步骤未启用此工具'
  if(mode===2&&tools==='full')return null
  if(['read','find','ls','grep'].includes(name)){
    const file=input?.path??'.'
    if(typeof file!=='string'||!file||file.startsWith('~')||file.startsWith('@'))return '请选择项目内的路径'
    const base=path.resolve(root),target=path.resolve(base,file)
    if(target===base)return name==='read'?'请选择项目内的文件':null
    try{require('./changes.cjs').resolve(base,file)}
    catch{return '工作流只能读取当前项目内的文件'}
  }
  return null
}
module.exports.allowed=allowed
module.exports.guard=guard
