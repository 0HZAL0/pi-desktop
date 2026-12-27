const {app,WebContentsView,ipcMain}=require('electron')
const fs=require('node:fs/promises'), path=require('node:path')
const images={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif'}
const text=/\.(txt|md|json|py|js|ts|jsx|tsx|rs|css|html?|ya?ml|xml|log|csv|java|go|cpp|c|toml|mjs|cjs|sql|svg|ini|bat|cmd|ps1|sh|vue|svelte|h|cs|rb|php|swift|kt|rtf|tsv)$/i
function mime(name,kind){
  if(kind==='attachments')return require('./attachment-types.js').kind(name)||'path'
  if(kind==='knowledge')return /\.(md|txt|csv|json|pdf|docx|xlsx)$/i.test(name)?'document':null
  if(kind==='assistant')return path.extname(name).toLowerCase()==='.json'?'backup':null
  if(kind==='avatar')return images[path.extname(name).toLowerCase()]||null
  if(kind==='piconfig'||kind==='pichat')return path.extname(name).toLowerCase()==='.'+kind?'backup':null
  if(kind==='sound')return /\.(mp3|wav|ogg|flac)$/i.test(name)?'audio':null
  return images[path.extname(name).toLowerCase()] || (text.test(name)?'text/plain':null)
}
function local(value){
  if(typeof value!=='string'||!/^[a-z]:[\\/]/i.test(value)||value.slice(2).includes(':'))throw Error('请输入本机绝对路径')
  return path.normalize(value)
}
async function browse(value,kind){
  const dir=local(value)
  const items=await fs.readdir(dir,{withFileTypes:true})
  const entries=[]
  for(const item of items){
    if(item.isDirectory())entries.push({name:item.name,dir:true})
    else if(kind!=='folder'&&item.isFile()&&mime(item.name,kind))entries.push({name:item.name,dir:false})
  }
  entries.sort((a,b)=>Number(b.dir)-Number(a.dir)||a.name.localeCompare(b.name,'zh-CN',{numeric:true}))
  return {dir,parent:path.dirname(dir),entries}
}
async function locateDrop(paths,kind){
  if(!paths?.[0])throw Error('请从资源管理器拖入本地文件或文件夹')
  const first=local(paths[0])
  const stat=await fs.lstat(first)
  const result=await browse(path.dirname(first),kind)
  const names=new Set(paths.map(file=>path.normalize(file).toLowerCase()))
  // Match against the same filtered listing used for clicks, including its original casing.
  const matches=result.entries.filter(item=>names.has(path.join(result.dir,item.name).toLowerCase()))
  result.located=matches.find(item=>item.name.toLowerCase()===path.basename(first).toLowerCase())?.name
  result.files=matches.filter(item=>!item.dir).map(item=>path.join(result.dir,item.name))
  result.directory=stat.isDirectory()
  return result
}
async function readFiles(paths,used,limit,kind){
  if(!Array.isArray(paths)||!paths.length)throw Error('请选择文件')
  if(kind==='sound'&&paths.length!==1)throw Error('请选择一个音频文件')
  if(kind==='avatar'&&paths.length!==1)throw Error('请选择一张图片')
  const files=[]
  for(const value of paths){
    const full=local(value),name=path.basename(full),type=mime(name,kind)
    const stat=await fs.lstat(full)
    if(!type||!stat.isFile())throw Error('请选择支持的文件')
    if(type==='path'){
      files.push({name,type,path:full,size:stat.size})
      continue
    }
    const file=await fs.open(full,'r')
    try{
      const {size}=await file.stat()
      if(size+used>limit.bytes)throw Error('文件总大小不能超过 '+limit.mb+' MB')
      const bytes=Buffer.alloc(size)
      const read=await file.read(bytes,0,size,0)
      if(read.bytesRead!==size)throw Error('文件内容已改变，请重新选择')
      used+=size
      files.push({name,type,bytes,...(kind==='attachments'||kind==='knowledge'?{path:full}:{})})
    }finally{await file.close()}
  }
  return files
}

// Only the temporary, trusted picker can browse files or approve a URL.
// The chat renderer never receives a general-purpose filesystem bridge.
let active=null
ipcMain.handle('picker',async(event,op,value)=>{
  const session=active
  if(!session||event.sender!==session.view.webContents||event.senderFrame!==event.sender.mainFrame)throw Error('选择器已关闭')
  const {config,finish}=session
  try{
    if(op==='init')return config
    if(op==='cancel'){finish(null);return}
    if(config.kind==='link'||config.kind==='project'){
      if(op==='accept')finish(true)
      return
    }
    const kind=config.kind==='destination'?'folder':config.kind
    if(op==='browse')return await browse(value,kind)
    if(op==='drop')return await locateDrop(value,kind)
    if(config.kind==='sound'&&op==='decoded'&&session.audio){
      finish(session.audio)
      return
    }
    if(op==='accept'){
      if(config.kind==='assistant'||config.kind==='piconfig'||config.kind==='pichat'){
        const file=local(value[0])
        const stat=await fs.lstat(file)
        if(!stat.isFile()||!mime(file,config.kind))throw Error('请选择对应类型的备份文件')
        if(stat.size>257*1024*1024)throw Error('备份文件过大')
        finish(file)
      }else if(config.kind==='folder'||config.kind==='destination'){
        const folder=local(value)
        if(!(await fs.stat(folder)).isDirectory())throw Error('请选择文件夹')
        finish(folder)
      }else{
        const files=await readFiles(value,session.used,session.attachmentLimit(),config.kind)
        if(config.kind==='sound'){
          session.audio=files
          return {audio:files[0].bytes}
        }
        finish(files)
      }
    }
  }catch(e){
    return {error:({ENOENT:'找不到文件或目录',ENOTDIR:'请输入文件夹路径',EACCES:'没有访问权限',EPERM:'没有访问权限',EBUSY:'文件正在使用中'})[e.code]||e.message}
  }
})
module.exports=function pick(win,kind,{start,url,used=0,attachmentLimit}){
  if(active)return Promise.resolve(null)
  const config={kind,start,url,limitMB:attachmentLimit?.().mb,
    locations:['home','desktop','documents','downloads','pictures'].map(key=>app.getPath(key))}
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
      if(!win.isDestroyed()){
        win.contentView.removeChildView(view)
        win.webContents.focus()
      }
      if(!wc.isDestroyed())wc.close()
      if(error)reject(error)
      else resolve(result)
    }
    const closed=()=>finish(null)
    active={view,config,finish,attachmentLimit,used:Number.isSafeInteger(used)&&used>=0?used:0}
    win.once('closed',closed)
    wc.once('destroyed',closed)
    wc.once('render-process-gone',closed)
    win.on('resize',resize)
    resize()
    win.contentView.addChildView(view)
    wc.loadFile(path.join(__dirname,'picker.html')).then(()=>{
      if(active?.view===view)wc.focus()
    }).catch(error=>finish(null,error))
  })
}
