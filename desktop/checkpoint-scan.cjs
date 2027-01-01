// File traversal and UTF-8 validation must never run in Electron's UI loop.
// Keep at most one spare thread for the matching post-command snapshot.
const fs=require('node:fs'),path=require('node:path')
const {isUtf8}=require('node:buffer')
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads')
const excluded=new Set(['.git','node_modules','dist','build','.venv','vendor','target'])
function capture(file){
  const stat=fs.lstatSync(file,{throwIfNoEntry:false})
  if(!stat)return null
  if(!stat.isFile()||stat.nlink>1||stat.size>2*1024*1024)throw Error('检查点仅支持 2 MB 以内的普通文件')
  const bytes=fs.readFileSync(file)
  if(bytes.includes(0)||!isUtf8(bytes))throw Error('检查点仅支持 UTF-8 文本')
  return bytes.toString('utf8')
}
function scan(root){
  const out=new Map()
  let size=0,visited=0
  function walk(dir){
    for(const item of fs.readdirSync(dir,{withFileTypes:true})){
      if(++visited>1500||size>=12*1024*1024){out.partial=true;return}
      if(item.isSymbolicLink()||excluded.has(item.name))continue
      const file=path.join(dir,item.name)
      try{
        if(item.isDirectory())walk(file)
        else if(item.isFile()&&!item.name.startsWith('.env')){
          const text=capture(file)
          if(text!==null){size+=Buffer.byteLength(text);out.set(file,text)}
        }
      }catch{out.partial=true}
    }
  }
  walk(root)
  return out
}
if(!isMainThread&&workerData?.checkpointScan){
  parentPort.on('message',root=>{
    try{
      const files=scan(root)
      // Structured cloning a Map drops its custom properties.
      parentPort.postMessage({files,partial:files.partial})
    }catch(error){parentPort.postMessage({error:error.message})}
  })
}
let spare
function park(worker){
  if(spare){void worker.terminate();return}
  function release(){
    clearTimeout(timer)
    worker.off('exit',release).off('error',release)
    if(spare?.worker===worker)spare=null
  }
  const timer=setTimeout(()=>{release();void worker.terminate()},5000).unref()
  spare={worker,release}
  worker.once('exit',release).once('error',release)
  worker.unref()
}
function scanAsync(root){
  return new Promise((resolve,reject)=>{
    const worker=spare?.worker||new Worker(__filename,{workerData:{checkpointScan:true}})
    spare?.release()
    worker.ref()
    const cleanup=()=>{
      worker.off('message',receive)
      worker.off('error',fail)
      worker.off('exit',exited)
    }
    function fail(error){
      cleanup()
      void worker.terminate()
      reject(error)
    }
    function exited(){fail(Error('项目扫描进程已结束'))}
    function receive({files,partial,error}){
      cleanup()
      park(worker)
      if(error)return reject(Error(error))
      if(partial)files.partial=true
      resolve(files)
    }
    worker.once('message',receive).once('error',fail).once('exit',exited)
    try{worker.postMessage(root)}catch(error){fail(error)}
  })
}
module.exports={capture,scan,scanAsync}
