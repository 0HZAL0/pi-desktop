// Manual pause shares a native event with the worker. Motion.cs checks foreground
// during each gesture. A focus change between actions is not a takeover.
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
  let paused=false,closed=false,isVisible,read
  function dispose(){
    if(closed)return
    closed=true
    set(event)
    close(event)
  }
  function pause(reason,manual=false){
    if(paused||closed)return
    paused=true
    set(event)
    notify(true,reason,manual)
  }
  // Sample only during native pointer operations. Never follow the user's
  // cursor while the model is thinking or performing a background operation.
  function track(publish){
    read??=user.func('int __stdcall GetPhysicalCursorPos(void*)')
    const point=Buffer.alloc(8)
    let last
    function sample(){
      if(closed||paused||!read(point))return
      const x=point.readInt32LE(),y=point.readInt32LE(4)
      if(last?.x===x&&last.y===y)return
      publish(last={x,y,phase:'drag'})
    }
    const timer=setInterval(sample,32)
    return ()=>{clearInterval(timer);sample()}
  }
  return {name,dispose,pause,track,get paused(){return paused},
    visible(id){
      isVisible??=user.func('int __stdcall IsWindowVisible(intptr_t)')
      return !!isVisible(BigInt(id))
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
