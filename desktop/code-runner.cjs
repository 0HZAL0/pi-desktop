// A fresh WASM VM with no supplied filesystem, process, network or module bridge.
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads')
const {readFileSync}=require('node:fs')
async function evaluate({source,input}){
  const {QuickJS}=await import('quickjs-wasi')
  const wasm=readFileSync(require.resolve('quickjs-wasi/quickjs.wasm'))
  const deadline=Date.now()+5000
  const vm=await QuickJS.create({wasm,memoryLimit:32*1024*1024,maxStackSize:256*1024,interruptHandler:()=>Date.now()>deadline})
  try{
    const bootstrap='globalThis.input='+JSON.stringify(input)+';'+
      '('+function(){
        let output=''
        const lines=input.split(/\r?\n/)
        globalThis.readline=()=>lines.shift()
        const format=x=>typeof x==='string'?x:JSON.stringify(x)??String(x)
        const print=(...xs)=>{
          if(output.length>131072)throw Error('输出过长')
          output+=(xs.map(format).join(' ')+'\n').slice(0,131073-output.length)
        }
        globalThis.console={log:print,info:print,warn:print,error:print,table:print}
        globalThis.print=print
        return ()=>output
      }.toString()+')()'
    const logs=vm.evalCode(bootstrap)
    const result=vm.evalCode(source)
    const read=vm.callFunction(logs,vm.undefined)
    let output=read.toString()
    if(!output&&result.typeof!=='undefined')output=result.toString()
    return {ok:true,output:output.length>131072?output.slice(0,131072)+'…（输出已截断）':output||'执行完成'}
  }finally{vm.dispose()}
}
if(!isMainThread&&workerData?.codePreview){
  evaluate(workerData).then(value=>parentPort.postMessage(value),e=>parentPort.postMessage({ok:false,output:String(e?.message||e).slice(0,4096)}))
}
function run({source,input='',language},signal){
  if(!['js','javascript'].includes(language)||typeof source!=='string'||typeof input!=='string'||
    Buffer.byteLength(source)>262144||Buffer.byteLength(input)>65536)throw Error('仅支持 256 KB 内的 JavaScript，程序输入最多 64 KB')
  return new Promise((resolve,reject)=>{
    if(signal.aborted)return reject(Error('已停止'))
    const worker=new Worker(__filename,{workerData:{codePreview:true,source,input},resourceLimits:{maxOldGenerationSizeMb:96}})
    let done=false
    function finish(value){
      if(done)return
      done=true
      clearTimeout(timer)
      signal.removeEventListener('abort',cancel)
      void worker.terminate()
      resolve(value)
    }
    const cancel=()=>finish({ok:false,output:'已停止'})
    const timer=setTimeout(()=>finish({ok:false,output:'隔离运行超时，已停止'}),8000)
    signal.addEventListener('abort',cancel,{once:true})
    worker.once('message',finish)
    worker.once('error',()=>finish({ok:false,output:'隔离环境不可用，未在本机执行'}))
    worker.once('exit',()=>finish({ok:false,output:'隔离环境已退出'}))
  })
}
module.exports={run}
