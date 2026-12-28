// Independent encrypted exchange. Keep only content hashes as local merge ancestors.
const fs=require('node:fs'),path=require('node:path')
const {createHash,randomUUID}=require('node:crypto')
const {pack,unpack}=require('./backup-format.cjs')
const assistants=require('./assistants.cjs'),templates=require('./backup-templates.cjs')
const flows=require('./workflows.cjs')
const types=['assistants','templates','workflows']
const hash=v=>createHash('sha256').update(Buffer.isBuffer(v)?v:JSON.stringify(v)).digest('hex')
const kind='pi-work-sync-v1'
const key=(type,t)=>type==='templates'?String(t.scope)+':'+t.id.toLowerCase():t.id
function clean(type,items){
  if(!Array.isArray(items)||items.length>2000)throw Error('同步列表无效或超过 2000 条')
  if(type==='templates')return templates.clean(items)
  const ids=new Set()
  return items.map(item=>{
    if(!assistants.uuid(item?.id)||ids.has(item.id))throw Error('同步项目标识无效或重复')
    ids.add(item.id)
    if(type==='assistants')return {...assistants.validate(item),id:item.id}
    const task=flows.validate(item)
    for(const step of task.steps){
      delete step.interactive
      if(step.tools==='full')step.tools='command'
      if(typeof step.model.id!=='string'||typeof step.model.provider!=='string'||
        step.model.name!=null&&typeof step.model.name!=='string'||step.assistantId&&!assistants.uuid(step.assistantId))
        throw Error('请检查工作流的模型或助手')
    }
    return {...task,id:item.id,currency:item.currency==='USD'?'USD':'CNY'}
  })
}
function localRows(library,type,raw){
  return clean(type,type==='templates'?JSON.parse(raw||'[]'):(library[type]||[]).filter(t=>!t.deleted))
}
function read(file){
  const stat=fs.lstatSync(file,{throwIfNoEntry:false})
  if(!stat)return
  if(!stat.isFile()||stat.size>32*1024*1024)throw Error('同步文件无效或超过 32 MB')
  const bytes=fs.readFileSync(file)
  if(bytes[5]!==1)throw Error('工作资料必须使用加密同步文件')
  return bytes
}
function indexed(type,rows){return new Map(rows.map(t=>[key(type,t),t]))}
function name(t){return t?.name||t?.id}
function describe(type,item){
  if(!item)return ''
  if(type==='templates')return item.body
  if(type==='assistants')return item.text
  return item.steps.map((s,i)=>(i+1)+'. '+s.message).join('\n')
}
async function preview(library,dir,{selection,password,raw}){
  if(typeof password!=='string'||password.length<8||password.length>512)throw Error('同步密码需为 8 至 512 位')
  if(!Array.isArray(selection)||!selection.length||selection.some(t=>!types.includes(t)))throw Error('请选择要加密同步的资料')
  const file=path.join(dir,kind+'.piconfig')
  const bytes=read(file)
  const payload=bytes?(await unpack(bytes,kind,password)).payload.work:{}
  if(!payload||typeof payload!=='object')throw Error('同步文件无效')
  const remote={},local={},diff=[]
  const base=library.workSync?.dir===dir?library.workSync.base:{}
  for(const type of types){
    remote[type]=clean(type,payload[type]??[])
    if(!selection.includes(type))continue
    local[type]=localRows(library,type,raw)
    const a=indexed(type,local[type]),b=indexed(type,remote[type])
    for(const id of new Set([...a.keys(),...b.keys()])){
      const k=type+':'+id,x=a.get(id),y=b.get(id)
      const left=x&&hash(x),right=y&&hash(y),prior=base?.[k]
      if(left===right)continue
      // An absent copy is never a silent delete.
      const collision=type==='assistants'&&(!x||!y)&&[...a.values(),...b.values()].some(t=>t.id!==id&&t.name===(x||y).name)
      const direction=!x?'pull':!y?'push':prior===left?'pull':prior===right?'push':'conflict'
      diff.push({key:k,type,id,collision,direction,local:name(x),remote:name(y),missing:!x||!y,
        ...(x&&y?{left:describe(type,x),right:describe(type,y)}:{})})
    }
  }
  return {prior:hash([library.assistants,library.workflows,library.workSync]),file,dir,selection:types.filter(t=>selection.includes(t)),password,bytes,local,remote,diff,base,token:randomUUID()}
}
function copy(type,row,rows){
  const field=type==='templates'?'id':'name'
  for(let n=1;n<=5000;n++){
    const suffix=type==='templates'?'_副本'+n:' 副本'+n
    const value=Array.from(row[field]).slice(0,(type==='workflows'?70:32)-suffix.length).join('')+suffix
    if(rows.some(t=>t[field].toLowerCase()===value.toLowerCase()))continue
    return type==='templates'?{...row,id:value,shortcut:'',tools:[]}:{...row,id:randomUUID(),name:value}
  }
  throw Error('无法创建不重名的副本')
}
async function apply(library,save,plan,{choices={},raw},busy=()=>false){
  const {dir,file,selection,bytes,base,password,diff,local}=plan
  const remote=structuredClone(plan.remote),patch={},nextBase={...base},deferred={}
  let pushed=0,pulled=0,result
  for(const type of selection){
    const a=indexed(type,local[type]),b=indexed(type,remote[type]),incoming=[]
    for(const item of diff.filter(t=>t.type===type)){
      const {id,key:k}=item
      const choice=choices[k]||item.direction
      if(choice==='skip')continue
      if(item.collision&&choice==='pull'&&!a.has(id)){
        const counterpart=diff.find(t=>t.type===type&&t.local===item.remote&&t.missing)
        if(!counterpart||(choices[counterpart.key]||counterpart.direction)!=='push')
          throw Error('同名助手需同时保留两份，或先重命名本机助手')
        const row={...copy(type,b.get(id),[...a.values(),...b.values()]),id}
        a.set(id,row);b.set(id,row);incoming.push(row);pulled++;pushed++
      }else if(choice==='both'&&a.has(id)&&b.has(id)){
        const extra=copy(type,b.get(id),[...a.values(),...b.values()])
        a.set(key(type,extra),extra);b.set(key(type,extra),extra)
        incoming.push(extra);pulled++
        b.set(id,a.get(id));pushed++
      }else if(choice==='push'&&a.has(id)){b.set(id,a.get(id));pushed++}
      else if(choice==='pull'&&b.has(id)){incoming.push(b.get(id));a.set(id,b.get(id));pulled++}
      else throw Error('请为每个冲突项选择处理方式')
    }
    if(type==='assistants'){
      const names=[...b.values()].map(t=>t.name)
      if(new Set(names).size!==names.length)throw Error('目录里已有同名助手，请同时保留两份，或先重命名本机助手')
    }
    remote[type]=clean(type,[...b.values()])
    const delayed=new Set(type==='templates'?incoming.map(t=>key(type,t)):[])
    for(const [id,t] of a)if(b.has(id)&&hash(t)===hash(b.get(id))){
      const target=delayed.has(id)?deferred:nextBase
      if(target===deferred)delete nextBase[type+':'+id]
      target[type+':'+id]=hash(t)
    }
    if(!incoming.length)continue
    if(type==='templates'){
      const merged=templates.apply(local.templates,incoming,true)
      if(merged.skipped.length)throw Error('模板范围或快捷键冲突，请先在本地调整或跳过相关项')
      result=merged.templates
    }else if(type==='assistants'){
      if(incoming.some(t=>library.assistants?.some(v=>v.id===t.id&&v.deleted)))throw Error('同标识助手已删除，请先处理本地助手')
      patch.assistants=assistants.merge(library.assistants||[],incoming,true)
      const affected=new Set(incoming.map(t=>t.id))
      patch.workflows=(library.workflows||[]).map(task=>{
        if(!task.steps.some(s=>affected.has(s.assistantId)))return task
        if(library.executions?.some(r=>r.taskId===task.id&&flows.pending(r)))throw Error('该助手有待恢复的工作流，请先处理')
        return {...task,enabled:false,revision:randomUUID()}
      })
    }else{
      const tasks=[...(patch.workflows||library.workflows||[])]
      for(const t of incoming){
        if(library.executions?.some(r=>r.taskId===t.id&&flows.pending(r)))throw Error('请先处理待恢复的工作流')
        const row={...t,enabled:false,revision:randomUUID()}
        const i=tasks.findIndex(v=>v.id===row.id)
        if(i<0)tasks.push(row)
        else tasks[i]=row
      }
      patch.workflows=tasks
    }
  }
  const output=pushed||!bytes?await pack(kind,{work:remote},password):null
  if(output&&output.length>32*1024*1024)throw Error('加密资料超过 32 MB')
  if(busy())throw Error('请在任务结束后再同步')
  if(hash([library.assistants,library.workflows,library.workSync])!==plan.prior||fs.realpathSync(dir)!==dir||hash(read(file)||'')!==hash(bytes||'')||
    selection.some(t=>hash(localRows(library,t,raw))!==hash(local[t]))||
    hash(library.workSync?.dir===dir?library.workSync.base||{}:{})!==hash(base||{}))
    throw Error('资料已变化，请重新预览')
  patch.workSync={dir,selection,base:nextBase}
  const previous=Object.fromEntries(Object.keys(patch).map(k=>[k,library[k]]))
  const temp=file+'.'+randomUUID()+'.tmp'
  let wrote=false
  try{
    if(output){
      fs.writeFileSync(temp,output,{mode:0o600,flag:'wx',flush:true})
      if(hash(read(file)||'')!==hash(bytes||''))throw Error('目录已更新，请重新预览')
      fs.renameSync(temp,file);wrote=true
    }
    Object.assign(library,patch)
    save()
  }catch(error){
    for(const [k,v] of Object.entries(previous))if(v===undefined)delete library[k];else library[k]=v
    if(wrote&&read(file)?.equals(output)){
      if(!bytes)fs.unlinkSync(file)
      else{fs.writeFileSync(temp,bytes,{mode:0o600,flag:'wx',flush:true});fs.renameSync(temp,file)}
    }
    throw error
  }finally{fs.rmSync(temp,{force:true})}
  const ack=result?{record:patch.workSync,deferred,expected:hash(result)}:undefined
  return {pushed,pulled,templates:result,ack}
}
function acknowledge(library,save,ack,raw){
  if(!ack||library.workSync!==ack.record||hash(templates.clean(JSON.parse(raw||'[]')))!==ack.expected)
    throw Error('本地模板已变化，请重新核对')
  library.workSync={...ack.record,base:{...ack.record.base,...ack.deferred}}
  try{save()}catch(e){library.workSync=ack.record;throw e}
}
module.exports={preview,apply,acknowledge}
