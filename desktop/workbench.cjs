const fs=require('node:fs'),path=require('node:path')
const {execFile}=require('node:child_process')
const {randomUUID}=require('node:crypto')
const {resolve,capture}=require('./changes.cjs')
const {sanitize}=require('./usage.cjs')
function run(cwd,file,args,env,signal){
  return new Promise(resolve=>{
    execFile(file,args,{cwd,signal,timeout:30000,maxBuffer:256*1024,windowsHide:true,encoding:'utf8',
      env:{...env,GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'}},
    (e,out,err)=>resolve({ok:!e,output:sanitize(out+err||(e?.message??'执行完成'))})).stdin?.end()
  })
}
async function searchFiles(root,query,contents){
  const needle=String(query||'').trim().toLowerCase()
  if(!needle||needle.length>200)throw Error('请输入 1–200 个字符')
  const rows=[],stack=[root]
  let count=0,bytes=0,partial=false
  while(stack.length){
    const dir=stack.pop()
    if(dir!==root)resolve(root,dir)
    for(const entry of await fs.promises.readdir(dir,{withFileTypes:true})){
      if(++count>10000||rows.length>=100||bytes>16*1024**2)return {rows,partial:true}
      if(entry.isSymbolicLink()||['node_modules','.git','dist','build','.venv','target','vendor'].includes(entry.name))continue
      const file=path.join(dir,entry.name),name=path.relative(root,file)
      if(entry.isDirectory()){stack.push(file);continue}
      if(!entry.isFile())continue
      if(!contents){
        if(name.toLowerCase().includes(needle))rows.push({name,file:name})
      }else try{
        const text=capture(resolve(root,file))
        if(text==null)continue
        bytes+=Buffer.byteLength(text)
        const offset=text.toLowerCase().indexOf(needle)
        if(offset>=0)rows.push({name:name+' · 行 '+text.slice(0,offset).split('\n').length,file:name,offset})
      }catch{partial=true}
    }
  }
  return {rows,partial}
}
function git(cwd,op,env){
  if(!fs.existsSync(path.join(cwd,'.git')))throw Error('项目根目录没有 Git 仓库')
  const file=env.PATH.split(path.delimiter).filter(p=>path.isAbsolute(p)).map(p=>path.join(p,'git.exe')).find(p=>fs.existsSync(p))
  if(!file)throw Error('未找到 Git')
  const args=op==='log'?['log','-30','--oneline','--no-decorate']:op==='status'?['status','--short','--branch','--ignore-submodules=all']:
    ['diff','--no-ext-diff','--no-textconv','--ignore-submodules=all',...(op==='staged'?['--cached']:[])]
  return run(cwd,file,['-c','core.fsmonitor=false','-c','core.quotePath=false','--no-pager',...args],env)
}
async function workbench(c,edits,{op,name,original,content,command,offset=0},env=process.env,signal,program){
  const cwd=c.folder
  if(['status','diff','staged','log'].includes(op))return git(cwd,op,env)
  if(op==='search')return searchFiles(cwd,name,!!content)
  if(op==='tree'){
    const dir=name?resolve(cwd,name):cwd
    return fs.readdirSync(dir,{withFileTypes:true}).filter(f=>!f.isSymbolicLink()&&(f.isDirectory()||f.isFile())&&f.name!=='.git')
      .map(f=>({name:f.name,file:path.relative(cwd,path.join(dir,f.name)),dir:f.isDirectory()}))
      .sort((a,b)=>Number(b.dir)-Number(a.dir)||a.name.localeCompare(b.name,'zh-CN')).slice(offset,offset+1000)
  }
  function checkedPath(){
    const file=resolve(cwd,name)
    if(file!==path.resolve(cwd,name)||name.trim()!==name)throw Error('路径中的特殊字符会改变文件名，请使用准确的项目路径')
    return file
  }
  if(op==='view')return capture(checkedPath())
  if(!['write','shell'].includes(op))throw Error('未知操作')
  const shell=op==='shell'
  if(shell&&(!command.trim()||command.length>4096))throw Error('请输入 1–4096 个字符')
  if(!shell&&(original!==null&&typeof original!=='string'||typeof content!=='string'||Buffer.byteLength(content)>2097152||content.includes('\0')))throw Error('仅支持 2 MB 内的 UTF-8 文件')
  const id=randomUUID()
  edits.begin(c)
  try{
    await edits.authorize(c,{name:shell?'bash':'write',input:{path:name,content,command},id},true)
    if(shell){
      if(signal?.aborted)throw Error('已停止运行')
      if(program?.file)return program.session?await require('./project-console.cjs').run(cwd,program.file,program.args,env,signal,program.session):await run(cwd,program.file,program.args,env,signal)
      const file=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
      const args=['-NoLogo','-NoProfile','-NonInteractive','-Command','[Console]::OutputEncoding=[Text.Encoding]::UTF8; '+command]
      if(program?.session)return await require('./project-console.cjs').run(cwd,file,args,env,signal,program.session)
      return await run(cwd,file,args,env,signal)
    }
    const file=checkedPath()
    if(capture(file)!==original)throw Error('文件已在外部修改，请重新读取后再保存')
    const temp=path.join(path.dirname(file),'.pi-'+randomUUID()+'.tmp')
    const fd=fs.openSync(temp,'wx',original===null?0o666:fs.statSync(file).mode)
    try{
      try{fs.writeFileSync(fd,content);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
      if(checkedPath()!==file||capture(file)!==original)throw Error('文件已在外部修改，请重新读取后再保存')
      if(original===null)fs.linkSync(temp,file)
      else fs.renameSync(temp,file)
    }finally{
      try{fs.unlinkSync(temp)}catch(e){if(e.code!=='ENOENT')throw e}
    }
    return content
  }finally{
    try{await edits.finish(id)}finally{await edits.end()}
  }
}
module.exports={workbench}
