// Same Win32 mutex as the installed CU worker, even across Pi instances.
// The worker owns the lock until its process exits, including during cleanup.
import koffi from 'koffi'
export function lockDesktop(){
  const kernel=koffi.load('kernel32.dll')
  const create=kernel.func('intptr_t __stdcall CreateMutexW(void*,int,str16)')
  const wait=kernel.func('uint32_t __stdcall WaitForSingleObject(intptr_t,uint32_t)')
  const close=kernel.func('int __stdcall CloseHandle(intptr_t)')
  const handle=create(null,0,'Local\\PiDesktopComputerUse')
  if(!handle)throw Error('无法建立桌面锁')
  if(![0,128].includes(wait(handle,0))){
    close(handle)
    throw Error('桌面正由其他任务使用')
  }
  const release=kernel.func('int __stdcall ReleaseMutex(intptr_t)')
  let held=true
  const unlock=()=>{
    if(!held)return
    held=false
    release(handle)
    close(handle)
    process.removeListener('exit',unlock)
  }
  process.once('exit',unlock)
  return unlock
}
