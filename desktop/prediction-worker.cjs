const {Worker}=require('node:worker_threads')
const {createHash}=require('node:crypto')
const path=require('node:path')

// Only reuse the loaded modules. Each job creates its own runtime, auth,
// session headers and messages. A busy worker never receives another job.
function createPool({idleMs=90000,maxIdle=2}={}){
  const idle=new Map()
  const workers=new Set()
  const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
  function renew(slot){
    clearTimeout(slot.timer)
    slot.timer=setTimeout(()=>retire(slot),idleMs)
    slot.timer.unref()
  }
  function park(slot){
    if(maxIdle<1||idle.has(slot.key))return retire(slot)
    if(idle.size>=maxIdle)retire(idle.values().next().value)
    idle.set(slot.key,slot)
    renew(slot)
    slot.worker.unref()
  }
  function retire(slot){
    if(!workers.delete(slot))return
    clearTimeout(slot.timer)
    if(idle.get(slot.key)===slot)idle.delete(slot.key)
    slot.job?.finish(null)
    void slot.worker.terminate()
  }
  function create(key,env,environmentKey){
    const worker=new Worker(path.join(__dirname,'title-worker.mjs'),{env,workerData:{predictionWorker:true}})
    const slot={key,worker,environmentKey}
    workers.add(slot)
    worker.on('error',()=>retire(slot))
    worker.on('exit',()=>retire(slot))
    worker.on('message',message=>{
      const job=slot.job
      if(!job)return retire(slot)
      if(message?.type==='usage'){
        try{job.record?.(message.metrics)}catch{retire(slot)}
        return
      }
      job.finish(message)
      if(!message||message.error)return retire(slot)
      park(slot)
    })
    return slot
  }
  // Load imports only. A spare has never received a model, history or job.
  // Once claimed it can only be reused with that request's full key.
  function warm(env=process.env){
    const environmentKey=digest(env)
    // A reply can start just before an idle thread expires. Keep the same
    // thread and its existing credential binding through the new turn.
    const ready=[...idle.values()].filter(slot=>slot.environmentKey===environmentKey)
    if(ready.length){
      for(const slot of ready)renew(slot)
      return false
    }
    if(idle.size>=maxIdle)return false
    park(create('warm:'+environmentKey,env,environmentKey))
    return true
  }
  function request(data,env,signal,record){
    signal.throwIfAborted()
    env??=process.env
    const environmentKey=digest(env)
    const key=digest([data.model,data.custom,data.test,environmentKey])
    const spare=idle.get(key)??idle.get('warm:'+environmentKey)
    const reused=!!spare
    const slot=spare??create(key,env,environmentKey)
    idle.delete(slot.key)
    slot.key=key
    clearTimeout(slot.timer)
    slot.worker.ref()
    return new Promise(resolve=>{
      const abort=()=>retire(slot)
      slot.job={record,finish(result){
        slot.job=null
        signal.removeEventListener('abort',abort)
        resolve(result?{...result,reused}:result)
      }}
      signal.addEventListener('abort',abort,{once:true})
      try{slot.worker.postMessage(data)}catch{retire(slot)}
    })
  }
  function dispose(){for(const slot of workers)retire(slot)}
  return {warm,request,dispose}
}
module.exports={createPool,...createPool()}
