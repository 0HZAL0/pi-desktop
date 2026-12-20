const {app,BrowserWindow,ipcMain,dialog,Menu,shell}=require('electron')
const fs=require('node:fs'),path=require('node:path')
const {layout,ensure,relocate,restorePaths}=require('./paths.cjs')
const {unlock,replace}=require('./vault.cjs')
const appId='io.github.0hzal0.pi-desktop.portable'
function fail(error){
  dialog.showErrorBox('Pi Desktop 便携版无法启动',error.message+'\n请检查 U 盘是否可写、空间是否充足，或从备份恢复 Data。')
  app.exit(1)
}
function launch(){
  if(!app.isPackaged||process.platform!=='win32'||process.arch!=='x64')throw Error('需要 Windows x64 便携版程序包')
  const appFolder=path.dirname(process.execPath)
  if(path.basename(appFolder).toLowerCase()!=='app')throw Error('请将完整的 App 文件夹解压到便携版目录')
  const paths=layout(path.dirname(appFolder))
  const {data,profile,runtime,agent,root}=paths
  app.setName('Pi Desktop Portable')
  app.setAppUserModelId(appId)
  app.setPath('userData',profile)
  for(const key of ['sessionData','logs','crashDumps','temp'])app.setPath(key,ensure(path.join(runtime,key)))
  app.commandLine.appendSwitch('disable-http-cache')
  if(!app.requestSingleInstanceLock()){app.quit();return}
  for(const dir of [profile,runtime,agent,root]){
    const probe=path.join(dir,'.write-'+require('node:crypto').randomUUID())
    fs.writeFileSync(probe,'ok',{flag:'wx',flush:true})
    fs.unlinkSync(probe)
  }
  const free=()=>{const s=fs.statfsSync(data);return s.bavail*s.bsize}
  if(free()<16*1024*1024)throw Error('可用空间少于 16 MiB，请先释放空间')
  for(const name of ['sessions','checkpoints','unlinked'])ensure(path.join(profile,name))
  const file=path.join(data,'portable.key'),index=path.join(profile,'library.json')
  for(const name of [file,index,path.join(profile,'providers.json'),path.join(profile,'usage.sqlite'),path.join(agent,'auth.json')]){
    if(fs.lstatSync(name,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('便携资料文件不能使用链接 · '+name)
  }
  const create=!fs.existsSync(file)
  if(create&&fs.readdirSync(profile).some(f=>/^(library\.json|providers\.json|usage\.sqlite)/.test(f)))
    throw Error('未找到原便携密码文件，已停止创建新密码')
  if(!fs.existsSync(index)&&(fs.existsSync(path.join(profile,'usage.sqlite'))||fs.readdirSync(path.join(profile,'sessions')).length))
    throw Error('找不到原会话索引，已停止初始化')
  process.env.PI_CODING_AGENT_DIR=agent
  const env={}
  for(const [key,value] of Object.entries(process.env)){
    if(/^(PATHEXT|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|PROGRAMFILES(\(X86\))?|PROGRAMW6432|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS|LANG|LC_ALL|COMPUTERNAME|USERNAME)$/i.test(key))env[key]=value
  }
  const home=ensure(path.join(runtime,'home'))
  Object.assign(env,{PI_CODING_AGENT_DIR:agent,PI_SKIP_VERSION_CHECK:'1',HOME:home,USERPROFILE:home,
    TEMP:app.getPath('temp'),TMP:app.getPath('temp'),APPDATA:ensure(path.join(home,'Roaming')),LOCALAPPDATA:ensure(path.join(home,'Local'))})
  const git=require('./git.cjs').tools(appFolder)
  const portable=module.exports={...paths,appId,free,replace,
    hasBash:git.available,
    relocate:(library,save)=>relocate(library,paths,save),
    restoreNotes:(notes,old)=>require('./paths.cjs').restoreNotes(notes,old,paths),
    restorePaths:payload=>restorePaths(payload,paths),
    open:which=>shell.openPath(which==='workspace'?root:data),
    fail}
  let gate,busy=false
  app.on('second-instance',()=>{if(gate&&!gate.isDestroyed()){gate.restore();gate.focus()}})
  app.whenReady().then(async()=>{
    Menu.setApplicationMenu(null)
    gate=new BrowserWindow({width:440,height:create?500:390,useContentSize:true,resizable:false,
      show:false,backgroundColor:'#faf9f5',icon:path.join(process.resourcesPath,'icon.ico'),
      webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,preload:path.join(__dirname,'preload.cjs')}})
    gate.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    gate.webContents.on('will-navigate',e=>e.preventDefault())
    gate.on('close',event=>{if(busy)event.preventDefault()})
    portable.ready=()=>{gate.destroy();gate=null}
    ipcMain.handle('portable:unlock',async(event,password)=>{
      if(busy||event.sender!==gate.webContents||event.senderFrame!==gate.webContents.mainFrame)return
      busy=true
      try{portable.storage=await unlock(file,password,create)}
      catch(error){busy=false;return error.message}
      ipcMain.removeHandler('portable:unlock')
      app.once('will-quit',()=>portable.storage.close())
      try{
        const baseEnv=git.environment(env,process.env.PATH)
        const python=require('./python.cjs').pythonEnvironment
        try{portable.env=python(appFolder,data,baseEnv)}
        catch(error){
          if(!error.message.startsWith('便携 Python 不完整'))throw error
          portable.pythonError=error.message
          portable.env=baseEnv
        }
        portable.environment=project=>project&&!portable.pythonError?python(appFolder,data,baseEnv,project):portable.env
        git.configure(agent)
        require('../main.cjs')
      }catch(error){fail(error)}
      return ''
    })
    await gate.loadFile(path.join(__dirname,'unlock.html'),{query:{action:create?'create':'unlock'}})
    gate.show()
  }).catch(fail)
}
try{launch()}catch(error){fail(error)}
