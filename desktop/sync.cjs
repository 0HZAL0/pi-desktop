const fs=require('node:fs'),path=require('node:path')
const {randomUUID}=require('node:crypto')
const {uiValues}=require('./backup-settings.cjs')
const {prefs}=require('./usage.cjs')
const {cleanQuick}=require('./context-window.js')
function clean({ui,insights,quickWindows,attachmentMB,concurrency,modeSettings}){
  if(!Number.isInteger(attachmentMB)||attachmentMB<1||attachmentMB>100||
    !Number.isInteger(concurrency)||concurrency<1||concurrency>6)throw Error('同步数据格式不正确')
  const profiles={}
  if(modeSettings)for(const i of [-1,0,1,2]){
    if(!modeSettings[i])continue
    const p=require('./mode-settings.js').clean(i,modeSettings[i])
    // A model selection must be verified on this device before sending predictions.
    delete p.defaultModel
    delete p.fallback
    delete p.fallbacks
    delete p.summaryModel
    delete p.prediction
    delete p.predict
    delete p.retrieval
    delete p.memoryWrite
    profiles[i]=p
  }
  return {...(modeSettings?{modeSettings:profiles}:{}),ui:uiValues(ui),insights:prefs(insights),quickWindows:cleanQuick(quickWindows),attachmentMB,concurrency}
}
function localSettings(ui,{insights,quickWindows,attachmentMB,concurrency,modeSettings}){
  return clean({ui,insights,quickWindows,modeSettings,attachmentMB:attachmentMB??5,concurrency:concurrency??3})
}
function describe(folder,ui,library){
  const file=path.join(folder,'pi-desktop-settings-v1.json')
  const stat=fs.lstatSync(file,{throwIfNoEntry:false})
  const local=localSettings(ui,library)
  if(stat&&(!stat.isFile()||stat.size>1024**2))throw Error('无效的同步文件')
  const bytes=stat&&fs.readFileSync(file)
  const revision=require('node:crypto').createHash('sha256').update(JSON.stringify(local)).update(bytes||'').digest('hex')
  const labels={modeSettings:'通用与模式偏好',ui:'外观与偏好',insights:'上下文和用量',quickWindows:'新会话上下文窗口',attachmentMB:'附件上限',concurrency:'并发数'}
  let remote
  if(bytes){
    const raw=JSON.parse(bytes)
    if(raw.version!==1)throw Error('同步版本不兼容')
    remote=clean(raw.settings)
  }
  return {file,revision,time:stat?.mtimeMs,local,remote,
    fields:Object.keys(labels).filter(k=>JSON.stringify(remote?.[k])!==JSON.stringify(local[k])).map(k=>labels[k])}
}
function exchange(folder,{op,ui,revision},library,save){
  const file=path.join(folder,'pi-desktop-settings-v1.json')
  if(revision&&revision!==describe(folder,ui,library).revision)throw Error('配置已更改，请重新预览')
  if(op==='push'){
    const value=localSettings(ui,library)
    const temp=file+'.'+randomUUID()
    fs.writeFileSync(temp,JSON.stringify({version:1,settings:value}),{flag:'wx'})
    try{
      if(revision&&revision!==describe(folder,ui,library).revision)throw Error('配置已更改，请重新预览')
      if(fs.existsSync(file))fs.copyFileSync(file,file+'.'+randomUUID()+'.previous',fs.constants.COPYFILE_EXCL)
      fs.renameSync(temp,file)
    }finally{fs.rmSync(temp,{force:true})}
    return {file}
  }
  if(op==='pull'){
    const stat=fs.lstatSync(file)
    if(!stat.isFile()||stat.size>1024**2)throw Error('无效的同步文件')
    const raw=JSON.parse(fs.readFileSync(file,'utf8'))
    if(raw.version!==1)throw Error('同步版本不兼容')
    const {ui,...patch}=clean(raw.settings)
    if(patch.modeSettings){
      const merged={...library.modeSettings}
      for(const [scope,values] of Object.entries(patch.modeSettings))merged[scope]={...merged[scope],...values}
      patch.modeSettings=merged
    }
    const old=Object.fromEntries(Object.keys(patch).filter(k=>Object.hasOwn(library,k)).map(k=>[k,library[k]]))
    Object.assign(library,patch)
    try{save()}catch(e){
      for(const k of Object.keys(patch))if(!Object.hasOwn(old,k))delete library[k]
      Object.assign(library,old)
      throw e
    }
    return {file,ui}
  }
}
module.exports={exchange,describe}
