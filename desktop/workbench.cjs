const fs=require('node:fs'),path=require('node:path')
const {execFile}=require('node:child_process')
const {randomUUID}=require('node:crypto')
const {resolve,capture}=require('./changes.cjs')
const {sanitize}=require('./usage.cjs')
function run(cwd,file,args){
  return new Promise(resolve=>{
    execFile(file,args,{cwd,timeout:30000,maxBuffer:256*1024,windowsHide:true,encoding:'utf8',
      env:{...process.env,GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'}},
    (e,out,err)=>resolve({ok:!e,output:sanitize(out+err||(e?.message??'执行完成'))})).stdin?.end()
  })
}
function git(cwd,op){
  if(!fs.existsSync(path.join(cwd,'.git')))throw Error('项目根目录没有 Git 仓库')
  const file=process.env.PATH.split(path.delimiter).filter(p=>path.isAbsolute(p)).map(p=>path.join(p,'git.exe')).find(p=>fs.existsSync(p))
  if(!file)throw Error('未找到 Git')
  const args=op==='status'?['status','--short','--branch','--ignore-submodules=all']:
    ['diff','--no-ext-diff','--no-textconv','--ignore-submodules=all',...(op==='staged'?['--cached']:[])]
  return run(cwd,file,['-c','core.fsmonitor=false','-c','core.quotePath=false','--no-pager',...args])
}
async function workbench(c,edits,{op,name,original,content,command}){
  const cwd=c.folder
  if(['status','diff','staged'].includes(op))return git(cwd,op)
  if(op==='tree'){
    const dir=name?resolve(cwd,name):cwd
    return fs.readdirSync(dir,{withFileTypes:true}).filter(f=>!f.isSymbolicLink()&&(f.isDirectory()||f.isFile())&&f.name!=='.git')
      .map(f=>({name:f.name,file:path.relative(cwd,path.join(dir,f.name)),dir:f.isDirectory()}))
      .sort((a,b)=>Number(b.dir)-Number(a.dir)||a.name.localeCompare(b.name,'zh-CN')).slice(0,1000)
  }
  if(op==='view')return capture(resolve(cwd,name))
  if(!['write','shell'].includes(op))throw Error('未知操作')
  const shell=op==='shell'
  if(shell&&(!command.trim()||command.length>4096))throw Error('请输入 1–4096 个字符')
  if(!shell&&(typeof original!=='string'||typeof content!=='string'||Buffer.byteLength(content)>2097152||content.includes('\0')))throw Error('仅支持 2 MB 内的 UTF-8 文件')
  const id=randomUUID()
  edits.begin(c)
  try{
    await edits.authorize(c,{name:shell?'bash':'write',input:{path:name,content,command},id},true)
    if(shell){
      const file=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
      return await run(cwd,file,['-NoLogo','-NoProfile','-NonInteractive','-Command','[Console]::OutputEncoding=[Text.Encoding]::UTF8; '+command])
    }
    const file=resolve(cwd,name)
    if(capture(file)!==original)throw Error('文件已在外部修改，请重新读取后再保存')
    fs.writeFileSync(file,content)
    return content
  }finally{
    try{edits.finish(id)}finally{edits.end()}
  }
}
module.exports={workbench}
