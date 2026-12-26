// Installed in a validated package. No window enumeration or native hooks on hello.
import fs from 'node:fs'
import {picker,windows,perform} from './control.mjs'
import {openedWindows,bindExisting} from './existing.mjs'
import {lockDesktop} from './lock.mjs'
import {selectedTask} from './selected.mjs'

const info=JSON.parse(fs.readFileSync(new URL('./plugin-info.json',import.meta.url)))
if(info.id!=='freefall'||info.api!==1||info.arch!==process.arch||process.platform!=='win32')throw Error('不兼容的平台')
const controller=new AbortController()
const {signal}=controller
const choices=picker()
let pages,opening,selected,binding,permit,task,busy=false,used=false,unlock
const origins=[],outputs=[]
function release(){
  reset()
  for(const origin of origins)origin.close()
  for(const dest of outputs)dest.binding.close()
  unlock?.()
  unlock=null
}
async function unchanged(){
  for(const origin of origins){
    const current=await origin.snapshot()
    if(current.text!==origin.initial.text||current.truncated!==origin.initial.truncated)throw Error('来源内容已发生变化')
  }
}
function reset(){
  permit?.close()
  binding?.close()
  selected=binding=permit=task=undefined
}
async function close(){
  if(signal.aborted)return
  controller.abort()
  release()
  await opening?.catch(()=>{})
  await pages?.close().catch(()=>{})
  if(process.connected)process.disconnect()
}
process.once('disconnect',close)
async function handle({op,id,index,action,text,input,rows,scope}){
  signal.throwIfAborted()
  if(op==='pages'&&!pages&&!opening&&!used&&!selected&&!origins.length){
    const {openPages}=await import('./pages.mjs')
    signal.throwIfAborted()
    opening=openPages(scope,signal,close)
    pages=await opening
    return pages.names
  }
  if(op==='page'&&pages)return pages.step(input)
  if(op==='probe'&&!used&&!origins.length&&selected&&choices.peek(id)===selected){
    if(!binding){
      const result=await perform(selected,'inspect','',signal)
      if(result.error)throw Error(result.error)
      return {empty:result.empty}
    }
    if(selected.kind==='code')return binding.snapshot()
    if(!['excel','notepad'].includes(selected.kind))throw Error('请选择文档')
    return binding.probe()
  }
  if(op==='list'&&!origins.length&&!used){
    reset()
    const [apps,pads]=await Promise.all([openedWindows(signal),windows(signal)])
    return choices.present([...apps,...pads])
  }
  if(op==='bind'&&!used){
    if(origins.some(d=>d.id===id)||outputs.some(d=>d.id===id))throw Error('同一窗口只能选择一次')
    reset()
    selected=choices.peek(id)
    if(!selected)throw Error('窗口已失效')
    binding=selected.kind?await bindExisting(selected,signal):null
    return binding?.info||{kind:'wordpad',label:'写字板正文'}
  }
  if(op==='append'&&binding&&!used&&choices.peek(id)===selected)return binding.append(rows)
  if(op==='source'&&origins.length<3&&!outputs.length&&binding&&!binding.info.append&&!used&&choices.peek(id)===selected){
    const snapshot=await binding.snapshot()
    if(!snapshot.text.trim())throw Error('来源没有可用的文字')
    origins.push({id,...binding,initial:snapshot})
    binding=selected=null
    return snapshot
  }
  if(op==='add'&&origins.length&&binding&&binding.info.kind!=='code'&&!used&&choices.peek(id)===selected&&outputs.length<3){
    const max=binding.info.browser?binding.info.fields.length:1
    if(!Number.isInteger(index)||index<0||index>=max)throw Error('目标字段无效')
    outputs.push({id,index,binding})
    binding=selected=null
    return outputs.length
  }
  if(op==='begin'&&origins.length&&!used){
    used=true
    unlock=lockDesktop()
    await unchanged()
    return true
  }
  if(op==='transfer'&&origins.length&&used&&unlock){
    const dest=outputs[0]
    if(!dest||id!==dest.id||dest.spent)throw Error('跨窗口步骤无效')
    dest.spent=true
    const selectedOutput=await dest.binding.select(dest.index,'background',text,signal)
    try{
      const {task,target}=selectedOutput
      const state=await task.run({target,action:'observe'})
      await unchanged()
      signal.throwIfAborted()
      try{await task.run({target,action:'fill',text,ref:state.items[0].ref})}
      catch{return {verified:false}}
      if(task.receipt?.verified!==true)return {verified:false}
      outputs.shift()
      return {verified:true}
    }finally{selectedOutput.close();dest.binding.close()}
  }
  if(op==='select'&&!origins.length){
    if(used||!selected||choices.take(id)!==selected)throw Error('请重新选择窗口')
    used=true
    if(action==='preview'&&binding&&!text)return {preview:await binding.preview(signal)}
    if(!['inspect','background'].includes(action))throw Error('仅允许观察或后台填写')
    if(binding)permit=await binding.select(index,action,text,signal)
    task=permit?.task||selectedTask(selected,action,text,signal,()=>{},perform)
    return {target:permit?.target||'editor'}
  }
  if(op==='step'&&task){
    const state=await task.run(input)
    return {state,verified:task.receipt?.verified===true}
  }
  throw Error('任务不可用')
}
process.on('message',async msg=>{
  if(msg.type==='hello')return process.send({type:'hello',info})
  if(msg.type==='stop')return close()
  const {seq}=msg
  if(busy||!Number.isSafeInteger(seq))return
  busy=true
  try{
    const result=await handle(msg)
    if(process.connected)process.send({seq,result})
  }catch(e){
    if(process.connected)process.send({seq,error:e.message.slice(0,140),beforeWrite:msg.op==='transfer'})
  }finally{busy=false}
})
