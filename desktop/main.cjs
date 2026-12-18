const {app,BrowserWindow,ipcMain,shell,Menu,net,safeStorage,Notification}=require('electron')
const alerts=require('./reminders.cjs')
const prompts=require('./system-prompts.cjs')
const assistants=require('./assistants.cjs')
let migrationWarning=''
const {createUpdater,releases}=require('./updater.cjs')
const pick=require('./picker.cjs')
const search=require('./search.cjs')
const fs=require('node:fs'), path=require('node:path'), os=require('node:os')
const {spawn}=require('node:child_process')
const {randomUUID}=require('node:crypto')
const appDir=path.resolve(__dirname,'..')
const appId='io.github.0hzal0.pi-desktop'
const appIcon=app.isPackaged?path.join(process.resourcesPath,'icon.ico'):path.join(appDir,'build','icon.ico')
const windowColors=dark=>dark
  ?{color:'#191919',symbolColor:'#eee'}
  :{color:'#faf9f5',symbolColor:'#444'}
const test=process.argv.includes('--smoke')
app.setName('Pi Desktop')
if(process.platform==='win32'){
  app.setAppUserModelId(appId)
  app.setToastActivatorCLSID('{53B8AC4A-2432-4851-AFC6-CB494EF8E425}')
}
if(test) app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'pi-test-')))
const data=app.getPath('userData'), index=path.join(data,'library.json')
// Keep the installed application immutable and work in a user-owned directory.
const root=app.isPackaged&&!test?path.join(data,'workspace'):appDir
if(root!==appDir)fs.mkdirSync(root,{recursive:true})
const library=fs.existsSync(index)?JSON.parse(fs.readFileSync(index,'utf8')):{chats:[],folders:[root]}
const migrateProjects=!library.projectsByMode&&fs.existsSync(index)
// Seed each mode once from the previous global preference.
library.lastModelByMode??=library.lastModel?{0:library.lastModel,1:library.lastModel,2:library.lastModel}:{}
const {initProjects,replaceGroup}=require('./projects.cjs')
initProjects(library,root)
function save(){
  fs.writeFileSync(index+'.tmp',JSON.stringify(library))
  fs.renameSync(index+'.tmp',index)
}
const trash=require('./trash.cjs')({library,root,data,save})
const defaultMB=5,maxMB=100
const validLimit=mb=>Number.isInteger(mb)&&mb>=1&&mb<=maxMB
function attachmentLimit(){
  const mb=validLimit(library.attachmentMB)?library.attachmentMB:defaultMB
  return {mb,bytes:mb*1024*1024,defaultMB,maxMB}
}
const windows=new Map()
const systemUser=os.userInfo().username
const displayName=()=>library.displayName||systemUser
const catalog=require('./catalog.cjs').createCatalog(data,(...args)=>net.fetch(...args))
const providers=require('./providers.cjs').createProviders(data,safeStorage,(...args)=>net.fetch(...args),catalog)
const installed=app.isPackaged&&!test&&process.platform==='win32'&&
  fs.existsSync(path.join(path.dirname(process.execPath),'Uninstall Pi Desktop.exe'))
const updater=createUpdater({
  version:app.getVersion(),dir:path.join(data,'updates'),preferences:library.updates,
  save(prefs){
    const before=library.updates
    library.updates=prefs
    try{save()}catch(e){library.updates=before;throw e}
  },
  notify:state=>broadcast({type:'update-status',state}),
  fetch:test?async()=>Response.json({tag_name:'v'+app.getVersion()}):(...args)=>net.fetch(...args),
  install:installed?file=>{
    const child=spawn(file,['/S','--updated'],{detached:true,stdio:'ignore',windowsHide:true,cwd:data})
    child.once('error',e=>console.error('启动更新失败',e.message))
    if(!child.pid)throw Error('无法启动安装程序')
    child.unref()
  }:null
})
function broadcast(event,except){
  for(const win of windows.keys())if(win!==except&&!win.isDestroyed())win.webContents.send('pi-event',event)
}
let signals
const windowsSignals=()=>signals??=require('./windows-signals.cjs')()
const toneFile=path.join(data,'reminder-audio')
const reminderSettings=()=>({...alerts.preferences(library.reminders),file:library.reminderFile||''})
function saveReminder(key,value,file){
  if(key==='tone'&&value==='custom'&&!file&&!library.reminderFile)throw Error('请先选择提示音文件')
  const next=alerts.change(alerts.preferences(library.reminders),key,value)
  const old=[library.reminders,library.reminderFile]
  library.reminders=next
  if(file)library.reminderFile=file
  try{save()}catch(e){[library.reminders,library.reminderFile]=old;throw e}
  broadcast({type:'reminder-settings',settings:reminderSettings()})
  reminders.check()
  return reminderSettings()
}
function focusReminder(id){
  for(const [win,runtime] of windows){
    if(win.isDestroyed()||!runtime.uses({kind:'chat',key:id}))continue
    if(win.isMinimized())win.restore()
    win.show()
    win.focus()
    return
  }
  if(library.chats.some(c=>c.id===id))createWindow(id).catch(console.error)
}
const reminders=alerts.reminders({
  settings:reminderSettings,
  gaming(){
    if(test||process.platform!=='win32')return false
    try{return windowsSignals().gaming()}catch(e){console.warn('无法检测游戏状态',e.message);return false}
  },
  notify({id,title,body}){
    if(test||!Notification.isSupported())return
    try{
      const toast=new Notification({title,body,silent:true})
      toast.once('click',()=>focusReminder(id))
      toast.once('failed',(_,reason)=>console.warn('桌面通知未送达',reason))
      toast.show()
    }catch(e){console.warn('桌面通知不可用',e.message)}
  },
  play({tone,volume}){
    if(test)return
    const target=BrowserWindow.getFocusedWindow()||windows.keys().next().value
    if(target&&!target.isDestroyed())target.webContents.send('pi-event',{type:'reminder-sound',tone,volume})
  }
})
const historyBackup=require('./backup-chats.cjs')
const backups=require('./backups.cjs').createBackups({
  library,root,data,storage:safeStorage,version:require('../package.json').version,providers,updater,catalog,toneFile,save,
  busy:()=>[...windows.values()].some(r=>r.busy()),
  pick:(win,kind)=>pick(win,kind,{start:app.getPath('downloads')}),
  progress:(win,progress)=>win.webContents.send('pi-event',{type:'backup-progress',progress}),
  changed(kind,ui){
    for(const runtime of windows.values())runtime.reset()
    reminders.check()
    broadcast({type:'backup-imported',kind,ui,settings:reminderSettings()})
  }
})
function changeChat(entry,changes){
  const before={...entry}
  Object.assign(entry,changes)
  try{save()}catch(error){
    for(const key of Object.keys(changes))delete entry[key]
    Object.assign(entry,before)
    throw error
  }
}
function copyHistory(entry,id,folder){
  // Pi filters --continue by cwd. Give a moved chat a snapshot in its new cwd.
  const {SessionManager,findMostRecentSession}=require('../node_modules/@earendil-works/pi-coding-agent/dist/core/session-manager.js')
  const dir=path.join(data,'sessions',entry.id)
  const source=findMostRecentSession(dir,entry.folder)
  if(!source)throw Error('未找到已保存的会话记录')
  return SessionManager.forkFrom(source,folder,path.join(data,'sessions',id)).getSessionFile()
}
function createRuntime(win,initialId){
  let proc,current,serial=0,writingId,stale=false,reply,cancelled
  const mode=()=>current?.mode??0
  const projects=()=>library.projectsByMode[mode()]
  const unlinked=folder=>!!projects().projectMeta[folder]?.unlinked
  function requireProject(folder){
    if(folder===root||!projects().folders.includes(folder))throw Error('当前模式下找不到项目')
  }
  function saveProjects(changes){
    const previous=library.projectsByMode
    library.projectsByMode=replaceGroup(library,mode(),changes)
    try{save()}catch(e){library.projectsByMode=previous;throw e}
  }
  function updateProject(folder,changes){
    requireProject(folder)
    const {projectMeta}=projects()
    saveProjects({projectMeta:{...projectMeta,[folder]:{...projectMeta[folder],...changes}}})
  }
  const inMode=c=>(c.mode??0)===mode()
  function findChat(id){
    const entry=library.chats.find(c=>c.id===id&&(!current||inMode(c)))
    if(!entry)throw Error('当前模式下找不到会话')
    return entry
  }
  function info(){
    const chats=library.chats.filter(inMode)
    const profiles=(library.assistants||[]).map(({id,name,avatar,deleted})=>({id,name,avatar,deleted}))
    const {folders,projectMeta}=projects()
    return {migrationWarning,assistants:profiles,lastAssistant:library.lastAssistant||'',user:displayName(),avatar:library.avatar||'',systemUser,root,mode:mode(),attachmentLimit:attachmentLimit(),library:{
      folders,projectMeta,chats,
      trash:trash.list(mode()),retention:trash.period(mode())
    }}
  }
  function settled(outcome){
    if(!writingId)return
    if(outcome&&!cancelled&&reply?.stopReason!=='aborted'){
      const entry=library.chats.find(c=>c.id===writingId)
      if(entry){
        const project=entry.folder===root?'':projects().projectMeta[entry.folder]?.title||path.basename(entry.folder)
        const preview=Array.isArray(reply?.content)?reply.content.filter(p=>p.type==='text').map(p=>p.text).join(' '):''
        const foreground=[...windows].some(([w,r])=>!w.isDestroyed()&&w.isFocused()&&!w.isMinimized()&&r.uses({kind:'chat',key:writingId}))
        reminders.finish({id:writingId,title:entry.title,project,preview,failed:outcome==='error'||reply?.stopReason==='error'||!!reply?.errorMessage},foreground)
      }
    }
    reply=null
    for(const [other,runtime] of windows)if(other!==win)runtime.invalidate(writingId)
    broadcast({type:'library-changed',reload:writingId},win)
    writingId=null
  }
  const pending=new Map()
  function promptControl(type,prompt){
    let timer
    return new Promise((resolve,reject)=>{
      if(!proc?.connected)return reject(Error('系统提示词组件未就绪，请重新打开会话'))
      const id=String(++serial)
      pending.set(id,{resolve,reject})
      timer=setTimeout(()=>{
        pending.delete(id)
        reject(Error('系统提示词组件未响应，请重新打开会话'))
      },5000)
      proc.send({id,type,prompt},err=>{
        if(err){pending.delete(id);reject(err)}
      })
    }).finally(()=>clearTimeout(timer))
  }
  function stop(){
    settled()
    const p=proc
    proc=null
    p?.kill()
    for(const job of pending.values()) job.reject(Error('Pi 已断开'))
    pending.clear()
  }
  function rpc(type,args={}){
    return new Promise((resolve,reject)=>{
      if(!proc) return reject(Error('Pi 未连接，请重新打开对话'))
      const id=String(++serial)
      pending.set(id,{resolve,reject})
      proc.stdin.write(JSON.stringify({id,type,...args})+'\n')
    })
  }
  function send(event){
    if(win&&!win.isDestroyed())win.webContents.send('pi-event',event)
  }
  function start(chat,custom){
    stop()
    const dir=path.join(data,'sessions',chat.id)
    const args=['--mode','rpc','--session-dir',dir,'--no-extensions','--no-mcp','--no-approve','--no-skills','--no-prompt-templates']
    if(fs.existsSync(dir))args.push('--continue')
    if(chat.mode!==2)args.push('--no-context-files','--system-prompt','','--append-system-prompt','')
    if(chat.mode===0)args.push('--no-tools')
    else if(chat.mode===1)args.push('--tools','read,grep,find,ls')
    else args.push('--tools','read,grep,find,ls,bash,edit,write')
    if(test)args.push('--provider','fixture','--model','fixture')
    args.push('-e',path.join(__dirname,'provider-extension.mjs'))
    const bin=path.join(appDir,'node_modules','node-win-'+process.arch,'bin')
    const p=proc=spawn(path.join(bin,'node.exe'),[path.join(appDir,'node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js'),...args],{
      cwd:chat.folder,windowsHide:true,stdio:['pipe','pipe','pipe','ipc'],
      env:{...process.env,PATH:bin+';'+process.env.PATH}
    })
    p.once('message',msg=>{if(msg==='providers'&&proc===p&&p.connected)p.send(custom)})
    p.on('message',msg=>{
      if(proc===p&&msg?.type==='prompt-response'){
        const job=pending.get(msg.id)
        pending.delete(msg.id)
        job?.resolve(msg.value)
      }
    })
    let buf='',err=''
    p.stderr.setEncoding('utf8').on('data',s=>err=(err+s).slice(-900))
    function died(e){
      if(proc!==p)return
      settled('error')
      stop()
      send({type:'failure',error:e?.message||err||'Pi 进程已退出'})
    }
    p.on('error',died).on('close',()=>died())
    p.stdin.on('error',died)
    p.stdout.setEncoding('utf8').on('data',s=>{
      if(proc!==p)return
      buf+=s
      let n
      while((n=buf.indexOf('\n'))>=0){
        const line=buf.slice(0,n)
        buf=buf.slice(n+1)
        let e
        try{e=JSON.parse(line)}catch{continue}
        if(e.type==='response'){
          const job=pending.get(e.id)
          pending.delete(e.id)
          if(job)e.success?job.resolve(e.data):job.reject(Error(e.error))
        }else if(e.type==='message_update'&&e.assistantMessageEvent?.type==='text_delta'){
          send({type:'text',delta:e.assistantMessageEvent.delta,startedAt:e.message?.timestamp})
        }else if(e.type==='tool_execution_start')send({type:'tool',name:e.toolName})
        else if(e.type==='message_end'&&e.message?.role==='assistant'&&writingId){
          reply=e.message
          send({type:'answer-end',durationMs:reply.durationMs})
        }
        else if(e.type==='agent_settled'){settled(e.aborted?null:'done');send({type:'done'})}
        else if(e.type==='extension_ui_request')p.stdin.write(JSON.stringify({type:'extension_ui_response',id:e.id,cancelled:true})+'\n')
      }
    })
  }
  let available=[],activeModel
  const modelInfo=m=>m&&available.find(a=>matches(a,m))
  const modelKey=m=>({provider:m.provider,id:m.id})
  const matches=(m,key)=>m?.provider===key.provider&&m?.id===key.id
  const selectModel=({provider,id})=>rpc('set_model',{provider,modelId:id})
  const effortKey=m=>JSON.stringify([mode(),m.provider,m.id])
  async function activateModel(choice){
    const available=await rpc('get_available_thinking_levels')
    const levels=available.levels.filter(l=>l!=='minimal')
    const preset=assistants.profile(library,current)
    const pref=(preset&&current.selectedModel&&matches(choice,current.selectedModel)&&current.sessionEffort)||
      (preset?.level&&levels.includes(preset.level)?preset.level:library.efforts?.[effortKey(choice)]?.level)
    const wanted=pref==='minimal'?'low':pref
    const level=levels.includes(wanted)?wanted:levels.includes(choice.defaultLevel)?choice.defaultLevel:
      choice.defaultLevel?levels[0]:undefined
    if(level)await rpc('set_thinking_level',{level})
    let {thinkingLevel}=await rpc('get_state')
    if(thinkingLevel==='minimal'&&levels.length){
      thinkingLevel=levels.includes('low')?'low':levels[0]
      await rpc('set_thinking_level',{level:thinkingLevel})
    }
    activeModel={...choice,levels,thinkingLevel}
    return activeModel
  }
  let projectSource
  function existingFolder(folder){
    return projects().folders.find(f=>path.relative(f,folder)==='')
  }
  async function addProject(folder,title){
    const owner=mode()
    if(!await pick(win,'project',{start:folder}))return null
    if(!(await fs.promises.stat(folder)).isDirectory())throw Error('项目文件夹不可用')
    if(existingFolder(folder))throw Error('该文件夹已在项目列表中')
    if(mode()!==owner)throw Error('模式已切换，请重新选择项目')
    const {folders,projectMeta}=projects()
    saveProjects({folders:[...folders,folder],projectMeta:title?{...projectMeta,[folder]:{title}}:projectMeta})
    return folder
  }
  const actions={
    ...assistants.actions({library,save,mode,findChat,changeChat,
      pick:kind=>pick(win,kind,{start:app.getPath('downloads')}),
      changed:()=>broadcast({type:'assistants-changed'},win)}),
    async systemPrompts(){
      const preview=mode()===2&&proc?.connected&&activeModel&&!writingId
        ?await promptControl('preview').catch(()=>null):null
      return {defaults:prompts.defaults,entries:library.systemPrompts??prompts.defaults,preview}
    },
    saveSystemPrompts({entries,original}){
      const previous=library.systemPrompts
      if(JSON.stringify(prompts.validate(original))!==JSON.stringify(prompts.validate(previous??prompts.defaults)))
        throw Error('其他窗口已修改系统提示词，请重新打开设置')
      library.systemPrompts=prompts.validate(entries)
      try{save()}catch(error){library.systemPrompts=previous;throw error}
    },
    async chooseAvatar(){
      const files=await pick(win,'avatar',{start:app.getPath('pictures'),attachmentLimit:()=>({mb:10,bytes:10485760})})
      return files?.[0]
    },
    setAccount({name:value=displayName(),avatar=library.avatar||''}){
      const name=typeof value==='string'?value.trim():''
      if(!name||/[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)||!name.replace(/[\p{Cf}\s]/gu,''))
        throw Error('请输入有效的显示名称')
      if(name!==systemUser&&Array.from(name).length>32)throw Error('显示名称最多 32 个字符')
      if(typeof avatar!=='string'||avatar.length>131072||avatar&&!/^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(avatar))
        throw Error('头像格式无效，请重新选择图片')
      const previous=[library.displayName,library.avatar]
      if(avatar)library.avatar=avatar
      else delete library.avatar
      if(name===systemUser)delete library.displayName
      else library.displayName=name
      try{save()}catch(e){[library.displayName,library.avatar]=previous;throw e}
      const account={name:displayName(),avatar}
      broadcast({type:'account-changed',account},win)
      return account
    },
    backup:opts=>backups.handle(win,opts),
    async associate(folder){
      requireProject(folder)
      if(!unlinked(folder))throw Error('项目已关联')
      const owner=mode(),group=projects()
      const dest=await pick(win,'folder',{start:root})
      if(!dest||!await pick(win,'project',{start:dest}))return
      if(group!==projects()||owner!==mode()||backups.locked())throw Error('项目已变化，请重试')
      if(existingFolder(dest)||!fs.statSync(dest).isDirectory())throw Error('请选择尚未关联的有效目录')
      const created=[],meta={...group.projectMeta}
      meta[dest]={...meta[folder]}
      delete meta[dest].unlinked
      delete meta[folder]
      const before={...library}
      try{
        const move=c=>{
          if(!inMode(c)||c.folder!==folder)return c
          if(historyBackup.sessionFile(data,c))created.push(copyHistory(c,c.id,dest))
          return {...c,folder:dest}
        }
        library.chats=library.chats.map(move)
        library.trash=library.trash.map(t=>t.folder===folder&&t.mode===owner?{...t,folder:dest,chats:t.chats.map(move)}:t)
        saveProjects({folders:group.folders.map(f=>f===folder?dest:f),projectMeta:meta})
      }catch(e){
        Object.assign(library,before)
        for(const file of created)fs.rmSync(file,{force:true})
        throw e
      }
      for(const runtime of windows.values())if(runtime.uses({kind:'project',key:folder},owner))runtime.reset()
      broadcast({type:'backup-imported',kind:'chat'})
      return dest
    },
    reminderSettings,
    setReminder:({key,value})=>saveReminder(key,value),
    async chooseReminderTone(){
      const files=await pick(win,'sound',{start:app.getPath('music'),attachmentLimit:()=>({mb:10,bytes:10485760})})
      if(!files)return null
      const [file]=files
      fs.writeFileSync(toneFile+'.tmp',file.bytes)
      fs.renameSync(toneFile+'.tmp',toneFile)
      return saveReminder('tone','custom',file.name)
    },
    reminderAudio(tone){
      if(tone==='system')return windowsSignals().systemTone()
      if(tone==='custom'&&library.reminderFile)return fs.readFileSync(toneFile)
      throw Error('请选择提示音文件')
    },
    providers:()=>({items:providers.list(),showPi:!!library.showPi,catalog:catalog.records()}),
    catalogStatus:catalog.status,
    catalogRecords:catalog.records,
    catalogSettings:catalog.configure,
    catalogUpdate:catalog.update,
    testProvider:providers.test,
    discoverModels:providers.discover,
    async saveProvider(arg){
      if([...windows.values()].some(r=>r.busy()))throw Error('请等待回复生成完毕再保存')
      if(typeof arg.showPi==='boolean'){
        library.showPi=arg.showPi
        save()
      }else await providers.save(arg)
      broadcast({type:'providers-changed'})
    },
    updateStatus:updater.status,
    updateSettings:settings=>updater.configure(settings),
    checkUpdates:()=>{void updater.check(true)},
    downloadUpdate:()=>{void updater.download()},
    cancelUpdate:updater.cancel,
    updateReleases:()=>{if(!test)return shell.openExternal(releases+'/latest')},
    installUpdate(){
      if([...windows.values()].some(r=>r.busy()))throw Error('请先等待所有窗口中的回复生成完毕')
      if(updater.apply(true))setImmediate(()=>app.quit())
    },
    info,
    search:query=>search(data,library.chats.filter(inMode),query),
    async startup(){
      if(initialId){
        const id=initialId
        initialId=null
        if(library.chats.some(c=>c.id===id))return {id}
      }
      const last=library.lastWorkspace
      if(!last||![0,1,2].includes(last.mode)||!library.projectsByMode[last.mode].folders.includes(last.folder))return null
      const stats=await fs.promises.stat(last.folder).catch(()=>null)
      return stats?.isDirectory()?last:{unavailable:true}
    },
    async open({id,mode,folder,remember=true,resume,slotFolder,assistantId}){
      if(id)current=findChat(id)
      else {
        if(![0,1,2].includes(mode))throw Error('无效的模式')
        const group=library.projectsByMode[mode]
        if(mode===0){
          folder=root
          if(assistantId==null)assistantId=(current?.mode===0?current.assistantId:library.lastAssistant)||''
          const profile=assistants.find(library,assistantId)
          if(!profile||profile.deleted)assistantId=''
        }
        if(folder===null){
          folder=slotFolder??group.lastFolder
          if(!group.folders.includes(folder))folder=root
          if(folder!==root){
            try{if(!fs.statSync(folder).isDirectory())folder=root}
            catch{folder=root}
          }
        }
        if(!group.folders.includes(folder))throw Error('当前模式下找不到工作区')
        current=library.chats.find(c=>c.id===resume&&c.folder===folder&&c.mode===mode&&!c.archivedAt)
          ??{id:randomUUID(),folder,mode,...(mode===0?{assistantId}:{})}
      }
      stale=false
      if(!projects().folders.includes(current.folder))throw Error('请先关联项目目录')
      if(unlinked(current.folder)){
        stop()
        activeModel=null
        available=[]
        return {chat:{...current,unlinked:true},info:info(),model:null,models:[],
          messages:historyBackup.offlineMessages(data,current),warning:'此项目仅可查阅。请右键项目选择「关联文件夹」后继续对话。'}
      }
      const custom=await providers.runtime()
      activeModel=null
      start(current,custom)
      const [state,choices,history]=await Promise.all([rpc('get_state'),rpc('get_available_models'),rpc('get_messages')])
      if(test&&state.model?.provider!=='fixture')throw Error('Unexpected model')
      const selectedId=current.mode===0&&!assistants.profile(library,current)?.deleted?current.assistantId||'':''
      if(remember&&(library.lastWorkspace?.mode!==current.mode||library.lastWorkspace?.folder!==current.folder||
          current.mode===0&&library.lastAssistant!==selectedId)){
        if(current.mode===0)library.lastAssistant=selectedId
        library.lastWorkspace={mode:current.mode,folder:current.folder}
        projects().lastFolder=current.folder
        save()
      }
      const builtin=choices.models.filter(m=>test?m.provider==='fixture':library.showPi&&!m.provider.startsWith('desktop-'))
        .map(({id,name,provider})=>({id,name,provider,group:'Pi · '+provider}))
      const added=custom.flatMap(({provider,config,levels})=>config.models
        .map((m,i)=>({...m,defaultLevel:levels[i]}))
        .filter(m=>choices.models.some(a=>a.provider===provider&&a.id===m.id))
        .map(({id,name,defaultLevel})=>({id,name,provider,group:config.name,defaultLevel})))
      available=test?[...builtin,...added]:[...added,...builtin]
      const modeModel=library.lastModelByMode[current.mode]
      // Explicit history opens follow the session. Slider switches follow the destination mode.
      const preset=assistants.profile(library,current)
      const preferred=preset?(current.selectedModel??modelInfo(preset.model)??modeModel):
        id?(current.selectedModel??modeModel):(modeModel??current.selectedModel)
      let target=modelInfo(preferred),warning=''
      if(preferred&&!target)warning='上次选择的模型当前不可用，请确认当前模型。'
      if(!target&&(!preferred||test))target=available[0]
      if(target){
        try{
          if(!matches(state.model,target))await selectModel(target)
          await activateModel(target)
          if(!warning&&!current.title)current.selectedModel=modelKey(target)
        }catch{warning='未能恢复上次选择的模型，请确认当前模型。'}
      }
      return {chat:current,info:info(),model:activeModel,models:available,messages:history.messages,warning}
    },
    async prompt({message,images,title,attachmentBytes=0}){
      if(unlinked(current.folder))throw Error('请先关联项目目录')
      const limit=attachmentLimit()
      if(!Number.isSafeInteger(attachmentBytes)||attachmentBytes<0||attachmentBytes>limit.bytes)
        throw Error('附件总大小不能超过 '+limit.mb+' MB')
      if([...windows.values()].some(r=>r.writing(current.id)))throw Error('此会话正在生成回复，请稍后再试')
      if(stale)throw Error('其他窗口已更新会话，请重新打开后再发送')
      if(!activeModel)throw Error('请先选择已启用的模型')
      writingId=current.id
      cancelled=false
      reply=null
      try{
        if(test){
          const {model}=await rpc('get_state')
          if(model.provider!=='fixture'||!model.baseUrl.startsWith('http://127.0.0.1:'))throw Error('Local test only')
        }
        // Don't persist or send this turn until Pi acknowledges the selected policy.
        await promptControl('set',assistants.prompt(library,current,prompts.resolve(library.systemPrompts,mode())))
        const created=!current.title
        if(created)current.title=title.slice(0,42)
        current.selectedModel=modelKey(activeModel)
        if(current.assistantId)current.sessionEffort=activeModel.thinkingLevel
        library.chats=[current,...library.chats.filter(c=>c.id!==current.id)]
        save()
        if(created)send({type:'session-created',chat:current})
        const result=await rpc('prompt',{message,images})
        if(result?.disposition==='handled')settled()
        return result
      }catch(e){settled('error');throw e}
    },
    history:async()=> (await rpc('get_messages')).messages,
    abort:()=>{cancelled=true;return rpc('abort')},
    model:async({provider,id})=>{
      if(test&&provider!=='fixture')throw Error('Local test only')
      const choice=modelInfo({provider,id})
      if(!choice)throw Error('模型未启用')
      const selected=await selectModel(choice)
      activeModel=null
      await activateModel(choice)
      current.selectedModel=modelKey(selected)
      if(current.assistantId)current.sessionEffort=activeModel.thinkingLevel
      else library.lastModelByMode[current.mode]=current.selectedModel
      save()
      return activeModel
    },
    async effort({provider,id,level}){
      if(writingId||!activeModel||!matches(activeModel,{provider,id})||!activeModel.levels.includes(level))
        throw Error('当前模型不支持此思考强度')
      const target=activeModel
      await rpc('set_thinking_level',{level})
      const {thinkingLevel}=await rpc('get_state')
      if(activeModel!==target)throw Error('模型已切换')
      target.thinkingLevel=thinkingLevel
      library.efforts??={}
      if(current.assistantId)current.sessionEffort=thinkingLevel
      else library.efforts[effortKey(target)]={level:thinkingLevel}
      save()
      return target
    },
    async folder(){
      const folder=await pick(win,'folder',{start:current?.folder||root})
      if(!folder)return null
      return existingFolder(folder)||addProject(folder)
    },
    async chooseProjectFolder(){
      const folder=await pick(win,'folder',{start:current?.folder||root})
      if(!folder)return null
      const known=existingFolder(folder)
      if(known){
        projectSource=null
        return {error:known===root?'这是默认工作区，请选择其他文件夹':'该文件夹已在项目列表中'}
      }
      projectSource={folder,mode:mode()}
      return {folder}
    },
    async createProject({folder,title}){
      if(!projectSource||folder!==projectSource.folder||mode()!==projectSource.mode)throw Error('请重新选择项目文件夹')
      if(typeof title!=='string'||!title.trim()||title.length>120)throw Error('请输入有效的项目名称')
      const added=await addProject(folder,title.trim())
      if(added)projectSource=null
      return added
    },
    attachments:used=>pick(win,'files',{start:current?.folder||root,used,attachmentLimit}),
    setAttachmentLimit(mb){
      if(!validLimit(mb))throw Error('请输入 1 至 '+maxMB+' 之间的整数')
      const previous=library.attachmentMB
      library.attachmentMB=mb
      try{save()}catch(e){library.attachmentMB=previous;throw e}
      const limit=attachmentLimit()
      broadcast({type:'attachment-limit',limit})
      return limit
    },
    renameProject({folder,title}){
      if(typeof title!=='string'||!title.trim()||title.length>120)throw Error('请输入有效的项目名称')
      updateProject(folder,{title:title.trim()})
    },
    pinProject({folder,pinned}){
      if(typeof pinned!=='boolean')throw Error('无效的置顶状态')
      updateProject(folder,{pinnedAt:pinned?Date.now():null})
    },
    foldProject({folder,folded}){
      if(typeof folded!=='boolean')throw Error('无效的项目折叠状态')
      updateProject(folder,{folded})
    },
    async revealProject(folder){
      requireProject(folder)
      if(unlinked(folder))throw Error('请先关联项目目录')
      if(!(await fs.promises.stat(folder)).isDirectory())throw Error('项目文件夹不可用')
      if(!test&&await shell.openPath(folder))throw Error('无法在资源管理器中打开该项目')
    },
    archiveProject(folder){
      requireProject(folder)
      const entries=library.chats.filter(c=>inMode(c)&&c.folder===folder&&!c.archivedAt)
      if(!entries.length)return
      const now=Date.now()
      for(const entry of entries)entry.archivedAt=now
      try{save()}catch(e){
        for(const entry of entries)delete entry.archivedAt
        throw e
      }
    },
    rename({id,title}){
      if(typeof title!=='string'||!title.trim()||title.length>120)throw Error('请输入有效的会话名称')
      changeChat(findChat(id),{title:title.trim()})
    },
    pin({id,pinned}){
      if(typeof pinned!=='boolean')throw Error('无效的置顶状态')
      changeChat(findChat(id),{pinnedAt:pinned?Date.now():null})
    },
    newWindow(id){
      findChat(id)
      return createWindow(id)
    },
    move({id,folder}){
      const entry=findChat(id)
      if(entry.folder===folder)return
      if(!projects().folders.includes(folder)||!fs.statSync(folder).isDirectory())throw Error('目标项目不可用')
      for(const [other,r] of windows){
        if(r.writing(id)||other!==win&&r.uses({kind:'chat',key:id}))throw Error('请先结束生成并关闭其他窗口中的此会话')
      }
      const file=copyHistory(entry,id,folder)
      try{changeChat(entry,{folder})}catch(e){fs.unlinkSync(file);throw e}
      if(current?.id===id)stale=true
    },
    branch(id,operation){
      const entry=findChat(id)
      if([...windows.values()].some(r=>r.writing(id)))throw Error('请等待回复完成后再创建分支')
      let snapshot
      if(operation){
        if(current?.id!==id||stale||unlinked(entry.folder))throw Error('请重新打开已关联的会话')
        snapshot=require('./message-branch.cjs')(historyBackup.transcript(data,entry),operation)
        if(snapshot.replay){
          if(!activeModel)throw Error('请先选择模型')
          const size=snapshot.replay.images.reduce((n,p)=>n+Buffer.byteLength(p.data,'base64'),0)
          if(size>attachmentLimit().bytes)throw Error('图片超过当前附件大小限制')
          snapshot.replay.attachmentBytes=size
        }
      }
      const branch={id:randomUUID(),parentChat:id,folder:entry.folder,mode:entry.mode,selectedModel:entry.selectedModel,
        assistantId:entry.assistantId,assistantPrompt:entry.assistantPrompt,sessionEffort:entry.sessionEffort,
        title:entry.title.slice(0,115)+' · 分支'}
      let file
      if(snapshot){
        if(activeModel)branch.selectedModel=modelKey(activeModel)
        const dir=path.join(data,'sessions',branch.id)
        const contents=historyBackup.writeSession(snapshot.entries,entry.folder,historyBackup.sessionFile(data,entry))
        fs.mkdirSync(dir,{recursive:true})
        file=path.join(dir,'branch-'+randomUUID()+'.jsonl')
        fs.writeFileSync(file,contents,{flag:'wx'})
      }else file=copyHistory(entry,branch.id,branch.folder)
      library.chats.unshift(branch)
      try{save()}catch(e){library.chats.shift();fs.unlinkSync(file);throw e}
      return snapshot?{id:branch.id,replay:snapshot.replay}:branch.id
    },
    messageBranch(operation){
      return actions.branch(operation.id,operation)
    },
    archive({id,archived}){
      const entry=findChat(id)
      if(!entry||typeof archived!=='boolean')throw Error('无效的会话或归档状态')
      if(Boolean(entry.archivedAt)===archived)return
      const previous=entry.archivedAt
      if(archived)entry.archivedAt=Date.now()
      else delete entry.archivedAt
      try{save()}catch(error){entry.archivedAt=previous;throw error}
    },
    remove(item){
      if(item.kind==='chat')findChat(item.key)
      if([...windows.values()].some(r=>r.uses(item,mode())))throw Error('请先退出其他窗口中的该项目或会话')
      trash.remove(item,mode())
    },
    restore:id=>trash.restore(id,mode()),
    purge:ids=>trash.purge(ids,mode()),
    retention:days=>trash.retention(days,mode()),
    login:()=>{spawn('cmd.exe',['/d','/c','start','"Pi Login"','cmd.exe','/k','pi.cmd'],{cwd:appDir,windowsHide:true}).unref()},
    copy:text=>require('electron').clipboard.writeText(text),
    async link(url){
      const u=new URL(url)
      if(!['http:','https:'].includes(u.protocol))return
      if(await pick(win,'link',{url:u.href})&&!test)await shell.openExternal(u.href)
    },
    theme:dark=>{
      const colors=windowColors(dark)
      win.setBackgroundColor(colors.color)
      win.setTitleBarOverlay(colors)
    }
  }
  return {actions,stop,mode,busy:()=>!!writingId,writing:id=>writingId===id,
    reset(){stop();stale=true;activeModel=null},
    invalidate(id){if(current?.id===id)stale=true},
    uses:(item,owner)=>item.kind==='project'?mode()===owner&&current?.folder===item.key:current?.id===item.key}
}
if(!app.requestSingleInstanceLock())app.quit()
else {
  app.on('second-instance',()=>{
    const win=windows.keys().next().value
    if(win?.isMinimized())win.restore()
    if(win?.isVisible())win.focus()
  })
  app.on('before-quit',()=>{reminders.clear();for(const r of windows.values())r.stop()})
  app.once('will-quit',()=>updater.quit())
  app.whenReady().then(async()=>{
    try{
      assistants.migrate(library,root,data,save,historyBackup.sessionFile)
      if(migrateProjects)save()
    }catch(e){migrationWarning='聊天记录迁移失败，已保留原始记录。请检查存储并重启。'+e.message}
    updater.cleanup()
    function cleanup(){
      try{if(!backups.locked()&&trash.expire())broadcast({type:'trash-changed'})}
      catch(e){console.error('回收站清理失败',e.message)}
    }
    cleanup()
    setInterval(cleanup,60000).unref()
    if(test)await require('./smoke.cjs').setup(data)
    else {
      const refreshCatalog=()=>catalog.automatic()?.catch(()=>{})
      refreshCatalog()
      setInterval(refreshCatalog,3600000).unref()
    }
    Menu.setApplicationMenu(null)
    const changes=new Set(['rename','pin','move','branch','messageBranch','folder','archive','remove','restore','purge','retention',
      'createProject','renameProject','pinProject','foldProject','archiveProject'])
    ipcMain.handle('pi',async(event,action,arg)=>{
      const win=BrowserWindow.fromWebContents(event.sender)
      const runtime=windows.get(win)
      if(!runtime||event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame)return
      if(!Object.hasOwn(runtime.actions,action))return
      if(backups.locked()&&!['backup','copy','theme','info','history','abort','updateStatus','reminderSettings'].includes(action))
        throw Error('正在处理备份，请稍后再试')
      if(runtime.mode()===0&&(['folder','move','associate','chooseProjectFolder'].includes(action)||action.endsWith('Project')||
        action==='remove'&&arg?.kind==='project'))throw Error('聊天模式不使用项目')
      const result=await runtime.actions[action](arg)
      if(changes.has(action))broadcast({type:'library-changed'},win)
      return result
    })
    await createWindow()
    if(!test){
      setTimeout(()=>updater.scheduledCheck(true),5000).unref()
      setInterval(()=>updater.scheduledCheck(),60000).unref()
    }
  })
}
async function createWindow(initialId){
  const initial=windowColors(true)
  const win=new BrowserWindow({show:false,icon:appIcon,width:1240,height:820,minWidth:760,minHeight:550,backgroundColor:initial.color,titleBarStyle:'hidden',
    titleBarOverlay:{height:38,...initial},
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,disableDialogs:true}})
  if(process.platform==='win32'){
    // Windows also needs a relaunch icon and command when pinning the development build.
    win.setAppDetails({appId,appIconPath:appIcon,appIconIndex:0,relaunchDisplayName:app.getName(),
      relaunchCommand:app.isPackaged?`"${process.execPath}"`:`"${process.execPath}" "${appDir}"`})
  }
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  win.webContents.on('will-navigate',e=>e.preventDefault())
  const runtime=createRuntime(win,initialId)
  windows.set(win,runtime)
  win.once('closed',()=>{backups.cancel(win);windows.delete(win);runtime.stop()})
  const painted=new Promise(resolve=>win.once('ready-to-show',resolve))
  await Promise.all([painted,win.loadFile(path.join(__dirname,'index.html'))])
  if(win.isDestroyed())return
  win.show()
  if(test&&!initialId)require('./smoke.cjs').check(win)
}
