// A message-only raw-input sink. No keyboard hooks, character decoding,
// keystroke logs or suppression of the user's own input. x64 Windows only.
const {randomUUID}=require('node:crypto')
function watch(notify){
  const ffi=require('koffi')
  const user=ffi.load('user32.dll'),kernel=ffi.load('kernel32.dll')
  const foreground=user.func('intptr_t __stdcall GetForegroundWindow()')
  const create=user.func('intptr_t __stdcall CreateWindowExW(uint32_t,str16,str16,uint32_t,int,int,int,int,intptr_t,intptr_t,intptr_t,intptr_t)')
  const destroy=user.func('int __stdcall DestroyWindow(intptr_t)')
  const register=user.func('int __stdcall RegisterRawInputDevices(void*,uint32_t,uint32_t)')
  const peek=user.func('int __stdcall PeekMessageW(void*,intptr_t,uint32_t,uint32_t,uint32_t)')
  const raw=user.func('uint32_t __stdcall GetRawInputData(intptr_t,uint32_t,void*,void*,uint32_t)')
  const dispatch=user.func('intptr_t __stdcall DispatchMessageW(void*)')
  const name='Local\\PiCU-'+randomUUID()
  const event=kernel.func('intptr_t __stdcall CreateEventW(void*,int,int,str16)')(null,1,0,name)
  const set=kernel.func('int __stdcall SetEvent(intptr_t)'),reset=kernel.func('int __stdcall ResetEvent(intptr_t)')
  const close=kernel.func('int __stdcall CloseHandle(intptr_t)')
  const window=create(0,'STATIC','',0,0,0,0,0,-3,0,0,0)
  const devices=Buffer.alloc(32),msg=Buffer.alloc(48),data=Buffer.alloc(128),size=Buffer.alloc(4)
  let armed=false,paused=false,closed=false,timer,last,travel=0,stamp=0,pinned
  function dispose(){
    if(closed)return
    closed=true
    clearInterval(timer)
    if(event){set(event);close(event)}
    if(window)destroy(window)
  }
  for(const offset of [0,16]){
    devices.writeUInt16LE(1,offset)
    devices.writeUInt16LE(offset?6:2,offset+2)
    devices.writeUInt32LE(0x100,offset+4) // RIDEV_INPUTSINK
    devices.writeBigInt64LE(BigInt(window),offset+8)
  }
  if(!event||!window||!register(devices,2,16)){dispose();throw Error('无法启用人工接管保护')}
  function pause(reason){
    if(paused||closed)return
    paused=true
    pinned=undefined
    set(event)
    notify(true,reason)
  }
  function pump(){
    if(closed)return
    if(armed&&!paused&&pinned!==undefined&&BigInt(foreground())!==pinned)
      pause('持续操作目标失焦，请核对前台窗口')
    for(let i=0;i<512&&peek(msg,window,255,255,1);i++){
      size.writeUInt32LE(data.length)
      const count=raw(msg.readBigInt64LE(24),0x10000003,data,size,24)
      dispatch(msg)
      if(!armed||paused||count===0xffffffff||count<40||!data.readBigUInt64LE(8))continue
      const type=data.readUInt32LE(0)
      if(type===1){
        if(!(data.readUInt16LE(26)&1))pause('检测到键盘输入')
        continue
      }
      if(type!==0||count<48)continue
      if(data.readUInt16LE(28)&0x0d55){pause('检测到鼠标按键或滚轮');continue}
      let x=data.readInt32LE(36),y=data.readInt32LE(40)
      if(data.readUInt16LE(24)&1){
        const prev=last
        last={x,y}
        if(!prev)continue
        x-=prev.x;y-=prev.y
      }
      const now=Date.now()
      if(now-stamp>160){travel=0;stamp=now}
      travel+=Math.abs(x)+Math.abs(y)
      if(travel>=12)pause('检测到鼠标移动')
    }
  }
  timer=setInterval(pump,16)
  timer.unref()
  return {name,dispose,pump,pause,get paused(){return paused},
    pin(id){
      pinned=!paused&&id!==undefined?BigInt(id):undefined
      pump()
    },
    focused(id){return BigInt(foreground())===BigInt(id)},
    arm(value){pump();armed=value;travel=0;last=null},
    resume(){
      if(!paused||closed)return
      pump()
      travel=0;last=null
      if(!reset(event))throw Error('无法恢复输入')
      paused=false
      notify(false,'用户已继续')
    }}
}
module.exports={watch}
