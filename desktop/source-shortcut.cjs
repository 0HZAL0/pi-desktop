const fs=require('node:fs')
const path=require('node:path')

// Windows resolves grouped taskbar icons through the Start shortcut's AppUserModelID.
module.exports=function sourceShortcut(shell,appData,cwd,target,icon,appUserModelId,toastActivatorClsid){
  const programs=path.join(appData,'Microsoft','Windows','Start Menu','Programs')
  const link=path.join(programs,'Pi Desktop 源码版.lnk')
  const details={target,cwd,args:'"'+cwd+'"',icon,iconIndex:0,appUserModelId,toastActivatorClsid}
  function update(file,local){
    const exists=fs.existsSync(file)
    if(exists){
      const old=shell.readShortcutLink(file)
      if(local&&(old.target!==target||old.args!==details.args))return
      if(!local&&old.appUserModelId!==appUserModelId)return
      if(Object.keys(details).every(key=>old[key]===details[key]))return
    }
    if(!shell.writeShortcutLink(file,exists?'update':'create',details))throw Error(file)
  }
  fs.mkdirSync(programs,{recursive:true})
  update(link,false)
  const local=path.join(cwd,'Pi Desktop.lnk')
  if(fs.existsSync(local))update(local,true)
}
