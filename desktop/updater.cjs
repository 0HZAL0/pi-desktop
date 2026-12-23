const fs=require('node:fs')
const path=require('node:path')
const {createHash,randomUUID}=require('node:crypto')
const {Readable,Transform}=require('node:stream')
const {pipeline}=require('node:stream/promises')

const repo='0HZAL0/pi-desktop'
const latest='https://api.github.com/repos/'+repo+'/releases/latest'
const releases='https://github.com/'+repo+'/releases'
const intervals=[0,1,3,7] // 0 = once per application launch
const day=86400000
const cacheMs=5*60000

function retryTime(response,time){
  if(![403,429].includes(response.status))return 0
  const headers=response.headers
  const exhausted=headers.get('x-ratelimit-remaining')==='0'
  const retry=headers.get('retry-after')
  if(!exhausted&&!retry&&response.status!==429)return 0
  const after=retry&&(/^\d+$/.test(retry)?time+Number(retry)*1000:Date.parse(retry))
  const reset=exhausted&&Number(headers.get('x-ratelimit-reset'))*1000
  const until=Math.max(after||0,reset||0)
  return until>time?Math.min(until,time+day):time+60000
}

function versionParts(version){
  if(!/^v?(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/.test(version))
    throw Error('无法识别发布版本号')
  return version.replace(/^v/,'').split('.').map(Number)
}
function newer(tag,current){
  const v=versionParts(tag),local=versionParts(current)
  const diff=v.findIndex((n,i)=>n!==local[i])
  return diff>=0&&v[diff]>local[diff]?v.join('.'):null
}
function releaseInfo(release,current,arch=process.arch,portable=false){
  if(release.draft||release.prerelease)return null
  const version=newer(release.tag_name,current)
  if(!version)return null
  if(!['x64','arm64'].includes(arch))throw Error('暂不支持当前处理器架构的自动更新')
  const installer=portable?'Pi-Desktop-Portable-'+arch+'.zip':'Pi-Desktop-Setup-'+arch+'.exe'
  const asset=release.assets?.find(a=>a.name===installer&&a.state==='uploaded')
  if(!asset||!Number.isSafeInteger(asset.size)||asset.size<=0||asset.size>1024**3||
     !/^sha256:[a-f0-9]{64}$/.test(asset.digest))throw Error(portable?'新版尚无可校验的便携版 ZIP，请查看发布页':'新版缺少可校验的 Windows '+arch+' 安装包，请查看发布页')
  return {version,size:asset.size,hash:asset.digest.slice(7),
    url:releases+'/download/'+release.tag_name+'/'+installer}
}
// Recheck the actual file immediately before launching it, even after a long idle period.
function verify(file,release){
  const fd=fs.openSync(file,'r')
  try{
    if(fs.fstatSync(fd).size!==release.size)return false
    const hash=createHash('sha256'),buffer=Buffer.alloc(1024*1024)
    let n
    while((n=fs.readSync(fd,buffer))>0)hash.update(buffer.subarray(0,n))
    return hash.digest('hex')===release.hash
  }finally{fs.closeSync(fd)}
}

// Electron net.fetch may omit Response.url. Read the first redirect without following it.
function releaseRedirect(){
  return new Promise((resolve,reject)=>{
    const request=require('electron').net.request({url:releases+'/latest',method:'HEAD',
      redirect:'manual',credentials:'omit',cache:'no-store'})
    const timer=setTimeout(()=>finish(),10000)
    function finish(url){
      clearTimeout(timer)
      if(url)resolve(url)
      else reject(Error('无法读取发布页'))
      request.abort()
    }
    request.once('redirect',(_status,_method,url)=>finish(url))
    request.once('response',()=>finish())
    request.once('error',()=>finish())
    request.end()
  })
}

function createUpdater({version,dir,preferences={},save,notify,fetch,install,now=Date.now,portable=false,
  redirect=releaseRedirect}){
  if(portable)install=null
  // A running Windows installer cannot remove its own executable.
  function cleanup(){
    if(!install||!fs.existsSync(dir))return
    try{
      for(const name of fs.readdirSync(dir)){
        if(/^Pi-Desktop-\d+\.\d+\.\d+-[0-9a-f-]{36}\.exe$/.test(name))fs.unlinkSync(path.join(dir,name))
      }
    }catch{ /* An installer may still be in use. Retry on the next startup. */ }
  }
  const prefs={autoCheck:preferences.autoCheck!==false,autoUpdate:preferences.autoUpdate===true,
    intervalDays:intervals.includes(preferences.intervalDays)?preferences.intervalDays:0}
  let release,file,controller,automatic=false
  let lastAttempt=0
  const checkedAt=Number.isSafeInteger(preferences.checkedAt)&&preferences.checkedAt>0?preferences.checkedAt:0
  const state={version,installed:!!install,phase:'idle',progress:0,error:'',checkedAt}
  let retryAt=Number.isSafeInteger(preferences.retryAt)&&preferences.retryAt>0&&preferences.retryAt<=now()+day?preferences.retryAt:0
  let cache=preferences.checkCache
  function fresh(){
    const age=now()-state.checkedAt
    return cache?.version===version&&age>=0&&age<cacheMs&&(!cache.web||retryAt>now())
  }
  // Persist only display information. Never restore a download URL or digest from settings.
  if(fresh()){
    try{
      if(cache.web)state.webVersion=newer(cache.tag,version)
      state.phase=state.webVersion?'web':'current'
    }catch{cache=null}
  }else cache=null
  const status=()=>({...state,...prefs,retryAt:retryAt>now()?retryAt:0,latest:release?.version||state.webVersion,size:release?.size})
  function settings(){
    return {...prefs,checkedAt:state.checkedAt,...(retryAt?{retryAt}:{}),...(cache?{checkCache:cache}:{})}
  }
  function persist(){
    try{save(settings())}
    catch(e){console.error('无法保存更新检查记录',e.message)}
  }
  function publish(phase,error=''){
    Object.assign(state,{phase,error})
    notify(status())
  }
  function removeFile(){
    if(file)try{fs.unlinkSync(file)}catch{}
    file=null
  }
  function scheduledCheck(startup=false){
    if(!prefs.autoCheck)return
    if(retryAt){
      if(now()>=retryAt)return check()
      return
    }
    if(prefs.intervalDays===0){
      if(!startup||lastAttempt)return
    }else{
      const previous=Math.max(state.checkedAt,lastAttempt)
      const time=now()
      if(previous&&time>=previous&&time-previous<prefs.intervalDays*day)return
    }
    return check()
  }
  async function checkPage(){
    // GitHub's latest release redirect gives a tag, never trusted installer metadata.
    const url=await redirect()
    const prefix=releases+'/tag/'
    if(!url.startsWith(prefix))throw Error()
    const tag=url.slice(prefix.length)
    state.webVersion=newer(tag,version)
    cache={version,web:true,tag}
    state.checkedAt=now()
    persist()
    publish(state.webVersion?'web':'current')
  }
  async function check(manual=false){
    if(!manual&&!prefs.autoCheck)return
    if(['checking','downloading','ready'].includes(state.phase))return
    if(retryAt&&now()>=retryAt){retryAt=0;cache=null;persist()}
    const age=now()-state.checkedAt
    if(fresh()||(!state.error&&state.phase==='available'&&age>=0&&age<cacheMs)){
      notify(status())
      return
    }
    if(retryAt&&state.phase==='error'&&now()-lastAttempt<60000)return
    lastAttempt=now()
    cache=null
    state.webVersion=null
    release=null
    publish('checking')
    try{
      if(retryAt)return await checkPage()
      const response=await fetch(latest,{headers:{Accept:'application/vnd.github+json','User-Agent':'Pi-Desktop/'+version},
        cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20000)})
      retryAt=retryTime(response,now())
      if(retryAt){
        persist()
        return await checkPage()
      }
      if(!response.ok)throw Error('GitHub 请求失败（HTTP '+response.status+'）')
      release=releaseInfo(await response.json(),version,process.arch,portable)
      state.checkedAt=now()
      if(!release)cache={version}
      persist()
      publish(release?'available':'current')
      if(release&&install&&prefs.autoUpdate&&(manual||prefs.autoCheck))await download(true)
    }catch(e){
      release=null
      publish('error',retryAt?'备用发布页检查失败':/^(GitHub|新版|无法识别)/.test(e.message)?e.message:'检查更新失败，请检查网络后重试')
    }
  }
  async function download(auto=false){
    if(!release||!install||state.phase!=='available')return
    controller=new AbortController()
    automatic=auto
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(15*60*1000)])
    state.progress=0
    publish('downloading')
    try{
      fs.mkdirSync(dir,{recursive:true})
      file=path.join(dir,'Pi-Desktop-'+release.version+'-'+randomUUID()+'.exe')
      const response=await fetch(release.url,{signal,credentials:'omit',cache:'no-store'})
      if(!response.ok||!response.body)throw Error('下载失败')
      let bytes=0
      const hash=createHash('sha256')
      const meter=new Transform({transform(chunk,encoding,done){
        bytes+=chunk.length
        if(bytes>release.size)return done(Error('校验失败'))
        hash.update(chunk)
        const progress=Math.floor(bytes*100/release.size)
        if(progress!==state.progress){state.progress=progress;notify(status())}
        done(null,chunk)
      }})
      await pipeline(Readable.fromWeb(response.body),meter,fs.createWriteStream(file,{flags:'wx'}),{signal})
      signal.throwIfAborted()
      if(bytes!==release.size||hash.digest('hex')!==release.hash)throw Error('校验失败')
      publish('ready')
    }catch(e){
      removeFile()
      publish('available',controller.signal.aborted?'下载已取消':e.message==='校验失败'?'安装包校验失败，文件已丢弃':'下载失败，请检查网络后重试')
    }finally{controller=null}
  }
  function configure({key,value}){
    if(!Object.hasOwn(prefs,key)||(key==='intervalDays'?!intervals.includes(value):typeof value!=='boolean'))throw Error('无效的更新设置')
    save({...settings(),[key]:value})
    prefs[key]=value
    notify(status())
    if(key==='autoUpdate'&&!value&&automatic)controller?.abort()
    if(key==='autoUpdate'&&value&&install&&state.phase==='available')void download(true)
  }
  function apply(manual=false){
    if(state.phase!=='ready'||(!manual&&!prefs.autoUpdate))return false
    try{
      if(!verify(file,release))throw Error('校验失败')
      install(file)
      file=null
      publish('installing')
      return true
    }catch{
      removeFile()
      publish('available','安装包不可用，请重新下载')
      return false
    }
  }
  function quit(){
    controller?.abort()
    if(!apply())removeFile()
  }
  function importSettings({autoCheck,autoUpdate,intervalDays}){
    if(!intervals.includes(intervalDays)||typeof autoCheck!=='boolean'||typeof autoUpdate!=='boolean')throw Error('更新设置无效')
    Object.assign(prefs,{autoCheck,autoUpdate,intervalDays})
    notify(status())
  }
  return {status,configure,check,scheduledCheck,download,cancel:()=>controller?.abort(),apply,quit,cleanup,importSettings}
}
module.exports={createUpdater,releaseInfo,releases}
