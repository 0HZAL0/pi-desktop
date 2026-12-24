import {fork} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {environment} from './runtime.mjs'
import supervise from '../../desktop/desktop-agent/process-group.cjs'

export async function startFreefall(scope,external,execPath=process.execPath){
  external.throwIfAborted()
  const controller=new AbortController()
  const signal=AbortSignal.any([controller.signal,external])
  const child=fork(new URL('./worker.mjs',import.meta.url),[],{execPath,execArgv:[],env:environment,silent:true,windowsHide:true})
  child.stdout.resume()
  child.stderr.resume()
  supervise(child)
  const exited=new Promise(resolve=>child.once('close',resolve))
  const send=msg=>{if(child.connected)child.send(msg,()=>{})}
  let job,seq=0,uncertain=false,closed=false
  const evidence=new Map()
  const fail=e=>controller.abort(e)
  child.once('error',fail)
  child.once('exit',()=>fail(Error('FreeFall 进程退出')))
  async function close(){
    if(closed)return
    closed=true
    fail(Error('任务已关闭'))
    await Promise.race([exited,wait(8000,null,{ref:false})])
    if(child.exitCode===null)child.kill()
  }
  const ready=new Promise((resolve,reject)=>{
    signal.addEventListener('abort',()=>{
      if(job?.mutation)uncertain=true
      job?.reject(signal.reason)
      reject(signal.reason)
      send({exit:true})
    },{once:true})
    child.on('message',m=>{
      if(signal.aborted)return
      if(m.fatal){fail(Error(m.fatal));return}
      if(m.ready){resolve(m.ready);return}
      if(!job||job.id!==m.id)return
      const current=job
      job=null
      if(m.error)current.reject(Error(m.error))
      else{
        if(m.evidence)evidence.set(current.target,m.evidence)
        current.resolve(m.result)
      }
    })
    send({scope})
  })
  let names
  try{names=await ready}catch(e){await close();throw e}
  const targets=new Map(names.map(n=>[n,{}]))
  return {targets,signal,evidence,close,get uncertain(){return uncertain},run(input){
    signal.throwIfAborted()
    if(!targets.has(input.target))throw Error('未授权目标')
    if(job)throw Error('上一步未结束')
    return new Promise((resolve,reject)=>{
      job={id:++seq,target:input.target,mutation:input.action!=='observe',resolve,reject}
      send({id:seq,input})
    })
  }}
}
