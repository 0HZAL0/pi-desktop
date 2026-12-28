const fs=require('node:fs')
const path=require('node:path')
const {spawn}=require('node:child_process')
const {createInterface}=require('node:readline')
const exe=path.join(__dirname,'bin','PiWindow.exe')
const available=()=>process.platform==='win32'&&process.arch==='x64'&&fs.existsSync(exe)
const tokenAccessDenied=-2 // PiWindow.TokenAccessDenied
// A denied query can only go to the helper for verification, never to the
// ordinary input path. Other unknown or system integrity levels stay blocked.
function needsHelper({integrity,birth},full,policy,childPid){
  const denied=integrity===tokenAccessDenied
  if(!birth||!Number.isInteger(integrity)||(!denied&&integrity<0x1000)||integrity>=0x4000)
    throw Error('无法核实窗口权限，或目标属于系统保护进程')
  if(!denied&&integrity<0x3000)return false
  if(!full||!['ask','turn'].includes(policy)||childPid)
    throw Error((denied?'Windows 拒绝读取窗口权限。':'检测到管理员窗口。')+'需要完全访问和单独的管理员授权，不支持提权操作托管窗口')
  return true
}

// One bridge per authorized top-level window. Only the host chooses scope,
// executable and arguments. No model input is passed to ShellExecute.
async function connect(root,event,signal,minutes){
  signal.throwIfAborted()
  if(!available())throw Error('当前版本未包含 x64 管理员辅助程序，无法操作管理员应用')
  const child=spawn(exe,['--bridge',String(root.pid),String(root.windowId),event,root.birth,String(minutes)],
    {cwd:path.dirname(exe),windowsHide:true,stdio:['pipe','pipe','ignore']})
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
  const close=()=>{if(!child.killed)child.kill()}
  signal.addEventListener('abort',close,{once:true})
  child.once('close',()=>signal.removeEventListener('abort',close))
  child.once('error',()=>child.stdout.destroy())
  child.stdin.on('error',close)
  try{
    if((await lines.next()).value!=='ready')throw Error('管理员授权未完成，已取消或目标不受支持')
    return {close,async call({action,handle,title,ref,text,query}){
      if(!child.stdin.writable)throw Error('管理员授权已结束')
      child.stdin.write(JSON.stringify({action,handle,title,ref,text,query})+'\n')
      const {value,done}=await lines.next()
      if(done)throw Error('管理员辅助进程已退出，操作结果待核对')
      const result=JSON.parse(value)
      if(result.error&&result.dispatched!==false)throw Error(result.error)
      return result
    }}
  }catch(e){close();throw e}
}
// Packaged apps commonly run at Low behind a Medium ApplicationFrameHost.
// Both PIDs and creation times are independently checked in the worker.
function checkHosted({integrity,childIntegrity},previous){
  if(!Number.isInteger(integrity)||integrity<0x1000||integrity>=0x3000||
     !(childIntegrity===integrity||integrity===0x2000&&childIntegrity===0x1000)||
     previous!==undefined&&previous!==childIntegrity)
    throw Error('托管应用权限无法核实或已经变化')
}
module.exports={connect,available,needsHelper,tokenAccessDenied,checkHosted}
