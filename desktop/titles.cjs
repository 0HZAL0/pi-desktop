const path=require('node:path')
const {Worker}=require('node:worker_threads')
const {pin}=require('./parameters.cjs')

// Only a validated layout distinguishes the user's own text from appended files.
function question(message,layout){
  if(!Number.isSafeInteger(layout?.question)||layout.question<1||layout.question>message.length)return ''
  const text=(layout.plain??message.slice(0,layout.question)).trim()
  if(text==='请分析附件。'&&(layout.files.length||layout.images.length))return ''
  return Array.from(text.slice(0,4000)).slice(0,2000).join('')
}
function clean(value){
  if(typeof value!=='string')return ''
  const text=value.replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi,'').trim()
  if(!text||/[\r\n]|<\/?think\b/i.test(text))return ''
  const title=text.replace(/^(?:#+\s*|(?:会话)?标题\s*[:：]\s*|title\s*:\s*)/i,'')
    .replace(/^[\s"'“‘「『`*]+|[\s"'”’」』`*。]+$/gu,'').replace(/[\p{Cc}\p{Cf}]/gu,'').replace(/\s+/g,' ').trim()
  return /[\p{L}\p{N}]/u.test(title)&&title.length<=42?title:''
}
function request(data,env,signal,onUsage){
  return new Promise((resolve,reject)=>{
    signal.throwIfAborted()
    const worker=new Worker(path.join(__dirname,'title-worker.mjs'),{workerData:data,env})
    const stop=()=>{worker.terminate();resolve('')}
    signal.addEventListener('abort',stop,{once:true})
    worker.on('message',value=>{
      if(value?.type==='usage'){
        try{onUsage?.(value.metrics)}catch(error){reject(error);worker.terminate()}
        return
      }
      resolve(value)
      worker.terminate()
    })
    worker.once('error',reject)
    worker.once('exit',()=>{signal.removeEventListener('abort',stop);resolve('')})
  })
}
function createTitles({library,save,rename,locked,record,generate=request}){
  const jobs=new Map()
  const waiting=[]
  let active=0
  const matches=(model,pref=library.titleModel)=>!!(model&&pref&&pin(model)===pref.pin)
  function cancel(id){
    if(id!=null){jobs.get(id)?.abort();jobs.delete(id);return}
    for(const job of jobs.values())job.abort()
    jobs.clear()
  }
  function configure(model){
    const previous=library.titleModel
    if(model)library.titleModel={provider:model.provider,id:model.id,pin:pin(model)}
    else delete library.titleModel
    try{save()}catch(e){library.titleModel=previous;throw e}
    cancel()
  }
  // Capture consent and the provisional name at first send, not at completion.
  function prepare(chat,model,message,layout){
    if(!matches(model))return
    const text=question(message,layout)
    if(!text)return
    return {chat,model,text,original:chat.title,pref:library.titleModel}
  }
  async function run(task,resolve){
    if(!task)return
    const {chat,model,text,original,pref}=task
    const valid=()=>library.titleModel===pref&&library.chats.includes(chat)&&chat.title===original&&!locked()
    if(!valid()||jobs.has(chat.id))return
    const job=new AbortController()
    jobs.set(chat.id,job)
    // Limit simultaneous SDK workers without dropping a fourth completed chat.
    if(active>=3)await new Promise(resume=>waiting.push(resume))
    else active++
    const timer=setTimeout(()=>job.abort(),30000)
    try{
      if(job.signal.aborted||!valid())return
      const {custom,headers,sessionId,env,test}=await resolve(model)
      if(job.signal.aborted||!valid())return
      const result=await generate({model:pref,custom,headers,sessionId,text,test},env,job.signal)
      if(job.signal.aborted||!valid()||!result)return
      if(result.metrics)record?.(chat,result.metrics)
      const title=clean(result.text)
      if(title&&title!==original)rename(chat,title)
    }catch{
      // A title is optional. Keep the local name and never replay the chat on failure.
    }finally{
      clearTimeout(timer)
      if(jobs.get(chat.id)===job)jobs.delete(chat.id)
      if(waiting.length)waiting.shift()()
      else active--
    }
  }
  return {configure,matches,prepare,run,cancel}
}
module.exports={createTitles,question,clean,request}
