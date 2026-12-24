// Manual pause and foreground protection share a native event with the input worker.
// The separate desktop guard handles double Esc.
const {randomUUID}=require('node:crypto')
function watch(notify,ffi=require('koffi')){
  const user=ffi.load('user32.dll'),kernel=ffi.load('kernel32.dll')
  const foreground=user.func('intptr_t __stdcall GetForegroundWindow()')
  const name='Local\\PiCU-'+randomUUID()
  const event=kernel.func('intptr_t __stdcall CreateEventW(void*,int,int,str16)')(null,1,0,name)
  const set=kernel.func('int __stdcall SetEvent(intptr_t)'),reset=kernel.func('int __stdcall ResetEvent(intptr_t)')
  const close=kernel.func('int __stdcall CloseHandle(intptr_t)')
  if(!event)throw Error('无法启用人工接管保护')
  let paused=false,closed=false,pinned
  function dispose(){
    if(closed)return
    closed=true
    clearInterval(timer)
    set(event)
    close(event)
  }
  function pause(reason,manual=false){
    if(paused||closed)return
    paused=true
    pinned=undefined
    set(event)
    notify(true,reason,manual)
  }
  function pump(){
    if(closed)return
    if(!paused&&pinned!==undefined&&BigInt(foreground())!==pinned)
      pause('持续操作目标失焦，请核对前台窗口')
  }
  const timer=setInterval(pump,16)
  timer.unref()
  return {name,dispose,pump,pause,get paused(){return paused},
    pin(id){
      pinned=!paused&&id!==undefined?BigInt(id):undefined
      pump()
    },
    focused(id){return BigInt(foreground())===BigInt(id)},
    resume(){
      if(!paused||closed)return
      if(!reset(event))throw Error('无法恢复输入')
      paused=false
      notify(false,'用户已继续')
    }}
}
module.exports={watch}
