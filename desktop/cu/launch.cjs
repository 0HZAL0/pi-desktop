const fs=require('node:fs')
const path=require('node:path')
const {spawn}=require('node:child_process')
const {setTimeout:wait}=require('node:timers/promises')
const {names,contains,normalize}=require('./window-match.cjs')
const apps=require('./apps.cjs')
// Compatibility paths for common Windows aliases and missing registrations.
const catalog={
  notepad:['SystemRoot/System32/notepad.exe'],
  wordpad:['ProgramFiles/Windows NT/Accessories/wordpad.exe'],
  calc:['SystemRoot/System32/calc.exe'],
  mspaint:['SystemRoot/System32/mspaint.exe'],
  chrome:['ProgramFiles/Google/Chrome/Application/chrome.exe','ProgramFiles(x86)/Google/Chrome/Application/chrome.exe','LOCALAPPDATA/Google/Chrome/Application/chrome.exe'],
  msedge:['ProgramFiles(x86)/Microsoft/Edge/Application/msedge.exe','ProgramFiles/Microsoft/Edge/Application/msedge.exe'],
  firefox:['ProgramFiles/Mozilla Firefox/firefox.exe'],
  code:['LOCALAPPDATA/Programs/Microsoft VS Code/Code.exe','ProgramFiles/Microsoft VS Code/Code.exe'],
  ...Object.fromEntries(['excel','winword','powerpnt'].map(app=>[app,['ProgramFiles','ProgramFiles(x86)'].flatMap(base=>
    ['Microsoft Office/root/Office16','Microsoft Office/Office16'].map(folder=>base+'/'+folder+'/'+app+'.exe'))]))
}
const supports=(key,app)=>names(key).some(name=>names(app).includes(name))
function permitted(instruction,query){
  const all=normalize(instruction),hint=normalize(query)
  const clauses=all.split(/[，。；,;\n]/).filter(s=>hint&&contains(s,hint))
  const text=clauses.length?clauses.join(' '):all
  if(!text||/(?:不要|别|禁止|无需|不允许|不得)(?:自动|再|重新)?(?:打开|启动)|未打开就停止|do not (?:launch|open)|don't (?:launch|open)/i.test(all))return
  if(/已(?:经)?打开的|正在运行的|already (?:open|running)/.test(text)&&!/(?:没|未)打开.*(?:打开|启动)/.test(text))return
  // A blank new window must never be treated as the requested document.
  if(/\.(?:txt|rtf|csv|docx?|xlsx?|pptx?|pdf|md)\b/u.test(text))return
  return true
}
function requested(instruction,query,windows){
  if(!permitted(instruction,query))return
  const text=normalize(instruction),hint=normalize(query)
  const keys=Object.keys(catalog).filter(key=>{
    const labels=names(key)
    return labels.some(name=>contains(text,name))&&(!hint||labels.some(name=>contains(hint,name)))
  })
  if(keys.length!==1||windows.some(w=>supports(keys[0],w.app)))return
  return keys[0]
}
function compatibilityPath(key){
  if(!Object.hasOwn(catalog,key))return
  return catalog[key].map(item=>{
    const [name,...parts]=item.split('/')
    const base=process.env[name]
    return base&&path.isAbsolute(base)&&path.join(base,...parts)
  }).find(file=>file&&fs.statSync(file,{throwIfNoEntry:false})?.isFile())
}
async function start(key,signal){
  signal.throwIfAborted()
  if(typeof key==='object'){
    if(!apps.eligible(key))throw Error('应用不可用，请重新查找')
    if(key.pkg)return apps.activate(key,signal)
    return spawnApp(key.exe,key.name)
  }
  if(!Object.hasOwn(catalog,key))throw Error('应用不在本机启动列表中')
  const exe=compatibilityPath(key)
  if(!exe)throw Error('未找到 '+key+' 的安装程序路径，请先打开该应用')
  return spawnApp(exe,key)
}
async function spawnApp(exe,key){
  const env=Object.fromEntries(['SystemRoot','WINDIR','TEMP','TMP','PATH','USERPROFILE','LOCALAPPDATA','APPDATA','ProgramFiles','ProgramFiles(x86)','ProgramData','CommonProgramFiles','HOMEDRIVE','HOMEPATH','USERNAME','USERDOMAIN','SystemDrive']
    .filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
  const child=spawn(exe,[],{env,cwd:path.dirname(exe),stdio:'ignore',detached:true,shell:false})
  await new Promise((resolve,reject)=>{
    child.once('error',()=>reject(Error('无法启动 '+key)))
    child.once('spawn',resolve)
  })
  child.unref()
  return child.pid
}
async function locate(key,signal,list){
  const pid=await module.exports.start(key,signal)
  return waitForWindow(key,pid,signal,list)
}
const identity=w=>JSON.stringify([w.pid,w.childPid,w.handle,w.app,w.title])
const signature=rows=>JSON.stringify(rows.map(identity).sort())
async function waitForWindow(key,pid,signal,list,{sleep=wait,verify=apps.verified}={}){
  const dynamic=typeof key==='object'
  const candidates=windows=>dynamic?apps.candidates(key,windows):windows.filter(w=>supports(key,w.app))
  let last
  let rejected
  for(let i=0;i<40;i++){
    await sleep(300,null,{signal})
    const rows=candidates(await list())
    const current=signature(rows)
    const stable=last===current
    last=current
    if(!rows.length||!stable||i<4||current===rejected)continue
    if(dynamic){
      const choice=apps.mainWindow(key,await verify(key,rows,signal))
      if(!choice){rejected=current;continue}
      // Verification can outlast the splash screen. Bind only a fresh index.
      const fresh=candidates(await list())
      if(signature(fresh)===current)return fresh.find(w=>identity(w)===identity(choice))
      last=undefined
      continue
    }
    // Prefer an exact child when another application window appears concurrently.
    const own=rows.filter(w=>w.pid===pid)
    const candidate=own.length===1?own[0]:rows.length===1&&key!=='wordpad'?rows[0]:null
    if(candidate)return candidate
  }
}
module.exports={requested,permitted,compatibilityPath,start,locate,waitForWindow}
