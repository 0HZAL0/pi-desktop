const fs=require('node:fs'),path=require('node:path')
const {randomUUID}=require('node:crypto')
const {uiValues}=require('./backup-settings.cjs')
const {prefs}=require('./usage.cjs')
function clean({ui,insights,attachmentMB,concurrency}){
  if(!Number.isInteger(attachmentMB)||attachmentMB<1||attachmentMB>100||
    !Number.isInteger(concurrency)||concurrency<1||concurrency>6)throw Error('同步数据格式不正确')
  return {ui:uiValues(ui),insights:prefs(insights),attachmentMB,concurrency}
}
function exchange(folder,{op,ui},library,save){
  const file=path.join(folder,'pi-desktop-settings-v1.json')
  if(op==='push'){
    const value=clean({ui,insights:library.insights,attachmentMB:library.attachmentMB??5,concurrency:library.concurrency??3})
    const temp=file+'.'+randomUUID()
    fs.writeFileSync(temp,JSON.stringify({version:1,settings:value}),{flag:'wx'})
    fs.renameSync(temp,file)
    return {file}
  }
  if(op==='pull'){
    const stat=fs.lstatSync(file)
    if(!stat.isFile()||stat.size>1024**2)throw Error('无效的同步文件')
    const raw=JSON.parse(fs.readFileSync(file,'utf8'))
    if(raw.version!==1)throw Error('同步版本不兼容')
    const {ui,...patch}=clean(raw.settings)
    const old=Object.fromEntries(Object.keys(patch).map(k=>[k,library[k]]))
    Object.assign(library,patch)
    try{save()}catch(e){Object.assign(library,old);throw e}
    return {file,ui}
  }
}
module.exports={exchange}
