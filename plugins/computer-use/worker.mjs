// All application control is isolated from the model provider's process.
import guard from './guard.cjs'
import {Task} from './session.mjs'
import {openPage} from './browser.mjs'
import {openWordPad} from './wordpad.mjs'
import {openExcel} from './excel.mjs'
import fs from 'node:fs'

const controller=new AbortController()
const {signal}=controller
let task,unlock,opening,approval,closing
const targets={}
const send=data=>{if(process.connected&&!signal.aborted)process.send(data,()=>{})}
async function close(){
  if(closing)return
  closing=true
  controller.abort()
  task?.stop()
  approval?.(false)
  await opening?.catch(()=>{})
  await Promise.allSettled(Object.values(targets).map(t=>t.close()))
  unlock?.()
  if(process.connected)process.disconnect()
}
async function start(scenario,mode,visible){
  const pointer=visible?point=>send({type:'pointer',point}):undefined
  // Only independent, headless fixtures run concurrently. Keep the same emergency stop.
  const isolated=scenario.comparison==='hybrid'&&scenario.url&&scenario.headless!==false&&
    !scenario.editor&&!scenario.excel&&!scenario.notepad&&!scenario.electron
  unlock=guard(reason=>{send({type:'stop',reason});void close()},isolated)
  if(scenario.profileAction){
    const {manageProfile}=await import('./profile.mjs')
    await manageProfile(scenario,signal)
    send({type:'ready'})
    return
  }
  if(scenario.comparison){
    const {prepare}=await import('../../scripts/cu-fixtures.mjs')
    await prepare(scenario,targets,signal)
  }else{
    if(scenario.url){
      const page=await openPage(scenario,signal,undefined,mode==='observe'?undefined:pointer)
      const kind=scenario.perception
      targets.web=kind?{close:page.close,[kind]:page[kind]}:page
      if(scenario.second)targets.other=page.other
    }
    signal.throwIfAborted()
    if(scenario.editor)targets.editor=await openWordPad(signal,undefined,pointer)
    if(scenario.excel)targets.excel=await openExcel(signal,undefined,scenario.table,pointer)
    if(scenario.notepad||scenario.electron){
      const {openDocument}=await import('./scratch.mjs')
      targets.editor=await openDocument(scenario,signal,undefined,pointer)
    }
  }
  signal.throwIfAborted()
  task=new Task({targets,mode,approve:info=>new Promise(resolve=>{
    approval=resolve
    send({type:'approve',info})
  })})
  send({type:'ready'})
}
process.on('disconnect',close)
process.on('message',async({type,id,input,scenario,mode,allow,pointer})=>{
  if(type==='hello'&&!opening){
    const info=JSON.parse(fs.readFileSync(new URL('./plugin-info.json',import.meta.url),'utf8'))
    send({type:'hello',info})
    return
  }
  if(type==='stop')return close()
  if(type==='approve'){approval?.(allow===true);approval=undefined;return}
  if(type==='start'&&!opening){
    opening=start(scenario,mode,pointer)
    try{await opening}catch(e){send({type:'failed',error:e.message});void close()}
  }
  if(type!=='call'||!task)return
  try{send({type:'result',id,result:await task.run(input)})}
  catch(e){
    send({type:'result',id,error:e.message,terminal:task.signal.aborted})
    if(task.signal.aborted)void close()
  }
})
