import {native} from './runtime.mjs'
import {lockDesktop} from './lock.mjs'
import {session} from './session.mjs'
const control=new AbortController()
const {signal}=control
let task,closing=false,opening
const resources=[]
function send(msg){if(process.connected)process.send(msg,()=>{})}
function stop(error){
  if(closing||signal.aborted)return
  control.abort(error)
  send({fatal:error.message})
}
async function close(){
  if(closing)return
  closing=true
  control.abort()
  await opening?.catch(()=>{})
  await Promise.allSettled(resources.map(r=>r.close()))
  process.exit()
}
process.once('disconnect',close)
async function register(promise){
  opening=promise.then(resource=>{resources.push(resource);return resource})
  const result=await opening
  signal.throwIfAborted()
  return result
}
process.on('message',async({scope,input,id,exit})=>{
  if(exit)return close()
  if(signal.aborted)return
  try{
    if(scope&&!task){
      const targets=new Map()
      const docs=[scope.editor,scope.excel,scope.notepad,scope.electron].filter(Boolean)
      if(docs.length>1)throw Error('只允许一个临时文档')
      if(docs.length)lockDesktop()
      const local=await register(native(scope,signal,stop))
      if(scope.editor)targets.set('editor',local)
      if(scope.excel)targets.set('excel',local)
      if(scope.notepad||scope.electron){
        const {document}=await import('./document.mjs')
        signal.throwIfAborted()
        targets.set('editor',await register(document(scope,signal,stop)))
      }
      if(scope.url){
        const {openEdge}=await import('./edge.mjs')
        signal.throwIfAborted()
        const pages=await register(openEdge(scope,signal,stop))
        targets.set('web',pages.web)
        if(scope.second)targets.set('other',pages.other)
      }
      task=session(scope,targets,signal,stop)
      send({ready:[...targets.keys()]})
    }else if(task&&id){
      const result=await task.run(input)
      send({id,result,evidence:task.reads.get(input.target)})
    }
  }catch(e){
    if(!task)stop(e)
    else if(!signal.aborted)send({id,error:e.message})
  }
})
