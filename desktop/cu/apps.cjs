const fs=require('node:fs')
const path=require('node:path')
const {execFile}=require('node:child_process')
const {promisify}=require('node:util')
const {names,normalize,contains}=require('./window-match.cjs')
const invoke=promisify(execFile)
const installed=new WeakSet()
const restricted=/^(?:cmd|powershell(?:_ise)?|pwsh|conhost|wt|windowsterminal|wscript|cscript|mshta|rundll32|regsvr32|msiexec|regedit|explorer|taskmgr|mmc|control|pythonw?|node|bash|wsl|mintty|javaw?|electron|applicationframehost)$/i
const maintenance=/unins|卸载|修复安装|安装程序|更新程序|移除程序|(?:^|[\s._-])(?:install(?:er)?|setup|remove|repair|update|updater|reset)(?:$|[\s._-])/i
async function system(mode,signal,extra={}){
  const env=Object.fromEntries(['SystemRoot','WINDIR','TEMP','TMP','PATH','USERPROFILE','LOCALAPPDATA','APPDATA','ProgramFiles','ProgramFiles(x86)','ProgramData','SystemDrive','USERDOMAIN','USERNAME']
    .filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
  const {stdout}=await invoke(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive','-File',path.join(__dirname,'Applications.ps1'),mode],
    {signal,windowsHide:true,timeout:16000,maxBuffer:4*1024*1024,env:{...env,...extra}})
  return stdout.trim()
}
// Only inspect an executable after matching locally. Exclude console executables and DLLs.
function gui(file){
  let fd
  try{
    fd=fs.openSync(file,'r')
    const b=Buffer.alloc(96)
    if(fs.readSync(fd,b,0,64,0)!==64||b.toString('ascii',0,2)!=='MZ')return false
    const offset=b.readUInt32LE(60)
    return fs.readSync(fd,b,0,96,offset)===96&&b.readUInt32LE(0)===0x4550&&
      !(b.readUInt16LE(22)&0x2000)&&b.readUInt16LE(92)===2
  }catch{return false}finally{if(fd!==undefined)fs.closeSync(fd)}
}
function entries(rows){
  const result=new Map()
  for(const {name,exe,package:pkg,startMenu} of rows){
    if(typeof name!=='string'||!name.trim()||name.length>100||/[\\/\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(name)||
      typeof exe!=='string'||!/^[a-z]:\\[^:"<>|?*\x00-\x1f]+\.exe$/i.test(exe)||path.win32.normalize(exe)!==exe||
      pkg&&!/^[\w.-]+![\w.-]+$/.test(pkg))continue
    const app=path.win32.basename(exe),stem=app.slice(0,-4)
    if(restricted.test(stem)||maintenance.test(name)||maintenance.test(stem))continue
    const key=normalize(pkg||exe)
    let entry=result.get(key)
    if(!entry){
      entry={name,exe,app,pkg,labels:new Set(names(app)),displayNames:new Set()}
      result.set(key,entry)
    }
    entry.labels.add(normalize(name))
    entry.displayNames.add(normalize(name))
    if(startMenu)entry.startMenu=true
  }
  return [...result.values()]
}
async function discover(signal){
  let list
  try{list=entries(JSON.parse(await system('list',signal)))}catch{
    signal.throwIfAborted()
    throw Error('无法读取 Windows 应用目录，请检查 PowerShell 和开始菜单')
  }
  for(const item of list)installed.add(Object.freeze(item))
  return list
}
const matches=(a,s)=>[...a.labels].some(label=>contains(s,label))
// Discovery can suggest a partial name. Only the original user instruction
// can authorize a particular installed app, even after a Start menu search.
function explicit(item,instruction,query){
  if(!item.labels?.size)return false
  const hint=normalize(query)
  return matches(item,normalize(instruction))&&(!hint||item.labels.has(hint)||normalize(item.app)===hint)
}
function search(list,instruction,query){
  const text=normalize(instruction),hint=normalize(query)
  if(!text||/[\\/:"]/.test(hint))return []
  const named=list.filter(a=>matches(a,text))
  if(!hint)return named
  const direct=named.filter(a=>a.labels.has(hint)||normalize(a.app)===hint)
  // Prefer a localized display name over a registry forwarding stub for the same app.
  const exact=direct.filter(a=>normalize(a.name)===hint)
  if(exact.length&&direct.every(a=>normalize(a.app)===normalize(exact[0].app)))return exact
  if(direct.length)return direct
  // A partial search must itself be present in the user's message.
  if(hint.length<2||!contains(text,hint))return []
  return list.filter(a=>[...a.labels].some(label=>label.includes(hint)))
}
function eligible(item){return installed.has(item)&&gui(item.exe)}
async function activate(item,signal){
  if(!eligible(item)||!item.pkg)throw Error('应用注册信息已失效')
  try{await system('activate',signal,{PI_CU_PACKAGE:item.pkg,PI_CU_EXE:item.exe})}
  catch{throw Error('无法通过 Windows 打开此应用，请核对应用状态')}
}
function companionTitle(item,w){
  return !item.pkg&&!w.childPid&&w.app&&item.displayNames?.has(normalize(w.title))&&
    !restricted.test(String(w.app).replace(/\.exe$/i,''))&&!maintenance.test(w.app)
}
function candidates(item,windows){
  return windows.filter(w=>normalize(w.app)===normalize(item.app)||companionTitle(item,w))
}
async function executable(w,signal){
  const pid=w.childPid||w.pid
  if(!Number.isSafeInteger(pid))return
  try{
    const line=await system('identity',signal,{PI_CU_IDS:String(pid)})
    const p=JSON.parse(line)
    if(p.pid===pid&&require('./access.cjs').valid(p.exe))return p.exe
  }catch{signal.throwIfAborted()}
}
async function verified(item,windows,signal){
  if(!windows.length)return []
  const ids=[...new Set(windows.map(w=>w.childPid||w.pid).filter(Number.isSafeInteger))]
  if(!ids.length)return []
  let result
  try{result=await system('identity',signal,{PI_CU_IDS:ids.join(','),PI_CU_EXE:item.exe})}
  catch{signal.throwIfAborted();throw Error('无法核实目标进程的安装路径')}
  const valid=result.split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line))
  return windows.filter(w=>valid.some(p=>(w.childPid||w.pid)===p.pid&&
    (p.exe.toLowerCase()===item.exe.toLowerCase()||p.companion===true&&companionTitle(item,w))))
}
function mainWindow(item,verifiedRows){
  if(verifiedRows.length===1)return verifiedRows[0]
  const exact=verifiedRows.filter(w=>item.displayNames?.has(normalize(w.title)))
  if(exact.length===1)return exact[0]
}
module.exports={executable,discover,entries,search,explicit,eligible,activate,candidates,verified,mainWindow}
