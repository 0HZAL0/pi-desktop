import fs from 'node:fs'
import path from 'node:path'
import {chromium} from 'playwright-core'

const marker='pi-desktop-computer-use:browser:1'
function folder(parent,create=false){
  if(!parent||!path.isAbsolute(parent))throw Error('未指定专用浏览器存放位置')
  const root=fs.realpathSync(parent)
  const dir=path.join(root,'ComputerUseBrowser')
  const flag=path.join(dir,'.pi-cu')
  if(create&&!fs.existsSync(dir)){
    fs.mkdirSync(dir)
    fs.writeFileSync(flag,marker,{flag:'wx'})
  }
  if(!fs.existsSync(dir)||fs.lstatSync(dir).isSymbolicLink()||fs.realpathSync(dir)!==dir||
      !fs.existsSync(flag)||fs.lstatSync(flag).isSymbolicLink()||fs.readFileSync(flag,'utf8')!==marker)
    throw Error('请先创建专用浏览器，无法接管已有资料')
  const profile=path.join(dir,'profile')
  if(fs.existsSync(profile)&&(fs.lstatSync(profile).isSymbolicLink()||fs.realpathSync(profile)!==profile))
    throw Error('资料目录已变化')
  return {dir,profile}
}

export async function openProfile(parent,signal,manual=false,headless=false){
  signal.throwIfAborted()
  const {profile}=folder(parent,manual)
  const context=await chromium.launchPersistentContext(profile,{
    channel:'msedge',headless,acceptDownloads:false,serviceWorkers:'block',
    args:['--disable-sync','--no-default-browser-check','--disable-extensions','--disable-background-networking'],
    env:Object.fromEntries(['SystemRoot','TEMP','TMP','PATH','USERPROFILE','LOCALAPPDATA','APPDATA','ProgramFiles','ProgramFiles(x86)']
      .filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
  }).catch(()=>{throw Error('专用浏览器启动失败，请确认 Edge 已安装并关闭上次的专用窗口')})
  const close=()=>context.close().catch(()=>{})
  signal.addEventListener('abort',close,{once:true})
  if(signal.aborted){await close();signal.throwIfAborted()}
  context.once('close',()=>signal.removeEventListener('abort',close))
  return context
}

// No Pi process is running during this interactive step. Existing windows are never attached.
export async function manageProfile({profileRoot,profileAction},signal){
  if(profileAction==='reset'){
    const {dir}=folder(profileRoot)
    signal.throwIfAborted()
    fs.rmSync(dir,{recursive:true,force:false,maxRetries:3})
    return
  }
  if(profileAction!=='open')throw Error('专用浏览器操作无效')
  const context=await openProfile(profileRoot,signal,true)
  if(!context.pages().length){await context.close();throw Error('专用窗口已关闭')}
  await new Promise(resolve=>context.once('close',resolve))
}
