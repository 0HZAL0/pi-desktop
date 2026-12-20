const path=require('node:path'),fs=require('node:fs')
const {replace}=require('./vault.cjs')

// Recompute these from the running App on every launch. Pi prefers a configured
// shellPath over Program Files, so PATH alone cannot select the bundled Bash.
function tools(appFolder){
  const root=path.join(appFolder,'Git')
  const bash=path.join(root,'bin','bash.exe')
  const git=path.join(root,'cmd','git.exe')
  const required=[bash,git,...['usr/bin/bash.exe','usr/bin/msys-2.0.dll','ucrt64/bin/git.exe'].map(name=>path.join(root,name))]
  const available=()=>required.every(file=>fs.lstatSync(file,{throwIfNoEntry:false})?.isFile())
  function configure(agent){
    if(!available())return
    const file=path.join(agent,'settings.json')
    const stat=fs.lstatSync(file,{throwIfNoEntry:false})
    if(stat&&!stat.isFile())throw Error('便携版 Agent 设置必须是普通文件')
    const settings=stat?JSON.parse(fs.readFileSync(file,'utf8')):{}
    if(!settings||typeof settings!=='object'||Array.isArray(settings))throw Error('便携版 Agent 设置无效')
    if(settings.shellPath===bash)return
    replace(file,JSON.stringify({...settings,shellPath:bash},null,2)+'\n')
  }
  function environment(env,searchPath){
    return {...env,PATH:[path.dirname(git),path.dirname(bash),searchPath].filter(Boolean).join(path.delimiter),
      GIT_CONFIG_SYSTEM:path.join(root,'etc','gitconfig'),GIT_CONFIG_GLOBAL:path.join(env.HOME,'.gitconfig')}
  }
  return {root,bash,git,available,configure,environment}
}
module.exports={tools}
