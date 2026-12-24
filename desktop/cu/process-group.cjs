// Only launched actors and their descendants belong to the job. Never attach
// to windows found by title, or to a pre-existing browser or Office process.
let native
function windows(){
  if(native)return native
  const koffi=require('koffi')
  const kernel=koffi.load('kernel32.dll')
  const basic=koffi.struct({
    PerProcessUserTimeLimit:'int64_t',PerJobUserTimeLimit:'int64_t',LimitFlags:'uint32_t',
    MinimumWorkingSetSize:'size_t',MaximumWorkingSetSize:'size_t',ActiveProcessLimit:'uint32_t',
    Affinity:'uintptr_t',PriorityClass:'uint32_t',SchedulingClass:'uint32_t'
  })
  const limits=koffi.struct({
    BasicLimitInformation:basic,IoInfo:koffi.array('uint64_t',6),
    ProcessMemoryLimit:'size_t',JobMemoryLimit:'size_t',PeakProcessMemoryUsed:'size_t',PeakJobMemoryUsed:'size_t'
  })
  const buffer=Buffer.alloc(koffi.sizeof(limits))
  buffer.writeUInt32LE(0x2000,koffi.offsetof(basic,'LimitFlags')) // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
  native={buffer,
    create:kernel.func('intptr_t __stdcall CreateJobObjectW(void*, str16)'),
    configure:kernel.func('int __stdcall SetInformationJobObject(intptr_t, int, void*, uint32_t)'),
    open:kernel.func('intptr_t __stdcall OpenProcess(uint32_t, int, uint32_t)'),
    assign:kernel.func('int __stdcall AssignProcessToJobObject(intptr_t, intptr_t)'),
    close:kernel.func('int __stdcall CloseHandle(intptr_t)')}
  return native
}
function supervise(child){
  if(process.platform!=='win32'||!child.pid)return
  let api,job,actor
  const release=()=>{
    if(job){api.close(job);job=undefined}
  }
  try{
    api=windows()
    job=api.create(null,null)
    actor=api.open(0x101,0,child.pid) // PROCESS_SET_QUOTA | PROCESS_TERMINATE
    if(!job||!actor||!api.configure(job,9,api.buffer,api.buffer.length)||!api.assign(job,actor))
      throw Error('不能建立插件进程组')
    child.once('exit',release)
  }catch(error){
    release()
    child.kill()
    throw error
  }finally{
    if(actor)api.close(actor)
  }
}
module.exports=supervise
