// Keep the emergency stop and desktop lock in the host, outside Pi RPC.
const koffi=require('koffi')
function doubleEscape(stop){
  let down=false,previous=-Infinity
  return (held,now)=>{
    if(held&&!down){
      if(now-previous<1000)stop('escape')
      previous=now
    }
    down=held
  }
}
function guard(stop,isolatedBrowser=false){
  const kernel=koffi.load('kernel32.dll'),user=koffi.load('user32.dll')
  const create=kernel.func('intptr_t __stdcall CreateMutexW(void*,int,str16)')
  const wait=kernel.func('uint32_t __stdcall WaitForSingleObject(intptr_t,uint32_t)')
  const release=kernel.func('int __stdcall ReleaseMutex(intptr_t)')
  const close=kernel.func('int __stdcall CloseHandle(intptr_t)')
  const key=user.func('int16_t __stdcall GetAsyncKeyState(int)')
  const handle=create(null,0,isolatedBrowser?null:'Local\\PiDesktopComputerUse')
  if(!handle)throw Error('无法建立桌面锁')
  if(![0,128].includes(wait(handle,0))){close(handle);throw Error('桌面正由其他任务使用')}
  let closed=false
  const sample=doubleEscape(stop)
  const timer=setInterval(()=>sample(key(27)<0,performance.now()),20)
  const interrupt=()=>stop('interrupt')
  process.once('SIGINT',interrupt)
  return ()=>{
    if(closed)return
    closed=true
    clearInterval(timer)
    process.removeListener('SIGINT',interrupt)
    release(handle)
    close(handle)
  }
}
module.exports=guard
module.exports.doubleEscape=doubleEscape
