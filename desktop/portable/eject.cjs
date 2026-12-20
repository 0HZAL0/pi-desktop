const path=require('node:path')
const fs=require('node:fs')
const {spawn}=require('node:child_process')

// The first process only acknowledges that an off-drive worker is waiting
// for this exact Pi process. Only that worker can report a successful eject.
function handoff(executable=process.execPath,start=spawn){
  const cwd=path.dirname(executable)
  const helper=path.join(cwd,'PiEject.exe')
  if(!fs.lstatSync(helper,{throwIfNoEntry:false})?.isFile())
    throw Error('缺少安全弹出工具，请恢复 App 中的 PiEject.exe')
  return new Promise((resolve,reject)=>{
    const child=start(helper,['--pi',String(process.pid)],{cwd,windowsHide:true,stdio:'ignore',detached:true})
    child.once('error',reject)
    child.once('exit',code=>code===0?resolve():reject(Error('未能准备安全弹出。请检查 USB 设备和本机临时目录。')))
  })
}

async function prepare({portable,busy,save,session,eject,launch=handoff}){
  if(portable.exiting||portable.changing||portable.pendingActions||busy())
    throw Error('请等待所有任务、备份和密码操作完成')
  portable.exiting=true
  try{
    save()
    session.flushStorageData()
    await session.cookies.flushStore()
    if(eject)await launch()
  }catch(error){
    portable.exiting=false
    throw error
  }
}
module.exports={handoff,prepare}
