const fs=require('node:fs'),path=require('node:path')
const {randomUUID}=require('node:crypto')

// All desktop windows commit through this main process. Only serialize the
// final check + publish, never generation, staging or cancellation callbacks.
const commits=new Map()
async function commit(file,before,publish){
  // Serialize both the destination name (including newly created files)
  // and the selected file identity, even across different Windows aliases.
  const keys=[process.platform==='win32'?file.toLowerCase():file]
  if(before!==null)keys.push(before)
  const next=Promise.allSettled(keys.map(key=>commits.get(key))).then(publish)
  for(const key of keys)commits.set(key,next)
  try{return await next}
  finally{for(const key of keys)if(commits.get(key)===next)commits.delete(key)}
}

let kernel
function holdDirectory(dir){
  if(process.platform!=='win32')return ()=>{}
  if(!kernel){
    const dll=require('koffi').load('kernel32.dll')
    kernel={
      open:dll.func('intptr_t __stdcall CreateFileW(str16, uint32_t, uint32_t, void*, uint32_t, uint32_t, intptr_t)'),
      close:dll.func('int __stdcall CloseHandle(intptr_t)')
    }
  }
  // FILE_TRAVERSE, share read/write but not delete, OPEN_EXISTING,
  // FILE_FLAG_BACKUP_SEMANTICS. Release as soon as the temp file is gone.
  const handle=kernel.open(path.toNamespacedPath(dir),0x20,3,null,3,0x02000000,0)
  if(handle===-1)throw Error('无法锁定保存目录，请重新选择保存位置')
  return ()=>kernel.close(handle)
}

function directoryId(real){
  const s=fs.statSync(real,{bigint:true})
  if(!s.isDirectory())throw Error('请选择文件夹')
  return [s.dev,s.ino,process.platform==='win32'?s.birthtimeNs:''].join(':')
}
function version(file){
  const s=fs.lstatSync(file,{throwIfNoEntry:false,bigint:true})
  if(!s)return null
  if(!s.isFile()||s.nlink!==1n)throw Error('请另选普通文件，不能覆盖目录或链接')
  return [s.dev,s.ino,s.size,s.ctimeNs,s.mtimeNs].join(':')
}

// Resolve a directory link once. Use the original physical path for writes
// and cleanup, even if the user-facing path later points somewhere else.
function selectedDirectory(folder){
  const dir=path.resolve(folder),real=fs.realpathSync.native(dir),parent=directoryId(real)
  function verify(){
    try{if(fs.realpathSync.native(dir)===real&&directoryId(real)===parent)return}catch{}
    throw Error('保存目录已改变或不可用，请重新选择保存位置')
  }
  async function run(action){
    verify()
    const release=holdDirectory(real)
    try{verify();return await action(real,verify)}
    finally{release()}
  }
  return {real,verify,run}
}

// Only clean up files created by this operation. A different file with the
// same temporary name must neither be published nor deleted.
async function stageFile(file,bytes){
  const handle=await fs.promises.open(file,'wx',0o600)
  let created
  function ours(){
    const s=fs.lstatSync(file,{throwIfNoEntry:false,bigint:true})
    return created&&s?.isFile()&&s.dev===created.dev&&s.ino===created.ino
  }
  async function discard(){
    if(ours())await fs.promises.unlink(file)
  }
  try{
    try{
      created=await handle.stat({bigint:true})
      await handle.writeFile(bytes)
      await handle.sync()
    }finally{await handle.close()}
    const staged=version(file)
    function verify(){
      if(!ours()||staged!==version(file))throw Error('临时文件已改变，已停止保存')
    }
    return {verify,discard}
  }catch(error){await discard();throw error}
}

// Capture the native dialog's overwrite choice before any slow export work.
function destination(file,{exclusive=false}={}){
  const parent=selectedDirectory(path.dirname(file))
  const selected=path.join(parent.real,path.basename(file)),before=version(selected)
  if(exclusive&&before!==null)throw Object.assign(Error('文件已存在，请更换文件名'),{code:'EEXIST'})
  // Replacing an 8.3 alias directly can rename the original to its short name.
  // Keep the pinned parent and use only the canonical filename from Windows.
  const target=process.platform==='win32'&&before!==null
    ?path.join(parent.real,path.basename(fs.realpathSync.native(selected))):selected
  return (bytes,check)=>parent.run(async(real,verify)=>{
    const temp=path.join(real,'.pi-'+randomUUID()+'.tmp')
    const staged=await stageFile(temp,bytes)
    let moved=false
    try{
      if(check)await check()
      await commit(target,before,async()=>{
        verify()
        staged.verify()
        if(before!==version(target)||(target!==selected&&before!==version(selected)))
          throw Error('目标文件已改变，请重新选择保存位置')
        if(before===null)await fs.promises.copyFile(temp,target,fs.constants.COPYFILE_EXCL)
        else {await fs.promises.rename(temp,target);moved=true}
      })
    }finally{if(!moved)await staged.discard()}
  })
}
module.exports={destination,selectedDirectory,stageFile}
