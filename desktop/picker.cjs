const {dialog,WebContentsView,ipcMain}=require('electron')
const fs=require('node:fs/promises'),path=require('node:path')
const images={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif'}
const types={
  avatar:['头像',Object.keys(images)],
  sound:['提示音',['mp3','wav','ogg','flac']],
  knowledge:['知识库文档',['md','txt','csv','json','pdf','docx','xlsx']],
  assistant:['助手配置',['json']],
  mcp:['MCP 配置',['json']],
  executable:['本地服务程序',['exe']],
  skill:['技能文档',['md']],
  pichat:['聊天记录备份',['pichat']],
  piconfig:['配置备份',['piconfig']]
}
function local(value){
  if(typeof value!=='string'||!/^[a-z]:[\\/]/i.test(value)||value.slice(2).includes(':'))throw Error('请选择本机磁盘上的文件或目录')
  return path.normalize(value)
}
function mime(name,kind){
  const ext=path.extname(name).slice(1).toLowerCase()
  if(!types[kind][1].includes(ext))return null
  return kind==='avatar'?images[ext]:kind==='sound'?'audio':kind==='knowledge'?'document':'text/plain'
}
async function readFiles(paths,used,limit,kind){
  if(!Array.isArray(paths)||!paths.length)throw Error('请选择文件')
  if(kind!=='knowledge'&&paths.length!==1)throw Error('请选择一个文件')
  const files=[]
  for(const value of paths){
    const full=local(value),name=path.basename(full),type=mime(name,kind)
    const stat=await fs.lstat(full)
    if(!type||!stat.isFile())throw Error('请选择支持的文件')
    const file=await fs.open(full,'r')
    try{
      const {size}=await file.stat()
      if(size+used>limit.bytes)throw Error('文件总大小不能超过 '+limit.mb+' MB')
      const bytes=Buffer.alloc(size)
      const read=await file.read(bytes,0,size,0)
      if(read.bytesRead!==size)throw Error('文件内容已改变，请重新选择')
      used+=size
      files.push({name,type,bytes,...(kind==='knowledge'?{path:full}:{})})
    }finally{await file.close()}
  }
  return files
}

// This isolated view only confirms trust/links and validates a selected sound.
// It has no file browsing or path submission API.
let active=null
ipcMain.handle('picker',async(event,op)=>{
  const session=active
  if(!session||event.sender!==session.view.webContents||event.senderFrame!==event.sender.mainFrame)throw Error('确认窗口已关闭')
  if(op==='init')return session.config
  if(op==='cancel')session.finish(null)
  if(op==='accept')session.finish(true)
})
function confirm(win,config){
  const view=new WebContentsView({webPreferences:{
    preload:path.join(__dirname,'picker-preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,disableDialogs:true
  }})
  view.setBackgroundColor('#00000000')
  const wc=view.webContents
  wc.setWindowOpenHandler(()=>({action:'deny'}))
  wc.on('will-navigate',e=>e.preventDefault())
  const resize=()=>{
    const [width,height]=win.getContentSize()
    view.setBounds({x:0,y:0,width,height})
  }
  return new Promise((resolve,reject)=>{
    function finish(result,error){
      if(active?.view!==view)return
      active=null
      win.off('resize',resize)
      win.off('closed',closed)
      if(config.kind!=='sound'&&!win.isDestroyed()){
        win.contentView.removeChildView(view)
        win.webContents.focus()
      }
      if(!wc.isDestroyed())wc.close()
      if(error)reject(error)
      else resolve(result)
    }
    const closed=()=>finish(null)
    active={view,config,finish}
    win.once('closed',closed)
    wc.once('destroyed',closed)
    wc.once('render-process-gone',closed)
    if(config.kind!=='sound'){
      win.on('resize',resize)
      resize()
      win.contentView.addChildView(view)
    }
    wc.loadFile(path.join(__dirname,'picker.html')).then(()=>{
      if(active?.view===view&&config.kind!=='sound')wc.focus()
    }).catch(error=>finish(null,error))
  })
}

const choosing=new WeakSet()
module.exports=async function pick(win,kind,{start,url,attachmentLimit,name,title}={}){
  if(choosing.has(win)||win.isDestroyed())return null
  choosing.add(win)
  try{
    if(kind==='project'||kind==='link'){
      if(active)return null
      return await confirm(win,{kind,start,url})
    }
    if(kind==='save'||kind==='projectSave'){
      if(!name||name!==path.basename(name)||/[:<>*?"|\\/\x00-\x1f]/.test(name))throw Error('无效的文件名')
      const ext=path.extname(name).slice(1)
      const result=await dialog.showSaveDialog(win,{
        title:title||'另存为',defaultPath:path.join(start,name),properties:['showOverwriteConfirmation'],
        filters:kind==='projectSave'?[{name:'所有文件',extensions:['*']}]:[{name:ext.toUpperCase()+' 文件',extensions:[ext]}]
      })
      if(result.canceled||!result.filePath||win.isDestroyed())return null
      const file=local(result.filePath)
      if(kind==='save'&&path.extname(file).toLowerCase()!=='.'+ext.toLowerCase())throw Error('请使用 .'+ext+' 扩展名')
      return file
    }
    const folder=kind==='folder'||kind==='destination'
    if(!folder&&!Object.hasOwn(types,kind))throw Error('无效的文件选择类型')
    const options=folder?{
      title:title||(kind==='destination'?'选择导出目录':'选择文件夹'),properties:['openDirectory','createDirectory']
    }:{
      title:title||'选择'+types[kind][0],filters:[{name:types[kind][0],extensions:types[kind][1]}],
      properties:kind==='knowledge'?['openFile','multiSelections']:['openFile']
    }
    const result=await dialog.showOpenDialog(win,{...options,defaultPath:start})
    if(result.canceled||!result.filePaths?.length||win.isDestroyed())return null
    const file=local(result.filePaths[0])
    if(folder){
      if(!(await fs.stat(file)).isDirectory())throw Error('请选择文件夹')
      return file
    }
    if(kind==='executable'){
      if(!mime(file,kind)||!(await fs.lstat(file)).isFile())throw Error('请选择本机的 .exe 程序')
      return file
    }
    if(['assistant','pichat','piconfig'].includes(kind)){
      const stat=await fs.lstat(file)
      if(!stat.isFile()||!mime(file,kind))throw Error('请选择对应类型的文件')
      if(stat.size>257*1024*1024)throw Error('备份文件过大')
      return file
    }
    const files=await readFiles(result.filePaths,0,attachmentLimit(),kind)
    if(win.isDestroyed())return null
    if(kind==='sound'){
      if(active)throw Error('请先完成当前确认')
      if(!await confirm(win,{kind,audio:files[0].bytes}))throw Error('无法播放该音频，请选择其他文件')
    }
    return files
  }finally{choosing.delete(win)}
}
