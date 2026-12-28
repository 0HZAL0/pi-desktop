const path=require('node:path'),fs=require('node:fs')
const {resolve}=require('./changes.cjs')
function locate(root,raw){
  if(typeof raw!=='string'||raw.length>4096||!raw)throw Error('文件链接无效')
  let name=decodeURIComponent(raw)
  const line=raw.match(/(?:#L?|:)([1-9]\d{0,6})(?:-L?([1-9]\d{0,6})|:([1-9]\d{0,6}))?$/i)
  if(line)name=decodeURIComponent(raw.slice(0,-line[0].length))
  if(/^file:/i.test(name))name=require('node:url').fileURLToPath(line?raw.slice(0,-line[0].length):raw)
  if(process.platform==='win32'&&/^\/[a-z]:[\\/]/i.test(name))name=name.slice(1)
  if(!name||/^[\\/]{2}|[\x00-\x1f]/.test(name))throw Error('文件路径无效')
  const file=resolve(root,name)
  if(path.resolve(root,name)!==file)throw Error('请使用准确的项目路径')
  const stat=fs.lstatSync(file,{throwIfNoEntry:false})
  if(!stat)return {missing:true,name:path.basename(file),suffix:line?.[0]||''}
  if(!stat.isDirectory()&&(!stat.isFile()||stat.nlink>1))throw Error('请选择普通项目文件')
  const start=Number(line?.[1]||1)
  return {file,relative:path.relative(root,file),name:path.basename(file),dir:stat.isDirectory(),start,end:Math.max(start,Number(line?.[2]||start)),column:Number(line?.[3]||1)}
}
function editor(choice,env=process.env){
  const choices={code:['Microsoft VS Code','Code.exe'],cursor:['cursor','Cursor.exe'],insiders:['Microsoft VS Code Insiders','Code - Insiders.exe']}
  for(const key of choice==='auto'?Object.keys(choices):[choice]){
    if(!Object.hasOwn(choices,key))continue
    for(const base of [env.LOCALAPPDATA&&path.join(env.LOCALAPPDATA,'Programs'),env.ProgramFiles]){
      if(!base||!path.isAbsolute(base))continue
      const file=path.join(base,...choices[key])
      if(fs.lstatSync(file,{throwIfNoEntry:false})?.isFile())return file
    }
  }
}
module.exports={locate,editor}
