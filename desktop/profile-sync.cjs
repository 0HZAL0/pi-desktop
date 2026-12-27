// Explicitly selected non-sensitive preferences only. The common ancestor stays on this device.
const fs=require('node:fs'),path=require('node:path')
const {randomUUID,createHash}=require('node:crypto')
const settings=require('./mode-settings.js')
const groups={
  appearance:['wheel','layout','density','font','mono','size','codeSize','accent','darkAccent','theme','shortcuts'],
  model:['effort','order','hidden','advanced','temperature','topP','output'],
  input:['send','during'],reading:['density','width','follow','reasoning','log','foldTools','tokens','speed','cost'],
  code:['codeFold','lineNumbers','codeWrap','syntax','codeTheme'],tools:['quickTools']
}
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
function validate(selection){
  const scopes=[...new Set(selection.scopes)],categories=[...new Set(selection.categories)]
  if(!scopes.every(i=>[-1,0,1,2].includes(i))||!categories.every(k=>Object.hasOwn(groups,k))||
    !(scopes.includes(-1)&&categories.includes('appearance')||scopes.some(i=>i>=0)&&categories.some(k=>k!=='appearance')))
    throw Error('请至少选择一个有效同步范围和分类')
  return {scopes,categories}
}
function keys(selection){
  const {scopes,categories}=validate(selection),out=[]
  for(const i of scopes)for(const g of categories)if((i===-1)===(g==='appearance'))
    for(const k of groups[g])out.push([i,k,i+':'+k])
  return out
}
function read(dir){
  const file=path.join(dir,'pi-mode-preferences-v1.json')
  const stat=fs.lstatSync(file,{throwIfNoEntry:false})
  if(!stat)return {file,remote:{}}
  if(!stat.isFile()||stat.size>1048576)throw Error('同步文件无效')
  const raw=fs.readFileSync(file,'utf8'),data=JSON.parse(raw)
  if(data.version!==1||!data.profiles||typeof data.profiles!=='object')throw Error('同步版本不兼容')
  const remote={}
  for(const [i,name] of keys({scopes:[-1,0,1,2],categories:Object.keys(groups)})){
    const v=data.profiles[i]
    if(v&&Object.hasOwn(v,name)){
      remote[i]??={}
      Object.assign(remote[i],settings.clean(i,{[name]:v[name]}))
    }
  }
  return {file,remote,raw}
}
function plan(dir,selection,library){
  const {file,remote,raw}=read(dir)
  const prior=library.profileSync
  const base=prior?.dir===dir?prior.base||{}:{}
  const local=library.modeSettings||{},diff=[]
  for(const [i,k,key] of keys(selection)){
    const a=local[i]?.[k],b=remote[i]?.[k],was=base[key]
    if(equal(a,b))continue
    const direction=raw===undefined?'push':equal(was,a)?'pull':equal(was,b)?'push':'conflict'
    diff.push({i,k,key,local:a,remote:b,direction})
  }
  const revision=createHash('sha256').update(JSON.stringify([selection,base,local,raw])).digest('hex')
  return {file,revision,diff,exists:raw!==undefined}
}
function merge(dir,selection,library,save,{revision,choices={},auto=false,background=false}={}){
  if(fs.realpathSync(dir)!==dir)throw Error('同步目录已变化，请重新选择')
  const snapshot=plan(dir,selection,library)
  if(revision&&revision!==snapshot.revision)throw Error('同步内容已变化，请重新预览')
  if(background&&!snapshot.exists)throw Error('共享文件已移走，自动同步暂停')
  const {file,remote,raw}=read(dir)
  const prior=library.profileSync,profiles=structuredClone(library.modeSettings||{})
  const base=prior?.dir===dir?{...prior.base}:{}
  const changes=new Map(snapshot.diff.map(t=>[t.key,t]))
  let pulled=0,pushed=0,conflicts=0
  for(const [i,k,key] of keys(selection)){
    const item=changes.get(key)
    let dir=item?.direction
    if(dir==='conflict'){
      if(!['push','pull'].includes(choices[key])){
        if(!background)throw Error('请为每个冲突项选择保留值')
        conflicts++;continue
      }
      dir=choices[key]
    }
    if(dir==='pull'){
      profiles[i]??={}
      if(item.remote===undefined)delete profiles[i][k]
      else profiles[i][k]=item.remote
      pulled++
    }else if(dir==='push'){
      remote[i]??={}
      if(item.local===undefined)delete remote[i][k]
      else remote[i][k]=item.local
      pushed++
    }
    if(profiles[i]?.[k]!==undefined)base[key]=structuredClone(profiles[i][k])
    else delete base[key]
  }
  const next={dir,...validate(selection),base,auto:!!auto}
  if(background&&!pulled&&!pushed&&equal(prior?.base,base))return {pulled,pushed,conflicts}
  const temp=file+'.'+randomUUID()+'.tmp'
  const before=library.modeSettings
  let wrote=false
  try{
    if(pushed||!snapshot.exists){
      const payload=JSON.stringify({version:1,profiles:remote})
      if(Buffer.byteLength(payload)>1048576)throw Error('同步配置超过 1 MB')
      fs.writeFileSync(temp,payload,{flag:'wx',mode:0o600,flush:true})
    }
    if(snapshot.revision!==plan(dir,selection,library).revision)throw Error('同步文件已更新，请重新核对')
    if(pushed||!snapshot.exists){
      fs.renameSync(temp,file);wrote=true
    }
    library.modeSettings=profiles;library.profileSync=next
    save()
  }catch(error){
    if(before===undefined)delete library.modeSettings;else library.modeSettings=before
    if(prior===undefined)delete library.profileSync;else library.profileSync=prior
    if(wrote){
      const now=read(dir)
      if(now.raw===JSON.stringify({version:1,profiles:remote})){
        if(raw===undefined)fs.unlinkSync(file)
        else{fs.writeFileSync(temp,raw,{flag:'wx',mode:0o600});fs.renameSync(temp,file)}
      }
    }
    throw error
  }finally{fs.rmSync(temp,{force:true})}
  return {pulled,pushed,conflicts}
}
module.exports={plan,merge,validate}
