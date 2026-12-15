const {app,BrowserWindow,ipcMain,shell,Menu}=require('electron')
const pick=require('./picker.cjs')
const fs=require('node:fs'), path=require('node:path'), os=require('node:os')
const {spawn}=require('node:child_process')
const {randomUUID}=require('node:crypto')
const root=path.resolve(__dirname,'..')
const windowColors=dark=>dark
  ?{color:'#262624',symbolColor:'#eee'}
  :{color:'#faf9f5',symbolColor:'#444'}
const test=process.argv.includes('--smoke')
app.setName('Pi Desktop')
if(test) app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'pi-test-')))
const data=app.getPath('userData'), index=path.join(data,'library.json')
const library=fs.existsSync(index)?JSON.parse(fs.readFileSync(index,'utf8')):{chats:[],folders:[root]}
function save(){
  fs.writeFileSync(index+'.tmp',JSON.stringify(library))
  fs.renameSync(index+'.tmp',index)
}
const trash=require('./trash.cjs')({library,root,data,save})
let win,proc,current,serial=0
const pending=new Map()
function stop(){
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
function start(chat){
  stop()
  const dir=path.join(data,'sessions',chat.id)
  const args=['--mode','rpc','--session-dir',dir,'--no-extensions','--no-mcp','--no-approve','--no-skills','--no-prompt-templates']
  if(fs.existsSync(dir))args.push('--continue')
  if(chat.mode===0)args.push('--no-tools','--no-context-files')
  else if(chat.mode===1)args.push('--tools','read,grep,find,ls')
  else args.push('--tools','read,grep,find,ls,bash,edit,write')
  if(test)args.push('--provider','fixture','--model','fixture')
  const bin=path.join(root,'node_modules/node-win-x64/bin')
  const p=proc=spawn(path.join(bin,'node.exe'),[path.join(root,'node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js'),...args],{
    cwd:chat.folder,windowsHide:true,env:{...process.env,PATH:bin+';'+process.env.PATH}
  })
  let buf='',err=''
  p.stderr.setEncoding('utf8').on('data',s=>err=(err+s).slice(-900))
  function died(e){
    if(proc!==p)return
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
        send({type:'text',delta:e.assistantMessageEvent.delta})
      }else if(e.type==='tool_execution_start')send({type:'tool',name:e.toolName})
      else if(e.type==='agent_settled')send({type:'done'})
      else if(e.type==='extension_ui_request')p.stdin.write(JSON.stringify({type:'extension_ui_response',id:e.id,cancelled:true})+'\n')
    }
  })
}
const modelInfo=m=>m&&({id:m.id,name:m.name,provider:m.provider})
const modelKey=m=>({provider:m.provider,id:m.id})
const matches=(m,key)=>m?.provider===key.provider&&m?.id===key.id
const selectModel=({provider,id})=>rpc('set_model',{provider,modelId:id})
const actions={
  info:()=>({library,user:os.userInfo().username,root}),
  async startup(){
    const last=library.lastWorkspace
    if(!last||![0,1,2].includes(last.mode)||!library.folders.includes(last.folder))return null
    const stats=await fs.promises.stat(last.folder).catch(()=>null)
    return stats?.isDirectory()?last:{unavailable:true}
  },
  async open({id,mode,folder,remember=true}){
    if(id)current=library.chats.find(c=>c.id===id)
    else {
      if(![0,1,2].includes(mode)||!library.folders.includes(folder))throw Error('无效的工作区')
      current={id:randomUUID(),folder,mode}
    }
    if(!current)throw Error('找不到会话')
    start(current)
    const [state,choices,history]=await Promise.all([rpc('get_state'),rpc('get_available_models'),rpc('get_messages')])
    if(test&&state.model?.provider!=='fixture')throw Error('Unexpected model')
    if(remember&&(library.lastWorkspace?.mode!==current.mode||library.lastWorkspace?.folder!==current.folder)){
      library.lastWorkspace={mode:current.mode,folder:current.folder}
      save()
    }
    const models=choices.models.filter(m=>!test||m.provider==='fixture').map(modelInfo)
    const preferred=id?current.selectedModel:library.lastModel
    let model=state.model,warning=''
    if(preferred&&!matches(model,preferred)){
      if(models.some(m=>matches(m,preferred))){
        try{model=await selectModel(preferred)}
        catch{warning='未能恢复上次选择的模型，请确认当前模型。'}
      }else warning='上次选择的模型当前不可用，请确认当前模型。'
    }
    if(model&&!warning)current.selectedModel=modelKey(model)
    return {chat:current,model:modelInfo(model),models,messages:history.messages,warning}
  },
  async prompt({message,images,title}){
    if(test){
      const {model}=await rpc('get_state')
      if(model.provider!=='fixture'||!model.baseUrl.startsWith('http://127.0.0.1:'))throw Error('Local test only')
    }
    if(!current.title)current.title=title.slice(0,42)
    library.chats=[current,...library.chats.filter(c=>c.id!==current.id)]
    save()
    return rpc('prompt',{message,images})
  },
  history:async()=> (await rpc('get_messages')).messages,
  abort:()=>rpc('abort'),
  model:async({provider,id})=>{
    if(test&&provider!=='fixture')throw Error('Local test only')
    const selected=await selectModel({provider,id})
    library.lastModel=current.selectedModel=modelKey(selected)
    save()
    return modelInfo(selected)
  },
  async folder(){
    const folder=await pick(win,'folder',{start:current?.folder||root})
    if(!folder)return null
    const known=library.folders.find(f=>path.relative(f,folder)==='')
    if(known)return known
    if(!await pick(win,'project',{start:folder}))return null
    library.folders.push(folder)
    save()
    return folder
  },
  attachments:used=>pick(win,'files',{start:current?.folder||root,used}),
  archive({id,archived}){
    const entry=library.chats.find(c=>c.id===id)
    if(!entry||typeof archived!=='boolean')throw Error('无效的会话或归档状态')
    if(Boolean(entry.archivedAt)===archived)return
    const previous=entry.archivedAt
    if(archived)entry.archivedAt=Date.now()
    else delete entry.archivedAt
    try{save()}catch(error){entry.archivedAt=previous;throw error}
  },
  remove(item){
    if(item.kind==='project'?current?.folder===item.key:current?.id===item.key)
      throw Error('请先退出当前项目或会话')
    trash.remove(item)
  },
  restore:trash.restore,
  purge:trash.purge,
  retention:trash.retention,
  login:()=>{spawn('cmd.exe',['/d','/c','start','"Pi Login"','cmd.exe','/k','pi.cmd'],{cwd:root,windowsHide:true}).unref()},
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
if(!app.requestSingleInstanceLock())app.quit()
else {
  app.on('second-instance',()=>{
    if(win?.isMinimized())win.restore()
    if(win?.isVisible())win.focus()
  })
  app.on('before-quit',stop)
  app.whenReady().then(async()=>{
    function cleanup(){
      try{if(trash.expire())send({type:'trash-changed'})}
      catch(e){console.error('回收站清理失败',e.message)}
    }
    cleanup()
    setInterval(cleanup,60000).unref()
    if(test)await require('./smoke.cjs').setup(data)
    Menu.setApplicationMenu(null)
    const initial=windowColors(true)
    win=new BrowserWindow({show:false,width:1240,height:820,minWidth:760,minHeight:550,backgroundColor:initial.color,titleBarStyle:'hidden',
      titleBarOverlay:{height:38,...initial},
      webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,disableDialogs:true}})
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    win.webContents.on('will-navigate',e=>e.preventDefault())
    ipcMain.handle('pi',(event,action,arg)=>{
      if(event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame)return
      if(Object.hasOwn(actions,action))return actions[action](arg)
    })
    const painted=new Promise(resolve=>win.once('ready-to-show',resolve))
    await Promise.all([painted,win.loadFile(path.join(__dirname,'index.html'))])
    if(win.isDestroyed())return
    win.show()
    if(test)require('./smoke.cjs').check(win)
  })
}
