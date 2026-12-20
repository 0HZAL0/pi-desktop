const path=require('node:path'),fs=require('node:fs/promises')
async function size(file){
  let info
  try{info=await fs.lstat(file)}catch(e){if(e.code==='ENOENT')return 0;throw e}
  if(info.isSymbolicLink())return 0
  if(info.isFile())return info.size
  if(!info.isDirectory())return 0
  let total=0
  for(const item of await fs.readdir(file))total+=await size(path.join(file,item))
  return total
}
async function report(data,portable){
  const paths={'会话':'sessions','配置与资料':'library.json','检查点':'checkpoints','本地恢复点':'restore-points','用量记录':'usage.sqlite','更新缓存':'updates'}
  const rows=[]
  for(const [label,dir] of Object.entries(paths))rows.push([label,await size(path.join(data,dir))])
  if(portable){
    for(const dir of await fs.readdir(portable.data)){
      if(!/^python(?:-[a-f0-9-]{36})?$/.test(dir))continue
      const folder=path.join(portable.data,dir)
      if((await fs.lstat(folder)).isSymbolicLink())continue
      rows.push([dir==='python'?'Python 公共依赖':'项目依赖 '+dir.slice(7,15),await size(path.join(folder,'Python313'))])
      rows.push(['pip 缓存 '+(dir==='python'?'公共':dir.slice(7,15)),await size(path.join(folder,'cache'))])
    }
  }
  const space=await fs.statfs(data)
  return {rows,free:space.bavail*space.bsize}
}
// Cache roots come only from the portable layout. Never traverse junctions.
async function clearPip(portable){
  if(!portable)throw Error('仅可清理便携版缓存')
  const targets=[]
  for(const name of await fs.readdir(portable.data)){
    if(!/^python(?:-[a-f0-9-]{36})?$/.test(name))continue
    const folder=path.join(portable.data,name)
    if(!(await fs.lstat(folder)).isDirectory())continue
    const root=path.join(folder,'cache')
    const stat=await fs.lstat(root).catch(e=>{if(e.code!=='ENOENT')throw e})
    if(!stat?.isDirectory())continue
    for(const entry of await fs.readdir(root,{withFileTypes:true})){
      if(entry.isDirectory()&&['http','http-v2','wheels','selfcheck'].includes(entry.name))targets.push(path.join(root,entry.name))
    }
  }
  for(const target of targets){
    const real=await fs.realpath(target)
    const rel=path.relative(await fs.realpath(portable.data),real)
    if(!/^python(?:-[a-f0-9-]{36})?[\\/]cache[\\/](?:http|http-v2|wheels|selfcheck)$/.test(rel))throw Error('缓存目录已改变，停止清理')
    await fs.rm(target,{recursive:true,force:true})
  }
}
module.exports={report,clearPip}
